import { env } from '../config/env.js';
import { log } from '../lib/logger.js';
import { redis } from '../lib/redis.js';
import { deleteSlackConnection, getSlackConnection } from '../repositories/slack.js';
import type { LimitKind } from './rateLimiter.js';

/**
 * Slack integration. "Connect Slack" runs Slack's OAuth v2 flow with the
 * `incoming-webhook` scope: during install the user picks a channel and Slack returns
 * a webhook URL for it, which we store per user. Alerts are POSTed to that URL.
 */
export const slackConfigured = () => Boolean(env.SLACK_CLIENT_ID && env.SLACK_CLIENT_SECRET);

export const slackRedirectUri = () => `${env.slackRedirectBase}/api/integrations/slack/callback`;

export function slackAuthorizeUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: env.SLACK_CLIENT_ID,
    scope: 'incoming-webhook',
    redirect_uri: slackRedirectUri(),
    state,
  });
  return `https://slack.com/oauth/v2/authorize?${params}`;
}

export interface SlackInstall {
  teamId: string | null;
  teamName: string | null;
  channel: string | null;
  webhookUrl: string;
  accessToken: string | null;
}

export async function exchangeSlackCode(code: string): Promise<SlackInstall> {
  const res = await fetch('https://slack.com/api/oauth.v2.access', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.SLACK_CLIENT_ID,
      client_secret: env.SLACK_CLIENT_SECRET,
      code,
      redirect_uri: slackRedirectUri(),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json()) as {
    ok: boolean;
    error?: string;
    access_token?: string;
    team?: { id?: string; name?: string };
    incoming_webhook?: { channel?: string; url?: string };
  };
  if (!data.ok || !data.incoming_webhook?.url) {
    throw new Error(`Slack OAuth failed: ${data.error ?? 'no webhook returned'}`);
  }
  return {
    teamId: data.team?.id ?? null,
    teamName: data.team?.name ?? null,
    channel: data.incoming_webhook.channel ?? null,
    webhookUrl: data.incoming_webhook.url,
    accessToken: data.access_token ?? null,
  };
}

/** Best effort: tell Slack to remove the app's access when the user disconnects. */
export async function revokeSlackToken(token: string | null): Promise<void> {
  if (!token) return;
  await fetch('https://slack.com/api/auth.revoke', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(5_000),
  }).catch(() => undefined);
}

type PostResult = 'sent' | 'not-connected' | 'revoked' | 'error';

/** Post a message to the user's connected channel. */
export async function postToUserSlack(userId: string, text: string): Promise<PostResult> {
  const conn = await getSlackConnection(userId);
  if (!conn) return 'not-connected';
  try {
    const res = await fetch(conn.webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(5_000),
    });
    if (res.ok) return 'sent';
    const body = await res.text();
    // The app was uninstalled or the channel is gone: forget this connection.
    if (['invalid_token', 'no_service', 'channel_not_found', 'channel_is_archived', 'no_active_hooks'].includes(body)) {
      await deleteSlackConnection(userId);
      log.warn(`slack: webhook for user ${userId} is no longer valid (${body}); connection removed`);
      return 'revoked';
    }
    log.warn(`slack: post failed for user ${userId}: ${res.status} ${body}`);
    return 'error';
  } catch (err) {
    log.warn(`slack: post failed for user ${userId}: ${err instanceof Error ? err.message : err}`);
    return 'error';
  }
}

/**
 * Alert the user the moment one of their sends hits an hourly limit. Sent at most once
 * per user, limit and hour window (a Redis SET NX marker), so 1000 deferred emails
 * produce one message, not 1000. Users without Slack connected are simply skipped.
 */
export async function notifyRateLimitHit(input: {
  userId: string;
  kind: LimitKind;
  scopeId: string;
  senderEmail: string;
  subject: string;
  limit: number;
  windowStart: number;
  retryAt: number;
}): Promise<void> {
  // Check first, so a user who connects Slack mid-hour still gets this hour's alert.
  if (!(await getSlackConnection(input.userId))) return;
  const marker =`slack:notified:${input.userId}:${input.kind}:${input.scopeId}:${input.windowStart}`;
  const first = await redis().set(marker, '1', 'PX', 2 * 60 * 60 * 1000, 'NX');
  if (first !== 'OK') return;

  const resumeUnix = Math.floor(input.retryAt / 1000);
  const resume = `<!date^${resumeUnix}^{date_short_pretty} at {time}|${new Date(input.retryAt).toISOString()}>`;
  const perHour = `${input.limit} email${input.limit === 1 ? '' : 's'} per hour`;
  const what =
    input.kind === 'sender'
      ? `Sender *${input.senderEmail}* reached its limit of *${perHour}*.`
      : `Campaign "${input.subject}" reached its hourly limit of *${perHour}* (sender ${input.senderEmail}).`;
  const text = `:warning: *Hourly sending limit reached*\n${what}\nThe remaining emails are not dropped: they are queued and resume ${resume}.`;

  const result = await postToUserSlack(input.userId, text);
  if (result === 'sent') log.info(`slack: rate-limit alert sent to user ${input.userId}`);
  // Let a later send in this window try again if posting failed.
  if (result === 'error') await redis().del(marker);
}
