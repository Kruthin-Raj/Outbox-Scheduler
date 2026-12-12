import { Worker } from 'bullmq';
import { env } from './config/env.js';
import { closeDb, migrate } from './lib/db.js';
import { log, setLogTag } from './lib/logger.js';
import { bullConnection, closeRedis } from './lib/redis.js';
import { closeQueue, EMAIL_QUEUE, type SendEmailJob } from './queue/emailQueue.js';
import { syncSenders } from './repositories/senders.js';
import { closeMailer, initMailer } from './services/mailer.js';
import { closeSearch, ensureSearchIndex } from './services/search.js';
import { processSendEmail } from './worker/processor.js';
import { reconcilePendingEmails } from './worker/reconcile.js';

setLogTag('worker');

async function main() {
  await migrate();
  const senderEmails = await initMailer();
  await syncSenders(senderEmails);
  await ensureSearchIndex();
  await reconcilePendingEmails();

  const worker = new Worker<SendEmailJob>(EMAIL_QUEUE, processSendEmail, {
    connection: bullConnection(),
    // How many emails this process works on at the same time. Safe because every
    // send is claimed atomically in Postgres and every limit is counted in Redis.
    concurrency: env.WORKER_CONCURRENCY,
  });

  worker.on('failed', (job, err) => {
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
      log.error(`job ${job.id} failed permanently: ${err.message}`);
    }
  });
  worker.on('error', (err) => log.error('worker error:', err.message));

  log.info(
    `worker started: concurrency=${env.WORKER_CONCURRENCY}, ` +
      `min delay between sends=${env.MIN_DELAY_BETWEEN_EMAILS_MS}ms per sender, ` +
      `limit=${env.MAX_EMAILS_PER_HOUR_PER_SENDER}/hour per sender`,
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
    await closeSearch();
    await closeRedis();
    await closeDb();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  log.error('worker failed to start:', err instanceof Error ? err.message : err);
  process.exit(1);
});
