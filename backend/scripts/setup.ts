/**
 * One-time setup: creates backend/.env from .env.example, generates a JWT secret,
 * and creates a free Ethereal test inbox if none is configured. Safe to re-run:
 * it only fills values that are still empty or placeholders.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const envPath = join(root, '.env');
const examplePath = join(root, '.env.example');

if (!existsSync(envPath)) {
  writeFileSync(envPath, readFileSync(examplePath, 'utf8'));
  console.log('Created .env from .env.example');
}

let text = readFileSync(envPath, 'utf8');
const get = (key: string) => text.match(new RegExp(`^${key}=(.*)$`, 'm'))?.[1]?.trim() ?? '';
const set = (key: string, value: string) => {
  const line = `${key}=${value}`;
  text = new RegExp(`^${key}=.*$`, 'm').test(text)
    ? text.replace(new RegExp(`^${key}=.*$`, 'm'), line)
    : `${text.trimEnd()}\n${line}\n`;
};

const secret = get('JWT_SECRET');
if (!secret || secret === 'change-me' || secret.length < 16) {
  set('JWT_SECRET', randomBytes(32).toString('hex'));
  console.log('Generated JWT_SECRET');
}

if (!get('ETHEREAL_USER') || !get('ETHEREAL_PASS')) {
  console.log('Creating an Ethereal test account...');
  const acct = await nodemailer.createTestAccount();
  set('ETHEREAL_USER', acct.user);
  set('ETHEREAL_PASS', acct.pass);
  set('SMTP_HOST', acct.smtp.host);
  set('SMTP_PORT', String(acct.smtp.port));
  console.log(`Ethereal account created: ${acct.user}`);
  console.log('Log in at https://ethereal.email/login with the ETHEREAL_USER / ETHEREAL_PASS in .env to see all sent mail.');
} else {
  console.log(`Ethereal already configured (${get('ETHEREAL_USER')})`);
}

writeFileSync(envPath, text);
console.log('Setup complete.');
