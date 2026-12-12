import { env } from '../config/env.js';
import { redis } from '../lib/redis.js';

export const HOUR_MS = 60 * 60 * 1000;

export const windowStartOf = (t: number) => Math.floor(t / HOUR_MS) * HOUR_MS;

const senderKey = (senderId: string, windowStart: number) => `ratelimit:sender:${senderId}:${windowStart}`;
const campaignKey = (campaignId: string, windowStart: number) => `ratelimit:campaign:${campaignId}:${windowStart}`;

/**
 * Check every counter first; only if all are under their limit, increment them all.
 * Runs as one Lua script, so it is atomic: many workers on many machines can call it
 * at the same moment and the limits still can't be overshot.
 * KEYS = counters, ARGV = their limits followed by the key TTL (ms).
 * Returns 0 when allowed, otherwise the 1-based index of the counter that was full.
 */
const CONSUME_SCRIPT = `
local n = #KEYS
for i = 1, n do
  local used = tonumber(redis.call('GET', KEYS[i]) or '0')
  if used >= tonumber(ARGV[i]) then return i end
end
for i = 1, n do
  local used = redis.call('INCR', KEYS[i])
  if used == 1 then redis.call('PEXPIRE', KEYS[i], ARGV[n + 1]) end
end
return 0
`;

export type LimitKind = 'sender' | 'campaign';

export type QuotaDecision =
  | { allowed: true }
  | { allowed: false; kind: LimitKind; limit: number; windowStart: number; retryAt: number };

/**
 * Consume one send from the hourly budgets that apply to this email:
 *  - the sender account (MAX_EMAILS_PER_HOUR_PER_SENDER, from env), and
 *  - the campaign's own "Hourly Limit" from the compose form, if one was set.
 * When a budget is full the email must wait for the next hourly window.
 */
export async function consumeHourlyQuota(input: {
  senderId: string;
  campaignId: string;
  campaignHourlyLimit: number | null;
  dueAt: Date;
  now?: number;
}): Promise<QuotaDecision> {
  const now = input.now ?? Date.now();
  const windowStart = windowStartOf(now);
  const checks: { kind: LimitKind; key: string; limit: number }[] = [
    { kind: 'sender', key: senderKey(input.senderId, windowStart), limit: env.MAX_EMAILS_PER_HOUR_PER_SENDER },
  ];
  if (input.campaignHourlyLimit) {
    checks.push({ kind: 'campaign', key: campaignKey(input.campaignId, windowStart), limit: input.campaignHourlyLimit });
  }

  const blocked = (await redis().eval(
    CONSUME_SCRIPT,
    checks.length,
    ...checks.map((c) => c.key),
    ...checks.map((c) => String(c.limit)),
    String(HOUR_MS + 5 * 60_000),
  )) as number;

  if (blocked === 0) return { allowed: true };
  const hit = checks[blocked - 1]!;
  return { allowed: false, kind: hit.kind, limit: hit.limit, windowStart, retryAt: nextWindowSlot(windowStart, input.dueAt) };
}

/**
 * Where a deferred email goes: the start of the next hourly window, plus a small offset
 * (0-60 s) taken from its original due time within the hour. That keeps deferred emails
 * in their original order and avoids every one of them firing at exactly hh:00:00.
 */
export function nextWindowSlot(windowStart: number, due: Date): number {
  const positionInHour = (due.getTime() % HOUR_MS) / HOUR_MS; // 0..1
  return windowStart + HOUR_MS + Math.floor(positionInHour * 60_000);
}

export async function getSenderUsage(senderIds: string[], now = Date.now()) {
  const windowStart = windowStartOf(now);
  const values = senderIds.length ? await redis().mget(...senderIds.map((id) => senderKey(id, windowStart))) : [];
  return {
    limit: env.MAX_EMAILS_PER_HOUR_PER_SENDER,
    resetsAt: new Date(windowStart + HOUR_MS).toISOString(),
    used: Object.fromEntries(senderIds.map((id, i) => [id, Number(values[i] ?? 0)])) as Record<string, number>,
  };
}

/**
 * Minimum delay between two sends from the same sender, shared by all workers.
 * Each caller reserves the next free time slot in Redis and gets back how long to wait.
 * Uses Redis' own clock so several machines agree on "now".
 */
const PACE_SCRIPT = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local gap = tonumber(ARGV[1])
local nextFree = tonumber(redis.call('GET', KEYS[1]) or '0')
local slot = math.max(now, nextFree)
redis.call('SET', KEYS[1], slot + gap, 'PX', (slot - now) + gap + 60000)
return slot - now
`;

export async function reserveSendSlot(senderId: string): Promise<number> {
  const gap = env.MIN_DELAY_BETWEEN_EMAILS_MS;
  if (gap <= 0) return 0;
  return (await redis().eval(PACE_SCRIPT, 1, `pace:sender:${senderId}`, String(gap))) as number;
}
