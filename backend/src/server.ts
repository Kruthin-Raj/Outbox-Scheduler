import { createApp } from './app.js';
import { env } from './config/env.js';
import { log, setLogTag } from './lib/logger.js';
import { connectMongo, disconnectMongo } from './lib/mongo.js';
import { closeRedis } from './lib/redis.js';
import { closeQueue } from './queue/emailQueue.js';

setLogTag('api');

async function main() {
  await connectMongo();
  const server = createApp().listen(env.PORT, () => {
    log.info(`API listening on http://localhost:${env.PORT}`);
  });

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info(`${signal} received - shutting down`);
    server.close();
    await closeQueue();
    await closeRedis();
    await disconnectMongo();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  log.error('API failed to start:', err instanceof Error ? err.message : err);
  process.exit(1);
});
