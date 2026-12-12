import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';
import {
  cancelEmail,
  countByStatus,
  createCampaign,
  EMAIL_STATUSES,
  getEmailForUser,
  listEmails,
  retryEmail,
  setStarred,
  type EmailStatus,
} from '../repositories/emails.js';
import { getActiveSender, listActiveSenders } from '../repositories/senders.js';
import { emailQueue, enqueueEmail, enqueueEmails, removeEmailJob } from '../queue/emailQueue.js';
import { getSenderUsage } from '../services/rateLimiter.js';
import { indexEmails, searchEmailIds, updateIndexedEmail } from '../services/search.js';
import { htmlToText } from '../lib/html.js';

export const emailsRouter = Router();
emailsRouter.use(requireAuth);

export const MAX_RECIPIENTS = 5000;
const YEAR_MS = 365 * 24 * 3600 * 1000;

const createSchema = z.object({
  senderId: z.uuid('Choose a sender'),
  recipients: z
    .array(z.email('Invalid email address'))
    .min(1, 'Add at least one recipient')
    .max(MAX_RECIPIENTS, `At most ${MAX_RECIPIENTS} recipients per campaign`),
  subject: z.string().trim().min(1, 'Subject is required').max(200),
  bodyHtml: z.string().max(100_000),
  // ISO timestamp for the first email; omitted/null = start now.
  startAt: z.string().nullish(),
  // Gap between consecutive recipients (seconds).
  delaySeconds: z.coerce.number().int().min(0).max(86_400).default(0),
  // Optional per-campaign cap on emails per hour (on top of the per-sender limit).
  hourlyLimit: z.coerce.number().int().min(1).max(100_000).nullish(),
});

function parseStartAt(raw: string | null | undefined): Date {
  if (!raw) return new Date();
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, 'Start time is not a valid date');
  if (d.getTime() < Date.now() - 60_000) throw new HttpError(400, 'Start time is in the past');
  if (d.getTime() > Date.now() + YEAR_MS) throw new HttpError(400, 'Start time is more than a year away');
  return d;
}

/** Schedule a campaign: one email per recipient. */
emailsRouter.post('/', async (req, res) => {
  const user = currentUser(req);
  const input = createSchema.parse(req.body);
  const bodyText = htmlToText(input.bodyHtml);
  if (!bodyText) throw new HttpError(400, 'Validation failed', [{ field: 'bodyHtml', message: 'Body is required' }]);

  const sender = await getActiveSender(input.senderId);
  if (!sender) throw new HttpError(400, 'That sender is not available');

  const startAt = parseStartAt(input.startAt);
  const recipients = [...new Set(input.recipients.map((r) => r.trim().toLowerCase()))];

  // 1) Persist first: Postgres is the source of truth.
  const { campaignId, emails } = await createCampaign({
    userId: user.id,
    senderId: sender.id,
    subject: input.subject,
    bodyHtml: input.bodyHtml,
    bodyText,
    startAt,
    delaySeconds: input.delaySeconds,
    hourlyLimit: input.hourlyLimit ?? null,
    recipients,
  });

  // 2) Then create the delayed BullMQ jobs. If this crashes, the worker's startup
  //    reconcile finds these 'scheduled' rows and queues them.
  await enqueueEmails(emails);

  // 3) Make them searchable (best effort).
  await indexEmails(
    emails.map((e) => ({
      id: e.id,
      userId: user.id,
      to: e.to,
      subject: input.subject,
      body: bodyText,
      senderEmail: sender.email,
      status: 'scheduled' as const,
      scheduledAt: e.scheduledAt,
      sentAt: null,
    })),
    { waitForSearch: true },
  );

  res.status(201).json({
    campaignId,
    count: emails.length,
    firstSendAt: emails[0]?.scheduledAt,
    lastSendAt: emails[emails.length - 1]?.scheduledAt,
  });
});

const TABS = {
  scheduled: { statuses: ['scheduled', 'sending'] as EmailStatus[], order: 'due_asc' as const },
  sent: { statuses: ['sent', 'failed'] as EmailStatus[], order: 'sent_desc' as const },
  cancelled: { statuses: ['cancelled'] as EmailStatus[], order: 'sent_desc' as const },
};

