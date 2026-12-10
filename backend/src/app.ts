import cors from 'cors';
import express from 'express';
import { env } from './config/env.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { authRouter } from './routes/auth.js';
import { emailsRouter } from './routes/emails.js';
import { healthRouter } from './routes/health.js';

export function createApp() {
  const app = express();
  app.use(cors({ origin: env.CLIENT_ORIGIN.split(',').map((o) => o.trim()) }));
  app.use(express.json({ limit: '1mb' }));

  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/emails', emailsRouter);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
