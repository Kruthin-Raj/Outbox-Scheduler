import { DelayedError, type Job } from 'bullmq';
import { env } from '../config/env.js';
import { log } from '../lib/logger.js';
import { Email } from '../models/Email.js';
import { User } from '../models/User.js';
import { sendEmail } from '../services/mailer.js';
import { consumeUserQuota } from '../services/rateLimiter.js';
import type { SendEmailJob } from '../queue/emailQueue.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Runs when a delayed job becomes due. Steps:
 *  1. Skip if the email is gone, already sent or cancelled (idempotency).
 *  2. Per-user hourly limit - if exceeded, push the job to the next hour (not dropped).
 *  3. Atomically claim the email (scheduled -> sending) so two workers can't both send it.
 *  4. Send through Ethereal, then mark it sent with the preview URL.
 *  5. Hold the worker slot for MIN_DELAY_BETWEEN_EMAILS_MS to pace sending.
 */
export async function processSendEmail(job: Job<SendEmailJob>, token?: string) {
  const { emailId } = job.data;

  const email = await Email.findById(emailId);
  if (!email) return { skipped: 'missing' };
  if (email.status === 'sent' || email.status === 'cancelled') {
    return { skipped: email.status };
  }

  // --- Per-user rate limit ---
  const quota = await consumeUserQuota(String(email.userId));
  if (!quota.allowed) {
    await Email.updateOne({ _id: email._id, status: 'scheduled' }, { deferredUntil: new Date(quota.retryAt) });
    log.info(`rate limit: email ${emailId} for user ${email.userId} deferred to ${new Date(quota.retryAt).toISOString()}`);
    await job.moveToDelayed(quota.retryAt, token);
    throw new DelayedError(); // tells BullMQ the job was re-delayed, not failed
  }

  // --- Claim (the filter makes this a no-op if it was cancelled meanwhile) ---
  const claimed = await Email.findOneAndUpdate(
    { _id: email._id, status: { $in: ['scheduled', 'sending'] } },
    { status: 'sending', $inc: { attempts: 1 } },
    { new: true },
  );
  if (!claimed) return { skipped: 'not-claimable' };

  try {
    const sender = await User.findById(claimed.userId).lean();
    const result = await sendEmail({
      to: claimed.to,
      subject: claimed.subject,
      body: claimed.body,
      senderName: sender?.name ?? 'Outbox user',
      replyTo: sender?.email ?? 'no-reply@example.com',
    });

    await Email.updateOne(
      { _id: claimed._id },
      { status: 'sent', sentAt: new Date(), messageId: result.messageId, previewUrl: result.previewUrl, error: null },
    );
    log.info(`sent ${emailId} -> ${claimed.to} (attempt ${claimed.attempts})`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const maxAttempts = job.opts.attempts ?? 1;
    const finalAttempt = job.attemptsMade + 1 >= maxAttempts;
    // Not final: go back to 'scheduled' so the BullMQ retry (with back-off) can claim it again.
    await Email.updateOne({ _id: claimed._id }, { status: finalAttempt ? 'failed' : 'scheduled', error: message });
    log.warn(`send failed for ${emailId} (attempt ${job.attemptsMade + 1}/${maxAttempts}): ${message}`);
    throw err;
  }

  if (env.MIN_DELAY_BETWEEN_EMAILS_MS > 0) await sleep(env.MIN_DELAY_BETWEEN_EMAILS_MS);
  return { sent: true };
}
