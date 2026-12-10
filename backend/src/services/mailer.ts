import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../config/env.js';
import { log } from '../lib/logger.js';

let transporter: Transporter | null = null;
let fromAddress = '';

/**
 * SMTP transport to Ethereal. Ethereal accepts the mail but never delivers it;
 * every message gets a preview URL where you can read it in the browser.
 */
async function getTransporter(): Promise<Transporter> {
  if (transporter) return transporter;

  let user = env.ETHEREAL_USER;
  let pass = env.ETHEREAL_PASS;
  let host = env.SMTP_HOST;
  let port = env.SMTP_PORT;

  if (!user || !pass) {
    // Fallback so the app still works without setup; run `npm run setup` to persist an account.
    log.warn('ETHEREAL_USER/ETHEREAL_PASS not set - creating a temporary Ethereal account for this run');
    const acct = await nodemailer.createTestAccount();
    ({ user, pass } = acct);
    host = acct.smtp.host;
    port = acct.smtp.port;
  }

  fromAddress = user;
  transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
    pool: true,
    maxConnections: env.WORKER_CONCURRENCY,
  });
  await transporter.verify();
  log.info(`SMTP ready (${host}:${port} as ${user})`);
  return transporter;
}

export interface OutgoingEmail {
  to: string;
  subject: string;
  body: string;
  senderName: string;
  replyTo: string;
}

export async function sendEmail(msg: OutgoingEmail) {
  const t = await getTransporter();
  const info = await t.sendMail({
    // Ethereal only accepts its own account as the envelope sender, so the user's
    // address goes in Reply-To and their name in the display name.
    from: { name: `${msg.senderName} (via Outbox)`, address: fromAddress },
    replyTo: msg.replyTo,
    to: msg.to,
    subject: msg.subject,
    text: msg.body,
  });
  const preview = nodemailer.getTestMessageUrl(info);
  return { messageId: info.messageId as string, previewUrl: preview || null };
}

export async function warmUpMailer(): Promise<void> {
  await getTransporter();
}

export function closeMailer(): void {
  transporter?.close();
  transporter = null;
}
