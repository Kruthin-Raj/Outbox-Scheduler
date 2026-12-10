import { Queue } from 'bullmq';
import { env } from '../config/env.js';
import { bullConnection } from '../lib/redis.js';
import { dueAt, jobIdFor } from '../models/Email.js';

/** The few fields needed to queue an email (any Mongoose email document fits). */
export interface Queueable {
  id: string;
  scheduledAt: Date;
  deferredUntil?: Date | null;
}

export const EMAIL_QUEUE = 'email-send';

export interface SendEmailJob {
  emailId: string;
}

let queue: Queue<SendEmailJob> | null = null;

export function emailQueue(): Queue<SendEmailJob> {
  if (!queue) {
    queue = new Queue<SendEmailJob>(EMAIL_QUEUE, {
      connection: bullConnection(),
      defaultJobOptions: {
        attempts: env.SEND_ATTEMPTS,
        backoff: { type: 'exponential', delay: 5_000 },
        // Keep a little history for debugging, but don't let Redis grow forever.
        removeOnComplete: { age: 24 * 3600, count: 5_000 },
        removeOnFail: { age: 7 * 24 * 3600 },
      },
    });
  }
  return queue;
}

/** Build the BullMQ job for an email: a delayed job that fires at the email's due time. */
function jobFor(email: Queueable) {
  const delay = Math.max(0, dueAt(email).getTime() - Date.now());
  return {
    name: 'send',
    data: { emailId: email.id },
    opts: { jobId: jobIdFor(email.id), delay },
  };
}

export async function enqueueEmails(emails: Queueable[]): Promise<void> {
  if (emails.length === 0) return;
  await emailQueue().addBulk(emails.map(jobFor));
}

export async function enqueueEmail(email: Queueable): Promise<void> {
  const j = jobFor(email);
  await emailQueue().add(j.name, j.data, j.opts);
}

/** Remove a pending job. Returns false if it is already running (locked by a worker). */
export async function removeEmailJob(emailId: string): Promise<boolean> {
  const job = await emailQueue().getJob(jobIdFor(emailId));
  if (!job) return true;
  try {
    await job.remove();
    return true;
  } catch {
    return false;
  }
}

export async function closeQueue(): Promise<void> {
  if (queue) {
    await queue.close();
    queue = null;
  }
}
