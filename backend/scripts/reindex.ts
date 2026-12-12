/** Rebuild the Elasticsearch index from Postgres: `npm run reindex`. */
import { closeDb } from '../src/lib/db.js';
import { closeSearch, ensureSearchIndex, reindexAll, searchIsUp } from '../src/services/search.js';

const status = await searchIsUp();
if (status !== 'up') {
  console.log(status === 'disabled' ? 'ELASTICSEARCH_URL is not set - nothing to do.' : 'Elasticsearch is not reachable.');
  process.exit(status === 'disabled' ? 0 : 1);
}
await ensureSearchIndex({ backfill: false });
const n = await reindexAll();
console.log(`Indexed ${n} email(s).`);
await closeSearch();
await closeDb();
