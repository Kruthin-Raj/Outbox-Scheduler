import { Router } from 'express';
import { env } from '../config/env.js';
import { log } from '../lib/logger.js';
import { currentUser, requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';
import { deleteSlackConnection, getSlackConnection, saveSlackConnection } from '../repositories/slack.js';
import { consumeOAuthState, createOAuthState } from '../services/oauthState.js';
import {
  exchangeSlackCode,
  postToUserSlack,
  revokeSlackToken,
  slackAuthorizeUrl,
  slackConfigured,
} from '../services/slack.js';

export const integrationsRouter = Router();

integrationsRouter.get('/slack', requireAuth, async (req, res) => {
  const conn = await getSlackConnection(currentUser(req).id);
  res.json({
    configured: slackConfigured(),
    connected: Boolean(conn),
    teamName: conn?.teamName ?? null,
    channel: conn?.channel ?? null,
    connectedAt: conn?.createdAt ?? null,
  });
});

/**
 * Step 1 of "Connect Slack". The browser can't send our bearer token on a redirect,
 * so the app asks for the authorize URL here (authenticated) and then navigates to it.
 * The user id travels inside the single-use OAuth state.
 */
integrationsRouter.post('/slack/connect', requireAuth, async (req, res) => {
  if (!slackConfigured()) throw new HttpError(400, 'Slack is not configured on this server');
  const state = await createOAuthState({ provider: 'slack', userId: currentUser(req).id });
  res.json({ url: slackAuthorizeUrl(state) });
});

/** Step 2: Slack sends the browser back here after the user picks a channel. */
integrationsRouter.get('/slack/callback', async (req, res) => {
  const back = (result: string) => res.redirect(`${env.appUrl}/?slack=${encodeURIComponent(result)}`);
  const { code, state, error } = req.query;
  if (error) return back(error === 'access_denied' ? 'cancelled' : 'error');

  const saved = await consumeOAuthState(state, 'slack');
  if (!saved?.userId || typeof code !== 'string') return back('expired');
  try {
    const install = await exchangeSlackCode(code);
    await saveSlackConnection({ userId: saved.userId, ...install });
    log.info(`slack: user ${saved.userId} connected ${install.teamName ?? ''} ${install.channel ?? ''}`);
    await postToUserSlack(
      saved.userId,
      ':white_check_mark: Outbox is connected. You will get a message here whenever a sender hits its hourly limit.',
    );
    return back('connected');
  } catch (err) {
    log.warn('slack connect failed:', err instanceof Error ? err.message : err);
    return back('error');
  }
});

integrationsRouter.post('/slack/test', requireAuth, async (req, res) => {
  const result = await postToUserSlack(currentUser(req).id, ':wave: Test message from Outbox. Slack alerts are working.');
  if (result === 'not-connected') throw new HttpError(400, 'Slack is not connected');
  if (result !== 'sent') throw new HttpError(502, 'Slack did not accept the message; try reconnecting');
  res.json({ ok: true });
});

integrationsRouter.delete('/slack', requireAuth, async (req, res) => {
  const removed = await deleteSlackConnection(currentUser(req).id);
  await revokeSlackToken(removed?.accessToken ?? null);
  res.json({ connected: false });
});
