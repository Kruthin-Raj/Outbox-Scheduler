import { query, withTransaction } from '../lib/db.js';

export const EMAIL_STATUSES = ['scheduled', 'sending', 'sent', 'failed', 'cancelled'] as const;
export type EmailStatus = (typeof EMAIL_STATUSES)[number];

/** Row shown in the Scheduled / Sent lists. */
export interface EmailSummary {
  id: string;
  campaignId: string;
  to: string;
  subject: string;
  preview: string;
  senderEmail: string;
  status: EmailStatus;
  scheduledAt: Date;
  deferredUntil: Date | null;
  sentAt: Date | null;
  previewUrl: string | null;
  attempts: number;
  error: string | null;
  starred: boolean;
}

/** Everything about one email (detail page, worker). */
export interface EmailRecord extends EmailSummary {
  userId: string;
  senderId: string;
  position: number;
  bodyHtml: string;
  bodyText: string;
  hourlyLimit: number | null;
  delaySeconds: number;
  messageId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const FROM = `
  FROM emails e
  JOIN campaigns c ON c.id = e.campaign_id
  JOIN senders s ON s.id = e.sender_id`;

const SUMMARY_COLUMNS = `
  e.id, e.campaign_id, e.to_email, c.subject, left(c.body_text, 160) AS preview, s.email AS sender_email,
  e.status, e.scheduled_at, e.deferred_until, e.sent_at, e.preview_url, e.attempts, e.error, e.starred`;

const RECORD_COLUMNS = `${SUMMARY_COLUMNS},
  e.user_id, e.sender_id, e.position, c.body_html, c.body_text, c.hourly_limit, c.delay_seconds,
  e.message_id, e.created_at, e.updated_at`;

/* eslint-disable @typescript-eslint/no-explicit-any */
const toSummary = (r: any): EmailSummary => ({
  id: r.id,
  campaignId: r.campaign_id,
  to: r.to_email,
  subject: r.subject,
  preview: r.preview,
  senderEmail: r.sender_email,
  status: r.status,
  scheduledAt: r.scheduled_at,
  deferredUntil: r.deferred_until,
  sentAt: r.sent_at,
  previewUrl: r.preview_url,
  attempts: r.attempts,
  error: r.error,
  starred: r.starred,
});

const toRecord = (r: any): EmailRecord => ({
  ...toSummary(r),
  userId: r.user_id,
  senderId: r.sender_id,
  position: r.position,
  bodyHtml: r.body_html,
  bodyText: r.body_text,
  hourlyLimit: r.hourly_limit,
  delaySeconds: r.delay_seconds,
  messageId: r.message_id,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});
/* eslint-enable @typescript-eslint/no-explicit-any */

/** When the job should actually run (a rate-limit deferral overrides the original time). */
export const dueAt = (e: { scheduledAt: Date; deferredUntil?: Date | null }): Date =>
  e.deferredUntil && e.deferredUntil > e.scheduledAt ? e.deferredUntil : e.scheduledAt;

export interface NewCampaign {
  userId: string;
  senderId: string;
  subject: string;
  bodyHtml: string;
  bodyText: string;
  startAt: Date;
  delaySeconds: number;
  hourlyLimit: number | null;
  recipients: string[];
}

export interface CreatedEmail {
  id: string;
  to: string;
  position: number;
  scheduledAt: Date;
  deferredUntil: null;
}

/**
 * Store a campaign and one email row per recipient in a single transaction.
 * Recipient i is scheduled at startAt + i * delaySeconds.
 */
export async function createCampaign(input: NewCampaign): Promise<{ campaignId: string; emails: CreatedEmail[] }> {
  return withTransaction(async (c) => {
    const campaign = await c.query<{ id: string }>(
      `INSERT INTO campaigns (user_id, sender_id, subject, body_html, body_text, start_at, delay_seconds, hourly_limit, recipient_count)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [
        input.userId,
        input.senderId,
        input.subject,
        input.bodyHtml,
        input.bodyText,
        input.startAt,
        input.delaySeconds,
        input.hourlyLimit,
        input.recipients.length,
      ],
    );
    const campaignId = campaign.rows[0]!.id;
    const inserted = await c.query<{ id: string; to_email: string; position: number; scheduled_at: Date }>(
      `INSERT INTO emails (campaign_id, user_id, sender_id, to_email, position, scheduled_at)
       SELECT $1, $2, $3, r.to_email, r.ord - 1, $4::timestamptz + make_interval(secs => (r.ord - 1) * $5::int)
       FROM unnest($6::text[]) WITH ORDINALITY AS r(to_email, ord)
       RETURNING id, to_email, position, scheduled_at`,
      [campaignId, input.userId, input.senderId, input.startAt, input.delaySeconds, input.recipients],
    );
    const emails = inserted.rows
      .map((r) => ({ id: r.id, to: r.to_email, position: r.position, scheduledAt: r.scheduled_at, deferredUntil: null }))
      .sort((a, b) => a.position - b.position);
    return { campaignId, emails };
  });
}

export interface ListParams {
  userId: string;
  statuses: EmailStatus[];
  /** Restrict to these ids (from Elasticsearch). */
  ids?: string[] | null;
  /** Postgres fallback search when Elasticsearch is not available. */
  text?: string | null;
  starredOnly?: boolean;
  order: 'due_asc' | 'sent_desc';
  limit: number;
  offset: number;
}

export async function listEmails(p: ListParams): Promise<{ items: EmailSummary[]; total: number }> {
  const params: unknown[] = [p.userId, p.statuses];
  const where = ['e.user_id = $1', 'e.status = ANY($2::text[])'];
  if (p.ids) {
    params.push(p.ids);
    where.push(`e.id = ANY($${params.length}::uuid[])`);
  }
  if (p.text) {
    params.push(`%${p.text.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`);
    const n = params.length;
    where.push(`(e.to_email ILIKE $${n} OR c.subject ILIKE $${n} OR c.body_text ILIKE $${n})`);
  }
  if (p.starredOnly) where.push('e.starred');

  const order =
    p.order === 'due_asc'
      ? 'GREATEST(e.scheduled_at, COALESCE(e.deferred_until, e.scheduled_at)) ASC, e.position ASC'
      : 'COALESCE(e.sent_at, e.updated_at) DESC, e.id';

  const whereSql = where.join(' AND ');
  const [rows, count] = await Promise.all([
    query(`SELECT ${SUMMARY_COLUMNS} ${FROM} WHERE ${whereSql} ORDER BY ${order} LIMIT ${p.limit} OFFSET ${p.offset}`, params),
    query<{ n: number }>(`SELECT COUNT(*) AS n ${FROM} WHERE ${whereSql}`, params),
  ]);
  return { items: rows.rows.map(toSummary), total: count.rows[0]?.n ?? 0 };
}

export async function countByStatus(userId: string): Promise<Record<EmailStatus, number>> {
  const { rows } = await query<{ status: EmailStatus; n: number }>(
    'SELECT status, COUNT(*) AS n FROM emails WHERE user_id = $1 GROUP BY status',
    [userId],
  );
  const counts = Object.fromEntries(EMAIL_STATUSES.map((s) => [s, 0])) as Record<EmailStatus, number>;
  for (const r of rows) counts[r.status] = r.n;
  return counts;
}

export async function getEmail(id: string): Promise<EmailRecord | null> {
  const { rows } = await query(`SELECT ${RECORD_COLUMNS} ${FROM} WHERE e.id = $1`, [id]);
  return rows[0] ? toRecord(rows[0]) : null;
}

export async function getEmailForUser(id: string, userId: string): Promise<EmailRecord | null> {
  const { rows } = await query(`SELECT ${RECORD_COLUMNS} ${FROM} WHERE e.id = $1 AND e.user_id = $2`, [id, userId]);
  return rows[0] ? toRecord(rows[0]) : null;
}

/**
 * The idempotency guard. Only one caller can move an email into 'sending';
 * a cancelled or already-sent email is never claimed. 'sending' is accepted so a
 * BullMQ retry after a crash mid-send can claim it again.
 */
export async function claimEmail(id: string): Promise<{ attempts: number } | null> {
  const { rows } = await query<{ attempts: number }>(
    `UPDATE emails SET status = 'sending', attempts = attempts + 1, updated_at = now()
     WHERE id = $1 AND status IN ('scheduled', 'sending') RETURNING attempts`,
    [id],
  );
  return rows[0] ?? null;
}

export async function markSent(id: string, messageId: string, previewUrl: string | null): Promise<Date> {
  const { rows } = await query<{ sent_at: Date }>(
    `UPDATE emails SET status = 'sent', sent_at = now(), message_id = $2, preview_url = $3, error = NULL, updated_at = now()
     WHERE id = $1 RETURNING sent_at`,
    [id, messageId, previewUrl],
  );
  return rows[0]?.sent_at ?? new Date();
}

/** After a failed send: 'failed' on the last attempt, otherwise back to 'scheduled' for the retry. */
export async function markSendError(id: string, final: boolean, message: string): Promise<void> {
  await query(
    `UPDATE emails SET status = $2, error = $3, updated_at = now() WHERE id = $1 AND status = 'sending'`,
    [id, final ? 'failed' : 'scheduled', message.slice(0, 1000)],
  );
}

export async function deferEmail(id: string, until: Date): Promise<void> {
  await query(
    `UPDATE emails SET deferred_until = $2, updated_at = now() WHERE id = $1 AND status = 'scheduled'`,
    [id, until],
  );
}

export async function cancelEmail(id: string, userId: string): Promise<boolean> {
  const { rowCount } = await query(
    `UPDATE emails SET status = 'cancelled', updated_at = now()
     WHERE id = $1 AND user_id = $2 AND status = 'scheduled'`,
    [id, userId],
  );
  return rowCount === 1;
}

export async function retryEmail(id: string, userId: string): Promise<CreatedEmail | null> {
  const { rows } = await query<{ id: string; to_email: string; position: number; scheduled_at: Date }>(
    `UPDATE emails SET status = 'scheduled', scheduled_at = now(), deferred_until = NULL, error = NULL, updated_at = now()
     WHERE id = $1 AND user_id = $2 AND status = 'failed'
     RETURNING id, to_email, position, scheduled_at`,
    [id, userId],
  );
  const r = rows[0];
  return r ? { id: r.id, to: r.to_email, position: r.position, scheduledAt: r.scheduled_at, deferredUntil: null } : null;
}

export async function setStarred(id: string, userId: string, starred: boolean): Promise<boolean> {
  const { rowCount } = await query('UPDATE emails SET starred = $3 WHERE id = $1 AND user_id = $2', [id, userId, starred]);
  return rowCount === 1;
}

export async function resetSendingToScheduled(id: string): Promise<void> {
  await query(`UPDATE emails SET status = 'scheduled', updated_at = now() WHERE id = $1 AND status = 'sending'`, [id]);
}

export interface PendingEmail {
  id: string;
  status: EmailStatus;
  scheduledAt: Date;
  deferredUntil: Date | null;
}

/** Keyset-paginated scan of emails that still need sending (used by the startup reconcile). */
export async function pendingEmailsAfter(afterId: string | null, limit: number): Promise<PendingEmail[]> {
  const { rows } = await query<{ id: string; status: EmailStatus; scheduled_at: Date; deferred_until: Date | null }>(
    `SELECT id, status, scheduled_at, deferred_until FROM emails
     WHERE status IN ('scheduled', 'sending') AND ($1::uuid IS NULL OR id > $1::uuid)
     ORDER BY id LIMIT $2`,
    [afterId, limit],
  );
  return rows.map((r) => ({ id: r.id, status: r.status, scheduledAt: r.scheduled_at, deferredUntil: r.deferred_until }));
}

export interface IndexableEmail {
  id: string;
  userId: string;
  to: string;
  subject: string;
  body: string;
  senderEmail: string;
  status: EmailStatus;
  scheduledAt: Date;
  sentAt: Date | null;
}

/** Keyset-paginated scan of all emails, for (re)building the search index. */
export async function emailsForIndexAfter(afterId: string | null, limit: number): Promise<IndexableEmail[]> {
  const { rows } = await query(
    `SELECT e.id, e.user_id, e.to_email, c.subject, c.body_text, s.email AS sender_email, e.status, e.scheduled_at, e.sent_at
     ${FROM} WHERE ($1::uuid IS NULL OR e.id > $1::uuid) ORDER BY e.id LIMIT $2`,
    [afterId, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    to: r.to_email,
    subject: r.subject,
    body: r.body_text,
    senderEmail: r.sender_email,
    status: r.status,
    scheduledAt: r.scheduled_at,
    sentAt: r.sent_at,
  }));
}
