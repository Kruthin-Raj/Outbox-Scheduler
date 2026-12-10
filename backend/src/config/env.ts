import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

const int = (def: number) => z.coerce.number().int().nonnegative().default(def);

const schema = z.object({
  PORT: int(4000),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),

  MONGO_URI: z.string().default('mongodb://127.0.0.1:27017/outbox_scheduler'),
  REDIS_URL: z.string().default('redis://127.0.0.1:6379'),

  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters (run `npm run setup`)'),
  JWT_EXPIRES_IN: z.string().default('7d'),

  SMTP_HOST: z.string().default('smtp.ethereal.email'),
  SMTP_PORT: int(587),
  ETHEREAL_USER: z.string().default(''),
  ETHEREAL_PASS: z.string().default(''),

  WORKER_CONCURRENCY: z.coerce.number().int().min(1).default(5),
  MIN_DELAY_BETWEEN_EMAILS_MS: int(1000),
  GLOBAL_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(20),
  GLOBAL_RATE_LIMIT_DURATION_MS: z.coerce.number().int().min(1).default(60_000),
  MAX_EMAILS_PER_HOUR_PER_USER: z.coerce.number().int().min(1).default(100),
  SEND_ATTEMPTS: z.coerce.number().int().min(1).default(3),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:');
  for (const issue of parsed.error.issues) {
    console.error(`  ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = parsed.data;
