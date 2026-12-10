import { Redis } from 'ioredis';
import { env } from '../config/env.js';

/**
 * Connection options handed to BullMQ. BullMQ opens its own connections from these
 * (a worker needs a dedicated blocking connection, so we don't share one client).
 * maxRetriesPerRequest must be null for BullMQ workers.
 */
export function bullConnection() {
  const url = new URL(env.REDIS_URL);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username || undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db: url.pathname.length > 1 ? Number(url.pathname.slice(1)) : 0,
    tls: url.protocol === 'rediss:' ? {} : undefined,
    maxRetriesPerRequest: null,
  };
}

/** Plain client for our own keys (per-user rate-limit counters, health checks). */
let client: Redis | null = null;

export function redis(): Redis {
  if (!client) {
    client = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 3 });
  }
  return client;
}

export async function closeRedis(): Promise<void> {
  if (client) {
    await client.quit();
    client = null;
  }
}
