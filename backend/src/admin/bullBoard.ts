import { timingSafeEqual } from 'node:crypto';
import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { ExpressAdapter } from '@bull-board/express';
import type { NextFunction, Request, Response, Router } from 'express';
import { env } from '../config/env.js';
import { log } from '../lib/logger.js';
import { emailQueue } from '../queue/emailQueue.js';

export const BULL_BOARD_PATH = '/admin/queues';

/** Live BullMQ dashboard (Bull Board): delayed, active, completed and failed jobs in real time. */
export function bullBoardRouter(): Router {
  const serverAdapter = new ExpressAdapter();
  serverAdapter.setBasePath(BULL_BOARD_PATH);
  createBullBoard({
    queues: [new BullMQAdapter(emailQueue())],
    serverAdapter,
    options: { uiConfig: { boardTitle: 'Outbox queues' } },
  });
  return serverAdapter.getRouter() as Router;
}

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** HTTP Basic auth for the dashboard when BULL_BOARD_USER/PASS are set. */
export function bullBoardAuth(req: Request, res: Response, next: NextFunction): void {
  if (!env.BULL_BOARD_USER || !env.BULL_BOARD_PASS) return next();
  const header = req.headers.authorization ?? '';
  const [user, ...rest] = Buffer.from(header.replace(/^Basic /, ''), 'base64').toString().split(':');
  if (header.startsWith('Basic ') && same(user ?? '', env.BULL_BOARD_USER) && same(rest.join(':'), env.BULL_BOARD_PASS)) {
    return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="Outbox queues"').status(401).send('Authentication required');
}

export function warnIfBoardOpen(): void {
  if (!env.BULL_BOARD_USER || !env.BULL_BOARD_PASS) {
    log.warn(`queue dashboard at ${BULL_BOARD_PATH} has no password (set BULL_BOARD_USER/BULL_BOARD_PASS)`);
  }
}
