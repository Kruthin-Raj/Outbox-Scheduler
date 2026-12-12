import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { listActiveSenders } from '../repositories/senders.js';
import { getSenderUsage } from '../services/rateLimiter.js';

export const sendersRouter = Router();
sendersRouter.use(requireAuth);

/** Sender accounts for the compose "From" dropdown, with this hour's usage. */
sendersRouter.get('/', async (_req, res) => {
  const senders = await listActiveSenders();
  const usage = await getSenderUsage(senders.map((s) => s.id));
  res.json({
    senders: senders.map((s) => ({ ...s, usedThisHour: usage.used[s.id] ?? 0 })),
    hourlyLimitPerSender: usage.limit,
    windowResetsAt: usage.resetsAt,
  });
});
