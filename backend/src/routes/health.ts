import { Router } from 'express';
import mongoose from 'mongoose';
import { redis } from '../lib/redis.js';

export const healthRouter = Router();

healthRouter.get('/', async (_req, res) => {
  const mongo = mongoose.connection.readyState === 1 ? 'up' : 'down';
  const redisStatus = await redis()
    .ping()
    .then(() => 'up')
    .catch(() => 'down');
  const ok = mongo === 'up' && redisStatus === 'up';
  res.status(ok ? 200 : 503).json({ ok, mongo, redis: redisStatus });
});
