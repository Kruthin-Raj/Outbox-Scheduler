import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

const int = (def: number) => z.coerce.number().int().nonnegative().default(def);
const positive = (def: number) => z.coerce.number().int().min(1).default(def);
const str = (def = '') => z.string().trim().default(def);

const schema = z.object({
  PORT: int(4000),
  // Where users open the app (the frontend). OAuth flows redirect back here.
  APP_URL: str('http://localhost:5173'),
  // Public base URL of this API, used to build OAuth callback URLs. Defaults to APP_URL,
  // which works when the frontend proxies /api (Vite dev server) or the API serves the frontend.
  API_PUBLIC_URL: str(''),
  // CORS allow-list (comma-separated). Defaults to APP_URL.
  CLIENT_ORIGIN: str(''),

  DATABASE_URL: str('postgres://outbox:outbox@127.0.0.1:5432/outbox_scheduler'),
  REDIS_URL: str('redis://127.0.0.1:6379'),

  // Search. Empty URL = Elasticsearch disabled (search falls back to Postgres).
  ELASTICSEARCH_URL: str(''),
  ELASTICSEARCH_API_KEY: str(''),
  ELASTICSEARCH_INDEX: str('emails'),

  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters (run `npm run setup`)'),
  JWT_EXPIRES_IN: str('7d'),

  GOOGLE_CLIENT_ID: str(''),
  GOOGLE_CLIENT_SECRET: str(''),
  SLACK_CLIENT_ID: str(''),
  SLACK_CLIENT_SECRET: str(''),
  // Optional https base for the Slack callback only (Slack requires https). Lets you run
  // the app on http://localhost and point just this callback at an https tunnel to the API.
  SLACK_REDIRECT_BASE_URL: str(''),

  SMTP_HOST: str('smtp.ethereal.email'),
  SMTP_PORT: int(587),
  // Sender accounts: "user1:pass1,user2:pass2". ETHEREAL_USER/PASS is still accepted as one more.
  ETHEREAL_SENDERS: str(''),
  ETHEREAL_USER: str(''),
  ETHEREAL_PASS: str(''),

  WORKER_CONCURRENCY: positive(5),
  MIN_DELAY_BETWEEN_EMAILS_MS: int(2000),
  MAX_EMAILS_PER_HOUR_PER_SENDER: positive(100),
  SEND_ATTEMPTS: positive(3),

  BULL_BOARD_USER: str(''),
  BULL_BOARD_PASS: str(''),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:');
  for (const issue of parsed.error.issues) {
    console.error(`  ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

const raw = parsed.data;
const trimSlash = (u: string) => u.replace(/\/+$/, '');

export interface SenderCredentials {
  user: string;
  pass: string;
}

function parseSenders(): SenderCredentials[] {
  const list: SenderCredentials[] = [];
  for (const entry of raw.ETHEREAL_SENDERS.split(',')) {
    const i = entry.indexOf(':');
    if (i <= 0) continue;
    list.push({ user: entry.slice(0, i).trim().toLowerCase(), pass: entry.slice(i + 1).trim() });
  }
  if (raw.ETHEREAL_USER && raw.ETHEREAL_PASS) {
    list.push({ user: raw.ETHEREAL_USER.toLowerCase(), pass: raw.ETHEREAL_PASS });
  }
  // De-duplicate by address, first one wins.
  return list.filter((s, i) => list.findIndex((o) => o.user === s.user) === i);
}

const appUrl = trimSlash(raw.APP_URL);
const apiPublicUrl = trimSlash(raw.API_PUBLIC_URL || appUrl);

export const env = {
  ...raw,
  appUrl,
  apiPublicUrl,
  slackRedirectBase: trimSlash(raw.SLACK_REDIRECT_BASE_URL || apiPublicUrl),
  corsOrigins: (raw.CLIENT_ORIGIN || appUrl).split(',').map((o) => trimSlash(o.trim())).filter(Boolean),
  etherealSenders: parseSenders(),
};
