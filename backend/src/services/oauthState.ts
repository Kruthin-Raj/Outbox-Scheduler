import { randomBytes } from 'node:crypto';
import { redis } from '../lib/redis.js';

/**
 * OAuth "state" values protect the redirect round-trip against CSRF: we create a random
 * value, remember what it was for in Redis (10 minutes), and accept the callback only if
 * it brings the same value back. GETDEL makes each value single-use.
 */
export interface OAuthState {
  provider: 'google' | 'slack';
  userId?: string;
}

const TTL_SECONDS = 600;
const key = (state: string) => `oauth:state:${state}`;

export async function createOAuthState(payload: OAuthState): Promise<string> {
  const state = randomBytes(24).toString('hex');
  await redis().set(key(state), JSON.stringify(payload), 'EX', TTL_SECONDS);
  return state;
}

export async function consumeOAuthState(state: unknown, provider: OAuthState['provider']): Promise<OAuthState | null> {
  if (typeof state !== 'string' || !/^[a-f0-9]{48}$/.test(state)) return null;
  const raw = await redis().getdel(key(state));
  if (!raw) return null;
  const parsed = JSON.parse(raw) as OAuthState;
  return parsed.provider === provider ? parsed : null;
}
