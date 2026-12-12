import { query, withTransaction } from '../lib/db.js';

export interface Sender {
  id: string;
  email: string;
}

/**
 * Make the senders table match the configured Ethereal accounts: add new ones,
 * re-activate returning ones, and deactivate ones no longer configured (kept, not
 * deleted, because old emails still reference them).
 */
export async function syncSenders(emails: string[]): Promise<Sender[]> {
  const list = [...new Set(emails.map((e) => e.toLowerCase()))];
  if (list.length === 0) return listActiveSenders();
  await withTransaction(async (c) => {
    await c.query(
      `INSERT INTO senders (email, active) SELECT unnest($1::text[]), true
       ON CONFLICT (email) DO UPDATE SET active = true`,
      [list],
    );
    await c.query(`UPDATE senders SET active = false WHERE NOT (email = ANY($1::text[]))`, [list]);
  });
  return listActiveSenders();
}

export async function listActiveSenders(): Promise<Sender[]> {
  const { rows } = await query<Sender>('SELECT id, email FROM senders WHERE active ORDER BY created_at, email');
  return rows;
}

export async function getActiveSender(id: string): Promise<Sender | null> {
  const { rows } = await query<Sender>('SELECT id, email FROM senders WHERE id = $1 AND active', [id]);
  return rows[0] ?? null;
}
