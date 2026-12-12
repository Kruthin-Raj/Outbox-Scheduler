import { Queue } from 'bullmq';
import { env } from '../config/env.js';
import { bullConnection } from '../lib/redis.js';
import { dueAt } from '../repositories/emails.js';

/** The few fields needed to queue an email. */
export interface Queueable {
  id: string;
  scheduledAt: Date;
  deferredUntil?: Date | null;
}

export const EMAIL_QUEUE = 'email-send';

export interface SendEmailJob {
  emailId: string;
}

/** Deterministic BullMQ job id: the same email can never be queued twice. */
export const jobIdFor = (emailId: string) => `email-${emailId}`;

let queue: Queue<SendEmailJob> | null = null;

export function emailQueue(): Queue<SendEmailJob> {
  if (!queue) {
    queue = new Queue<SendEmailJob>(EMAIL_QUEUE, {
      connection: bullConnection(),
      defaultJobOptions: {
        attempts: env.SEND_ATTEMPTS,
        backoff: { type: 'exponential', delay: 5_000 },
        // Keep some history for the dashboard, but don't let Redis grow forever.
        removeOnComplete: { age: 24 * 3600, count: 5_000 },
        removeOnFail: { age: 7 * 24 * 3600 },
      },
    });
  }
  return queue;
}

/** A delayed job that fires at the email's due time. */
function jobFor(email: Queueable) {
  const delay = Math.max(0, dueAt(email).getTime() - Date.now());
  return {
    name: 'send',
    data: { emailId: email.id },
    opts: { jobId: jobIdFor(email.id), delay },
  };
}

export async function enqueueEmails(emails: Queueable[]): Promise<void> {
  // addBulk in chunks keeps each Redis round-trip a reasonable size for big campaigns.
  for (let i = 0; i < emails.length; i += 500) {
    await emailQueue().addBulk(emails.slice(i, i + 500).map(jobFor));
  }
}

export async function enqueueEmail(email: Queueable): Promise<void> {
  const j = jobFor(email);
  await emailQueue().add(j.name, j.data, j.opts);
}

/** Remove a pending job. Returns false if it is running (locked by a worker). */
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
