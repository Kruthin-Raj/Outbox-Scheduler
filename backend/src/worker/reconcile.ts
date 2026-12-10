import { log } from '../lib/logger.js';
import { Email, jobIdFor } from '../models/Email.js';
import { emailQueue, enqueueEmail } from '../queue/emailQueue.js';

/**
 * Safety net run at startup. Normally BullMQ's delayed jobs already survive a restart
 * because they live in Redis. But if Redis lost data (flushed, no persistence) or the
 * API crashed between saving an email and queueing it, MongoDB still says "scheduled".
 * For each pending email with no job, recreate the job. The deterministic jobId means
 * this can never create a duplicate. Overdue emails get delay 0 and go out right away.
 */
export async function reconcilePendingEmails(): Promise<{ checked: number; requeued: number }> {
  const queue = emailQueue();
  const pending = Email.find({ status: { $in: ['scheduled', 'sending'] } }).cursor();

  let checked = 0;
  let requeued = 0;
  for await (const email of pending) {
    checked++;
    const job = await queue.getJob(jobIdFor(email.id as string));
    if (job) {
      const state = await job.getState();
      if (state !== 'completed' && state !== 'failed' && state !== 'unknown') continue;
      await job.remove().catch(() => undefined);
    }
    // A crash mid-send can leave 'sending' behind; put it back so it is claimable.
    if (email.status === 'sending') {
      email.status = 'scheduled';
      await email.save();
    }
    await enqueueEmail(email);
    requeued++;
  }

  log.info(`reconcile: ${checked} pending email(s) checked, ${requeued} re-queued`);
  return { checked, requeued };
}
