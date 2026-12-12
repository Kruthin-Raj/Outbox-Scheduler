import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { log } from '../lib/logger.js';
import { currentUser, requireAuth, signToken } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';
import {
  createPasswordUser,
  findUserByEmail,
  findUserById,
  toPublicUser,
  upsertGoogleUser,
} from '../repositories/users.js';
import { fetchGoogleProfile, googleAuthUrl, googleConfigured } from '../services/google.js';
import { consumeOAuthState, createOAuthState } from '../services/oauthState.js';
import { slackConfigured } from '../services/slack.js';

export const authRouter = Router();

const registerSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80),
  email: z.email('Enter a valid email').transform((e) => e.toLowerCase()),
  password: z.string().min(6, 'Password must be at least 6 characters').max(100),
});

const loginSchema = z.object({
  email: z.email('Enter a valid email').transform((e) => e.toLowerCase()),
  password: z.string().min(1, 'Password is required'),
});

/** Which sign-in / integration options this server has credentials for. */
authRouter.get('/config', (_req, res) => {
  res.json({ google: googleConfigured(), slack: slackConfigured() });
});

authRouter.post('/register', async (req, res) => {
  const input = registerSchema.parse(req.body);
  const user = await createPasswordUser({
    name: input.name,
    email: input.email,
    passwordHash: await bcrypt.hash(input.password, 10),
  });
  if (!user) throw new HttpError(409, 'An account with this email already exists');
  const pub = toPublicUser(user);
  res.status(201).json({ token: signToken(pub), user: pub });
});

authRouter.post('/login', async (req, res) => {
  const input = loginSchema.parse(req.body);
  const user = await findUserByEmail(input.email);
  if (user && !user.password_hash) {
    throw new HttpError(401, 'This account uses Google sign-in. Use "Login with Google".');
  }
  if (!user || !(await bcrypt.compare(input.password, user.password_hash!))) {
    throw new HttpError(401, 'Incorrect email or password');
  }
  const pub = toPublicUser(user);
  res.json({ token: signToken(pub), user: pub });
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const user = await findUserById(currentUser(req).id);
  if (!user) throw new HttpError(401, 'User no longer exists');
  res.json({ user: toPublicUser(user) });
});

const loginRedirect = (error: string) => `${env.appUrl}/login?error=${encodeURIComponent(error)}`;

/** Step 1 of Google sign-in: send the browser to Google's consent screen. */
authRouter.get('/google', async (_req, res) => {
  if (!googleConfigured()) {
    res.redirect(loginRedirect('Google sign-in is not configured on this server'));
    return;
  }
  res.redirect(googleAuthUrl(await createOAuthState({ provider: 'google' })));
});

/** Step 2: Google sends the browser back here with a one-time code. */
authRouter.get('/google/callback', async (req, res) => {
  const { code, state, error } = req.query;
  if (error) {
    res.redirect(loginRedirect(error === 'access_denied' ? 'Google sign-in was cancelled' : String(error)));
    return;
  }
  if (!(await consumeOAuthState(state, 'google')) || typeof code !== 'string') {
    res.redirect(loginRedirect('Sign-in link expired, please try again'));
    return;
  }
  try {
    const profile = await fetchGoogleProfile(code);
    if (!profile.emailVerified) {
      res.redirect(loginRedirect('Your Google email address is not verified'));
      return;
    }
    const user = await upsertGoogleUser({
      sub: profile.sub,
      email: profile.email,
      name: profile.name,
      avatarUrl: profile.picture,
    });
    // The token goes in the URL fragment (#), which browsers never send to servers.
    res.redirect(`${env.appUrl}/auth/callback#token=${encodeURIComponent(signToken(toPublicUser(user)))}`);
  } catch (err) {
    log.warn('google sign-in failed:', err instanceof Error ? err.message : err);
    res.redirect(loginRedirect('Google sign-in failed, please try again'));
  }
});
