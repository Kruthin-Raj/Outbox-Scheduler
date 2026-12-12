import { Router } from 'express';
import { dbIsUp } from '../lib/db.js';
import { redis } from '../lib/redis.js';
import { searchIsUp } from '../services/search.js';

export const healthRouter = Router();

/** 200 when Postgres and Redis are reachable. Elasticsearch is reported but optional. */
healthRouter.get('/', async (_req, res) => {
  const [postgres, redisStatus, elasticsearch] = await Promise.all([
    dbIsUp().then((up) => (up ? 'up' : 'down')),
    redis()
      .ping()
      .then(() => 'up')
      .catch(() => 'down'),
    searchIsUp(),
  ]);
  const ok = postgres === 'up' && redisStatus === 'up';
  res.status(ok ? 200 : 503).json({ ok, postgres, redis: redisStatus, elasticsearch });
});
