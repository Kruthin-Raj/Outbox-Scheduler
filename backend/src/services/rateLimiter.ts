import { env } from '../config/env.js';
import { redis } from '../lib/redis.js';

const HOUR_MS = 60 * 60 * 1000;

// INCR the counter, set its expiry the first time, and roll back if over the limit.
// Running it as one Lua script makes it atomic, so many concurrent workers can't overshoot.
const CONSUME_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[2]) end
if count > tonumber(ARGV[1]) then
  redis.call('DECR', KEYS[1])
  return -1
end
return count
`;

export type RateDecision = { allowed: true; used: number } | { allowed: false; retryAt: number };

/**
 * Per-user fixed-window limit: at most MAX_EMAILS_PER_HOUR_PER_USER sends per clock hour.
 * Counters live in Redis, so the limit is shared by every worker process and survives restarts.
 */
export async function consumeUserQuota(userId: string, now = Date.now()): Promise<RateDecision> {
  const windowStart = Math.floor(now / HOUR_MS) * HOUR_MS;
  const key = `ratelimit:user:${userId}:${windowStart}`;
  const result = (await redis().eval(
    CONSUME_SCRIPT,
    1,
    key,
    String(env.MAX_EMAILS_PER_HOUR_PER_USER),
    String(HOUR_MS + 60_000),
  )) as number;

  if (result === -1) {
    // Spread deferred jobs over the first minute of the next window instead of all at once.
    const jitter = Math.floor(Math.random() * 60_000);
    return { allowed: false, retryAt: windowStart + HOUR_MS + jitter };
  }
  return { allowed: true, used: result };
}

export async function getUserQuotaUsage(userId: string, now = Date.now()) {
  const windowStart = Math.floor(now / HOUR_MS) * HOUR_MS;
  const used = Number((await redis().get(`ratelimit:user:${userId}:${windowStart}`)) ?? 0);
  return {
    used,
    limit: env.MAX_EMAILS_PER_HOUR_PER_USER,
    resetsAt: new Date(windowStart + HOUR_MS).toISOString(),
  };
}
