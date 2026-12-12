import { log } from '../lib/logger.js';
import { pendingEmailsAfter, resetSendingToScheduled } from '../repositories/emails.js';
import { emailQueue, enqueueEmail, jobIdFor } from '../queue/emailQueue.js';

/**
 * Safety net run when the worker starts. Normally BullMQ's delayed jobs already survive
 * a restart because they live in Redis. But if Redis lost data, or the API crashed
 * between saving emails and queueing them, Postgres still says "scheduled". For each
 * pending email without a live job, recreate the job. The deterministic jobId means this
 * can never create a duplicate. Overdue emails get delay 0 and go out right away.
 */
export async function reconcilePendingEmails(): Promise<{ checked: number; requeued: number }> {
  const queue = emailQueue();
  let checked = 0;
  let requeued = 0;
  let after: string | null = null;

  for (;;) {
    const page = await pendingEmailsAfter(after, 500);
    if (page.length === 0) break;
    after = page[page.length - 1]!.id;

    for (const email of page) {
      checked++;
      const job = await queue.getJob(jobIdFor(email.id));
      if (job) {
        const state = await job.getState();
        if (state !== 'completed' && state !== 'failed' && state !== 'unknown') continue;
        await job.remove().catch(() => undefined);
      }
      // A crash mid-send can leave 'sending' behind; put it back so it is claimable.
      if (email.status === 'sending') await resetSendingToScheduled(email.id);
      await enqueueEmail(email);
      requeued++;
    }
  }

  log.info(`reconcile: ${checked} pending email(s) checked, ${requeued} re-queued`);
  return { checked, requeued };
}
