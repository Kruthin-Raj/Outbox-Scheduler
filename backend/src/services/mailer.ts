import nodemailer, { type Transporter } from 'nodemailer';
import { env, type SenderCredentials } from '../config/env.js';
import { log } from '../lib/logger.js';

/** One pooled SMTP connection per Ethereal sender account, keyed by address. */
const transports = new Map<string, Transporter>();
let host = env.SMTP_HOST;
let port = env.SMTP_PORT;

function createTransport(s: SenderCredentials): Transporter {
  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user: s.user, pass: s.pass },
    pool: true,
    maxConnections: Math.min(env.WORKER_CONCURRENCY, 5),
  });
}

/**
 * Open and verify an SMTP connection for each configured sender. Ethereal accepts mail
 * but never delivers it; each message gets a preview URL to read it in the browser.
 * Returns the sender addresses that are ready.
 */
export async function initMailer(): Promise<string[]> {
  let senders = env.etherealSenders;
  if (senders.length === 0) {
    // Fallback so the app still runs without setup; `npm run setup` saves real accounts.
    log.warn('No ETHEREAL_SENDERS configured - creating a temporary Ethereal account for this run');
    const acct = await nodemailer.createTestAccount();
    host = acct.smtp.host;
    port = acct.smtp.port;
    senders = [{ user: acct.user.toLowerCase(), pass: acct.pass }];
  }

  const ready: string[] = [];
  for (const s of senders) {
    const t = createTransport(s);
    try {
      await t.verify();
      transports.set(s.user, t);
      ready.push(s.user);
    } catch (err) {
      t.close();
      log.error(`SMTP login failed for sender ${s.user}: ${err instanceof Error ? err.message : err}`);
    }
  }
  if (ready.length === 0) throw new Error('No sender account could log in to SMTP');
  log.info(`SMTP ready (${host}:${port}) with ${ready.length} sender(s): ${ready.join(', ')}`);
  return ready;
}

export interface OutgoingEmail {
  senderEmail: string;
  senderName: string;
  replyTo: string;
  to: string;
  subject: string;
  html: string;
  text: string;
}

export async function sendEmail(msg: OutgoingEmail) {
  const t = transports.get(msg.senderEmail.toLowerCase());
  if (!t) throw new Error(`No SMTP credentials configured for sender ${msg.senderEmail}`);
  const info = await t.sendMail({
    from: { name: msg.senderName, address: msg.senderEmail },
    replyTo: msg.replyTo,
    to: msg.to,
    subject: msg.subject,
    html: msg.html,
    text: msg.text,
  });
  const preview = nodemailer.getTestMessageUrl(info);
  return { messageId: info.messageId as string, previewUrl: preview || null };
}

export function closeMailer(): void {
  for (const t of transports.values()) t.close();
  transports.clear();
}
