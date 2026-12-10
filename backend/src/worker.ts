import { Worker } from 'bullmq';
import { env } from './config/env.js';
import { log, setLogTag } from './lib/logger.js';
import { connectMongo, disconnectMongo } from './lib/mongo.js';
import { bullConnection, closeRedis } from './lib/redis.js';
import { closeQueue, EMAIL_QUEUE, type SendEmailJob } from './queue/emailQueue.js';
import { closeMailer, warmUpMailer } from './services/mailer.js';
import { processSendEmail } from './worker/processor.js';
import { reconcilePendingEmails } from './worker/reconcile.js';

setLogTag('worker');

async function main() {
  await connectMongo();
  await warmUpMailer();
  await reconcilePendingEmails();

  const worker = new Worker<SendEmailJob>(EMAIL_QUEUE, processSendEmail, {
    connection: bullConnection(),
    // How many jobs this process handles at the same time.
    concurrency: env.WORKER_CONCURRENCY,
    // Global throttle stored in Redis: shared by every worker process on this queue.
    limiter: { max: env.GLOBAL_RATE_LIMIT_MAX, duration: env.GLOBAL_RATE_LIMIT_DURATION_MS },
  });

  worker.on('failed', (job, err) => {
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
      log.error(`job ${job.id} failed permanently: ${err.message}`);
    }
  });
  worker.on('error', (err) => log.error('worker error:', err.message));

  log.info(
    `worker started: concurrency=${env.WORKER_CONCURRENCY}, ` +
      `global limit=${env.GLOBAL_RATE_LIMIT_MAX}/${env.GLOBAL_RATE_LIMIT_DURATION_MS}ms, ` +
      `per-user=${env.MAX_EMAILS_PER_HOUR_PER_USER}/hour, min delay=${env.MIN_DELAY_BETWEEN_EMAILS_MS}ms`,
  );

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info(`${signal} received - finishing active jobs, then exiting`);
    // close() waits for in-flight jobs; delayed jobs stay safely in Redis for next start.
    await worker.close();
    await closeQueue();
    closeMailer();
    await closeRedis();
    await disconnectMongo();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  log.error('worker failed to start:', err instanceof Error ? err.message : err);
  process.exit(1);
});
