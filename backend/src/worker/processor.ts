import { DelayedError, type Job } from 'bullmq';
import { log } from '../lib/logger.js';
import {
  claimEmail,
  deferEmail,
  dueAt,
  getEmail,
  markSendError,
  markSent,
} from '../repositories/emails.js';
import { findUserById } from '../repositories/users.js';
import { sendEmail } from '../services/mailer.js';
import { consumeHourlyQuota, reserveSendSlot } from '../services/rateLimiter.js';
import { updateIndexedEmail } from '../services/search.js';
import { notifyRateLimitHit } from '../services/slack.js';
import type { SendEmailJob } from '../queue/emailQueue.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Runs when a delayed job becomes due. Steps:
 *  1. Skip if the email is gone or no longer pending (idempotency).
 *  2. Hourly limits (per sender, and per campaign if set). If one is full, move the job
 *     to the next hour window - never drop or fail it - and alert the user on Slack.
 *  3. Wait for this sender's next free slot (minimum delay between sends).
 *  4. Atomically claim the email (scheduled -> sending) so it can't be sent twice.
 *  5. Send through Ethereal, then mark it sent with the preview URL.
 */
export async function processSendEmail(job: Job<SendEmailJob>, token?: string) {
  const { emailId } = job.data;

  const email = await getEmail(emailId);
  if (!email) return { skipped: 'missing' };
  if (email.status !== 'scheduled' && email.status !== 'sending') return { skipped: email.status };

  // --- Hourly limits ---
  const quota = await consumeHourlyQuota({
    senderId: email.senderId,
    campaignId: email.campaignId,
    campaignHourlyLimit: email.hourlyLimit,
    dueAt: dueAt(email),
  });
  if (!quota.allowed) {
    const retryAt = new Date(quota.retryAt);
    await deferEmail(email.id, retryAt);
    log.info(`rate limit (${quota.kind} ${quota.limit}/h): email ${emailId} deferred to ${retryAt.toISOString()}`);
    await notifyRateLimitHit({
      userId: email.userId,
      kind: quota.kind,
      scopeId: quota.kind === 'sender' ? email.senderId : email.campaignId,
      senderEmail: email.senderEmail,
      subject: email.subject,
      limit: quota.limit,
      windowStart: quota.windowStart,
      retryAt: quota.retryAt,
    }).catch((err) => log.warn('slack notify failed:', err instanceof Error ? err.message : err));
    await job.moveToDelayed(quota.retryAt, token);
    throw new DelayedError(); // tells BullMQ the job was re-delayed, not failed
  }

  // --- Pacing: minimum gap between two sends from the same sender ---
  const wait = await reserveSendSlot(email.senderId);
  if (wait > 0) await sleep(wait);

  // --- Claim (no-op if the email was cancelled meanwhile) ---
  const claimed = await claimEmail(email.id);
  if (!claimed) return { skipped: 'not-claimable' };

  const startedAt = Date.now();
  try {
    const owner = await findUserById(email.userId);
    const result = await sendEmail({
      senderEmail: email.senderEmail,
      senderName: owner?.name ?? 'Outbox',
      replyTo: owner?.email ?? email.senderEmail,
      to: email.to,
      subject: email.subject,
      html: email.bodyHtml,
      text: email.bodyText,
    });
    const sentAt = await markSent(email.id, result.messageId, result.previewUrl);
    await updateIndexedEmail(email.id, { status: 'sent', sentAt });
    log.info(
      `sent ${emailId} -> ${email.to} from ${email.senderEmail} ` +
        `(started ${new Date(startedAt).toISOString()}, smtp ${Date.now() - startedAt}ms, attempt ${claimed.attempts})`,
    );
    return { sent: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const maxAttempts = job.opts.attempts ?? 1;
    const finalAttempt = job.attemptsMade + 1 >= maxAttempts;
    // Not final: back to 'scheduled' so the BullMQ retry (with back-off) can claim it again.
    await markSendError(email.id, finalAttempt, message);
    if (finalAttempt) await updateIndexedEmail(email.id, { status: 'failed' });
    log.warn(`send failed for ${emailId} (attempt ${job.attemptsMade + 1}/${maxAttempts}): ${message}`);
    throw err;
  }
}
