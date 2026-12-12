import { Client } from '@elastic/elasticsearch';
import { env } from '../config/env.js';
import { log } from '../lib/logger.js';
import { emailsForIndexAfter, type EmailStatus, type IndexableEmail } from '../repositories/emails.js';

/**
 * Elasticsearch keeps a searchable copy of every email (recipient, subject, body, sender).
 * Postgres stays the source of truth: search only returns matching ids, and the list
 * query then loads those rows from Postgres. Every call here is best-effort, so an
 * Elasticsearch outage never breaks scheduling or sending - search falls back to Postgres.
 */
let client: Client | null = null;
let ready = false; // index known to exist
let lastAttempt = 0;
const RETRY_MS = 15_000;
const INDEX = env.ELASTICSEARCH_INDEX;

export const searchEnabled = () => Boolean(env.ELASTICSEARCH_URL);

function es(): Client | null {
  if (!searchEnabled()) return null;
  if (!client) {
    client = new Client({
      node: env.ELASTICSEARCH_URL,
      ...(env.ELASTICSEARCH_API_KEY ? { auth: { apiKey: env.ELASTICSEARCH_API_KEY } } : {}),
      requestTimeout: 5_000,
      maxRetries: 1,
    });
  }
  return client;
}

const toDoc = (e: IndexableEmail) => ({
  userId: e.userId,
  to: e.to,
  subject: e.subject,
  body: e.body,
  senderEmail: e.senderEmail,
  status: e.status,
  scheduledAt: e.scheduledAt,
  sentAt: e.sentAt,
});

/**
 * Create the index (with our mapping) if it doesn't exist. Called on startup and retried
 * lazily, so search starts working even if Elasticsearch comes up after the app.
 * A freshly created index is filled from Postgres in the background.
 */
export async function ensureSearchIndex({ backfill = true } = {}): Promise<void> {
  const c = es();
  if (!c) {
    log.info('search: ELASTICSEARCH_URL not set - using Postgres search');
    return;
  }
  lastAttempt = Date.now();
  try {
    if (await c.indices.exists({ index: INDEX })) {
      if (!ready) log.info(`search: Elasticsearch index "${INDEX}" ready`);
      ready = true;
      return;
    }
    await c.indices.create({
      index: INDEX,
      mappings: {
        properties: {
          userId: { type: 'keyword' },
          // 'simple' splits addresses on punctuation: john.smith@gmail.com -> john, smith, gmail, com
          to: { type: 'text', analyzer: 'simple' },
          senderEmail: { type: 'text', analyzer: 'simple' },
          subject: { type: 'text' },
          body: { type: 'text' },
          status: { type: 'keyword' },
          scheduledAt: { type: 'date' },
          sentAt: { type: 'date' },
        },
      },
    });
    ready = true;
    log.info(`search: created Elasticsearch index "${INDEX}"`);
    if (!backfill) return;
    reindexAll()
      .then((n) => log.info(`search: indexed ${n} existing email(s)`))
      .catch((err) => log.warn(`search: initial indexing failed (${errMsg(err)})`));
  } catch (err) {
    // Another process may have created it at the same moment - that's fine.
    if (/resource_already_exists/.test(errMsg(err))) {
      ready = true;
      return;
    }
    log.warn(`search: Elasticsearch unavailable (${errMsg(err)}) - using Postgres search for now`);
  }
}

async function ensureReady(): Promise<boolean> {
  if (ready) return true;
  if (!searchEnabled() || Date.now() - lastAttempt < RETRY_MS) return false;
  await ensureSearchIndex();
  return ready;
}

/**
 * Indexes emails. `waitForSearch` makes the request return only once the new documents
 * are searchable (Elasticsearch refreshes about once a second), so a campaign can be
 * found straight after it is created. Bulk backfills skip the wait.
 */
export async function indexEmails(emails: IndexableEmail[], opts: { waitForSearch?: boolean } = {}): Promise<void> {
  const c = es();
  if (!c || emails.length === 0 || !(await ensureReady())) return;
  const operations = emails.flatMap((e) => [{ index: { _index: INDEX, _id: e.id } }, toDoc(e)]);
  try {
    let res;
    try {
      res = await c.bulk({ operations, ...(opts.waitForSearch ? { refresh: 'wait_for' as const } : {}) });
    } catch (err) {
      if (!opts.waitForSearch) throw err;
      // Some hosted offerings restrict the refresh parameter; index without waiting.
      log.warn(`search: indexing with refresh=wait_for failed (${errMsg(err)}), retrying without it`);
      res = await c.bulk({ operations });
    }
    if (res.errors) log.warn('search: some emails failed to index');
  } catch (err) {
    log.warn(`search: indexing failed (${errMsg(err)})`);
  }
}

export async function updateIndexedEmail(id: string, fields: { status: EmailStatus; sentAt?: Date | null }) {
  const c = es();
  if (!c || !(await ensureReady())) return;
  try {
    await c.update({ index: INDEX, id, doc: fields, retry_on_conflict: 3 });
  } catch (err) {
    // A missing document is fine (e.g. it was created while Elasticsearch was down).
    if ((err as { meta?: { statusCode?: number } }).meta?.statusCode !== 404) {
      log.warn(`search: update failed for ${id} (${errMsg(err)})`);
    }
  }
}

/**
 * Full-text search within one user's emails. Matches whole words with typo tolerance
 * and also prefixes, so "joh" finds john@... Returns matching ids (most relevant first),
 * or null if Elasticsearch is not available so the caller can fall back to Postgres.
 */
export async function searchEmailIds(userId: string, text: string, limit = 1000): Promise<string[] | null> {
  const c = es();
  if (!c || !(await ensureReady())) return null;
  try {
    const fields = ['to^3', 'subject^2', 'body', 'senderEmail'];
    const res = await c.search({
      index: INDEX,
      size: limit,
      _source: false,
      query: {
        bool: {
          filter: [{ term: { userId } }],
          should: [
            { multi_match: { query: text, fields, fuzziness: 'AUTO' } },
            { multi_match: { query: text, fields, type: 'phrase_prefix' } },
          ],
          minimum_should_match: 1,
        },
      },
    });
    return res.hits.hits.map((h) => h._id).filter((id): id is string => typeof id === 'string');
  } catch (err) {
    log.warn(`search: query failed (${errMsg(err)}) - falling back to Postgres`);
    return null;
  }
}

export async function searchIsUp(): Promise<'up' | 'down' | 'disabled'> {
  const c = es();
  if (!c) return 'disabled';
  try {
    return (await c.ping()) ? 'up' : 'down';
  } catch {
    return 'down';
  }
}

/** Copy every email from Postgres into the index (fresh index, or `npm run reindex`). */
export async function reindexAll(): Promise<number> {
  if (!es()) return 0;
  let after: string | null = null;
  let total = 0;
  for (;;) {
    const page = await emailsForIndexAfter(after, 500);
    if (page.length === 0) break;
    await indexEmails(page);
    total += page.length;
    after = page[page.length - 1]!.id;
  }
  return total;
}

export async function closeSearch(): Promise<void> {
  await client?.close();
  client = null;
}

const errMsg = (err: unknown) => (err instanceof Error ? err.message : String(err));
