import { createApp } from './app.js';
import { env } from './config/env.js';
import { closeDb, migrate } from './lib/db.js';
import { log, setLogTag } from './lib/logger.js';
import { closeRedis } from './lib/redis.js';
import { closeQueue } from './queue/emailQueue.js';
import { syncSenders } from './repositories/senders.js';
import { closeSearch, ensureSearchIndex } from './services/search.js';

setLogTag('api');

async function main() {
  await migrate();
  // The worker verifies SMTP logins; the API only needs the list for the "From" dropdown.
  await syncSenders(env.etherealSenders.map((s) => s.user));

  await ensureSearchIndex();

  const server = createApp().listen(env.PORT, () => {
    log.info(`API listening on http://localhost:${env.PORT} (app URL ${env.appUrl})`);
  });

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info(`${signal} received - shutting down`);
    server.close();
    await closeQueue();
    await closeSearch();
    await closeRedis();
    await closeDb();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  log.error('API failed to start:', err instanceof Error ? err.message : err);
  process.exit(1);
});
