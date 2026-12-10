import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { isValidObjectId, Types, type SortOrder } from 'mongoose';
import { z } from 'zod';
import { currentUser, requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';
import { EMAIL_STATUSES, Email, type EmailStatus } from '../models/Email.js';
import { emailQueue, enqueueEmail, enqueueEmails, removeEmailJob } from '../queue/emailQueue.js';
import { getUserQuotaUsage } from '../services/rateLimiter.js';

export const emailsRouter = Router();
emailsRouter.use(requireAuth);

const MAX_RECIPIENTS = 1000;
const YEAR_MS = 365 * 24 * 3600 * 1000;

const createSchema = z.object({
  recipients: z
    .array(z.email('Invalid email address'))
    .min(1, 'Add at least one recipient')
    .max(MAX_RECIPIENTS, `At most ${MAX_RECIPIENTS} recipients per batch`),
  subject: z.string().trim().min(1, 'Subject is required').max(200),
  body: z.string().trim().min(1, 'Body is required').max(20_000),
  // ISO timestamp; omitted or null = send now.
  scheduledAt: z.string().nullish(),
  // Optional gap between consecutive recipients in this batch (seconds).
  intervalSeconds: z.coerce.number().int().min(0).max(86_400).default(0),
});

function parseScheduledAt(raw: string | null | undefined): Date {
  if (!raw) return new Date();
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, 'scheduledAt is not a valid date');
  if (d.getTime() < Date.now() - 60_000) throw new HttpError(400, 'scheduledAt is in the past');
  if (d.getTime() > Date.now() + YEAR_MS) throw new HttpError(400, 'scheduledAt is more than a year away');
  return d;
}

/** Schedule one email per recipient. */
emailsRouter.post('/', async (req, res) => {
  const user = currentUser(req);
  const input = createSchema.parse(req.body);
  const start = parseScheduledAt(input.scheduledAt);
  const recipients = [...new Set(input.recipients.map((r) => r.trim().toLowerCase()))];
  const batchId = randomUUID();

  // 1) Persist first: MongoDB is the source of truth.
  const emails = await Email.insertMany(
    recipients.map((to, i) => ({
      userId: user.id,
      batchId,
      to,
      subject: input.subject,
      body: input.body,
      scheduledAt: new Date(start.getTime() + i * input.intervalSeconds * 1000),
    })),
  );

  // 2) Then create the delayed BullMQ jobs. If this step crashes, the worker's
  //    startup reconcile finds these 'scheduled' rows and queues them.
  await enqueueEmails(emails);

  res.status(201).json({
    batchId,
    count: emails.length,
    firstSendAt: emails[0]?.scheduledAt,
    lastSendAt: emails[emails.length - 1]?.scheduledAt,
  });
});

const listSchema = z.object({
  status: z.string().optional(),
  q: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

emailsRouter.get('/', async (req, res) => {
  const user = currentUser(req);
  const { status, q, page, pageSize } = listSchema.parse(req.query);

  const statuses = (status ? status.split(',') : []).filter((s): s is EmailStatus =>
    (EMAIL_STATUSES as readonly string[]).includes(s),
  );

  const filter: Record<string, unknown> = { userId: user.id };
  if (statuses.length) filter.status = { $in: statuses };
  if (q) {
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ to: rx }, { subject: rx }];
  }

  // Scheduled: soonest first. Sent: newest first. Others: most recently updated.
  let sort: Record<string, SortOrder> = { updatedAt: -1 };
  if (statuses.length && statuses.every((s) => s === 'scheduled' || s === 'sending')) sort = { scheduledAt: 1 };
  else if (statuses.length === 1 && statuses[0] === 'sent') sort = { sentAt: -1 };

  const [items, total] = await Promise.all([
    Email.find(filter)
      .sort(sort)
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    Email.countDocuments(filter),
  ]);

  res.json({ items: items.map(serialize), total, page, pageSize });
});

emailsRouter.get('/stats', async (req, res) => {
  const user = currentUser(req);
  const grouped = await Email.aggregate<{ _id: EmailStatus; n: number }>([
    { $match: { userId: new Types.ObjectId(user.id) } },
    { $group: { _id: '$status', n: { $sum: 1 } } },
  ]);
  const counts = Object.fromEntries(EMAIL_STATUSES.map((s) => [s, 0])) as Record<EmailStatus, number>;
  for (const g of grouped) counts[g._id] = g.n;

  const [quota, queue] = await Promise.all([
    getUserQuotaUsage(user.id),
    emailQueue().getJobCounts('waiting', 'delayed', 'active', 'completed', 'failed', 'prioritized'),
  ]);

  res.json({ counts, quota, queue });
});

emailsRouter.get('/:id', async (req, res) => {
  const email = await findOwned(req.params.id, currentUser(req).id);
  res.json({ email: serialize(email.toObject()) });
});

/** Cancel a scheduled email (only while it hasn't started sending). */
emailsRouter.post('/:id/cancel', async (req, res) => {
  const user = currentUser(req);
  await findOwned(req.params.id, user.id);
  const updated = await Email.findOneAndUpdate(
    { _id: req.params.id, userId: user.id, status: 'scheduled' },
    { status: 'cancelled' },
    { new: true },
  );
  if (!updated) throw new HttpError(409, 'Only scheduled emails can be cancelled');
  // Even if the job is mid-pickup, the worker's claim step skips cancelled emails.
  await removeEmailJob(updated.id as string);
  res.json({ email: serialize(updated.toObject()) });
});

/** Re-queue a failed email to send now. */
emailsRouter.post('/:id/retry', async (req, res) => {
  const user = currentUser(req);
  await findOwned(req.params.id, user.id);
  const updated = await Email.findOneAndUpdate(
    { _id: req.params.id, userId: user.id, status: 'failed' },
    { status: 'scheduled', scheduledAt: new Date(), deferredUntil: null, error: null },
    { new: true },
  );
  if (!updated) throw new HttpError(409, 'Only failed emails can be retried');
  await removeEmailJob(updated.id as string);
  await enqueueEmail(updated);
  res.json({ email: serialize(updated.toObject()) });
});

async function findOwned(id: string, userId: string) {
  if (!isValidObjectId(id)) throw new HttpError(404, 'Email not found');
  const email = await Email.findOne({ _id: id, userId });
  if (!email) throw new HttpError(404, 'Email not found');
  return email;
}

function serialize(e: Record<string, any>) {
  return {
    id: String(e._id),
    batchId: e.batchId,
    to: e.to,
    subject: e.subject,
    body: e.body,
    status: e.status,
    scheduledAt: e.scheduledAt,
    deferredUntil: e.deferredUntil,
    sentAt: e.sentAt,
    previewUrl: e.previewUrl,
    attempts: e.attempts,
    error: e.error,
    createdAt: e.createdAt,
  };
}
