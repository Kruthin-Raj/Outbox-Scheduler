import cors from 'cors';
import express from 'express';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BULL_BOARD_PATH, bullBoardAuth, bullBoardRouter, warnIfBoardOpen } from './admin/bullBoard.js';
import { env } from './config/env.js';
import { log } from './lib/logger.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { authRouter } from './routes/auth.js';
import { emailsRouter } from './routes/emails.js';
import { healthRouter } from './routes/health.js';
import { integrationsRouter } from './routes/integrations.js';
import { sendersRouter } from './routes/senders.js';

// Built frontend (frontend/dist). When it exists, the API also serves the website,
// so a single deployment gives one URL with no CORS setup. Override with STATIC_DIR.
const here = dirname(fileURLToPath(import.meta.url));
const staticDir = resolve(process.env.STATIC_DIR ?? join(here, '..', '..', 'frontend', 'dist'));

export function createApp() {
  const app = express();
  app.set('trust proxy', true);
  app.use(cors({ origin: env.corsOrigins }));
  app.use(express.json({ limit: '2mb' }));

  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/emails', emailsRouter);
  app.use('/api/senders', sendersRouter);
  app.use('/api/integrations', integrationsRouter);
  app.use('/api', notFound);

  warnIfBoardOpen();
  app.use(BULL_BOARD_PATH, bullBoardAuth, bullBoardRouter());

  if (existsSync(join(staticDir, 'index.html'))) {
    log.info(`serving frontend from ${staticDir}`);
    app.use(express.static(staticDir, { index: false, maxAge: '1h' }));
    // Single-page app: any other GET (e.g. /compose) returns index.html and React Router takes over.
    app.use((req, res, next) => {
      if (req.method !== 'GET') return next();
      res.sendFile(join(staticDir, 'index.html'));
    });
  }

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