const listSchema = z.object({
  tab: z.enum(['scheduled', 'sent', 'cancelled']).default('scheduled'),
  // Optional narrower filter within the tab, e.g. status=failed on the Sent tab.
  status: z.string().optional(),
  q: z.string().trim().max(200).optional(),
  starred: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

emailsRouter.get('/', async (req, res) => {
  const user = currentUser(req);
  const { tab, status, q, starred, page, pageSize } = listSchema.parse(req.query);
  const { order } = TABS[tab];

  let statuses = TABS[tab].statuses;
  if (status) {
    const wanted = status.split(',').filter((s): s is EmailStatus => (EMAIL_STATUSES as readonly string[]).includes(s));
    statuses = statuses.filter((s) => wanted.includes(s));
  }

  // Elasticsearch finds the matching ids; Postgres filters, sorts and paginates them.
  let ids: string[] | null = null;
  let text: string | null = null;
  let searchEngine: 'elasticsearch' | 'postgres' | null = null;
  if (q) {
    ids = await searchEmailIds(user.id, q);
    if (ids) searchEngine = 'elasticsearch';
    else {
      text = q;
      searchEngine = 'postgres';
    }
  }

  const { items, total } = await listEmails({
    userId: user.id,
    statuses,
    ids,
    text,
    starredOnly: starred === 'true',
    order,
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  res.json({ items, total, page, pageSize, searchEngine });
});

emailsRouter.get('/stats', async (req, res) => {
  const user = currentUser(req);
  const senders = await listActiveSenders();
  const [counts, usage, queue] = await Promise.all([
    countByStatus(user.id),
    getSenderUsage(senders.map((s) => s.id)),
    emailQueue().getJobCounts('waiting', 'delayed', 'active', 'completed', 'failed', 'prioritized'),
  ]);
  res.json({
    counts,
    senders: senders.map((s) => ({ ...s, usedThisHour: usage.used[s.id] ?? 0 })),
    hourlyLimitPerSender: usage.limit,
    windowResetsAt: usage.resetsAt,
    queue,
  });
});

const idSchema = z.uuid();
function parseId(raw: unknown): string {
  const r = idSchema.safeParse(raw);
  if (!r.success) throw new HttpError(404, 'Email not found');
  return r.data;
}

emailsRouter.get('/:id', async (req, res) => {
  const email = await getEmailForUser(parseId(req.params.id), currentUser(req).id);
  if (!email) throw new HttpError(404, 'Email not found');
  res.json({ email });
});

emailsRouter.patch('/:id', async (req, res) => {
  const { starred } = z.object({ starred: z.boolean() }).parse(req.body);
  const id = parseId(req.params.id);
  if (!(await setStarred(id, currentUser(req).id, starred))) throw new HttpError(404, 'Email not found');
  res.json({ id, starred });
});

/** Cancel a scheduled email (only while it hasn't started sending). */
emailsRouter.post('/:id/cancel', async (req, res) => {
  const user = currentUser(req);
  const id = parseId(req.params.id);
  if (!(await getEmailForUser(id, user.id))) throw new HttpError(404, 'Email not found');
  if (!(await cancelEmail(id, user.id))) throw new HttpError(409, 'Only scheduled emails can be cancelled');
  // Even if a worker picks the job up right now, its claim step skips cancelled emails.
  await removeEmailJob(id);
  await updateIndexedEmail(id, { status: 'cancelled' });
  res.json({ id, status: 'cancelled' });
});

/** Re-queue a failed email to send now. */
emailsRouter.post('/:id/retry', async (req, res) => {
  const user = currentUser(req);
  const id = parseId(req.params.id);
  if (!(await getEmailForUser(id, user.id))) throw new HttpError(404, 'Email not found');
  const email = await retryEmail(id, user.id);
  if (!email) throw new HttpError(409, 'Only failed emails can be retried');
  await removeEmailJob(id);
  await enqueueEmail(email);
  await updateIndexedEmail(id, { status: 'scheduled' });
  res.json({ id, status: 'scheduled' });
});
