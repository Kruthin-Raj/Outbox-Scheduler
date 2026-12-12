/**
 * One-time setup: creates backend/.env from .env.example, generates a JWT secret,
 * and creates three free Ethereal sender accounts if none are configured. Safe to
 * re-run: it only fills values that are still empty or placeholders.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';

const SENDER_COUNT = 3;
// Nodemailer caches the first test account per process; we need distinct accounts.
process.env.ETHEREAL_CACHE = 'no';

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

// Existing accounts: ETHEREAL_SENDERS plus a legacy single ETHEREAL_USER/PASS.
const senders = get('ETHEREAL_SENDERS')
  .split(',')
  .map((s) => s.trim())
  .filter((s, i, all) => s.includes(':') && all.findIndex((o) => o.split(':')[0] === s.split(':')[0]) === i);
const legacyUser = get('ETHEREAL_USER');
const legacyPass = get('ETHEREAL_PASS');
if (legacyUser && legacyPass && !senders.some((s) => s.startsWith(`${legacyUser}:`))) {
  senders.unshift(`${legacyUser}:${legacyPass}`);
}

if (senders.length < SENDER_COUNT) {
  console.log(`Creating ${SENDER_COUNT - senders.length} Ethereal sender account(s)...`);
  while (senders.length < SENDER_COUNT) {
    const acct = await nodemailer.createTestAccount();
    senders.push(`${acct.user}:${acct.pass}`);
    set('SMTP_HOST', acct.smtp.host);
    set('SMTP_PORT', String(acct.smtp.port));
    console.log(`  created ${acct.user}`);
  }
}
set('ETHEREAL_SENDERS', senders.join(','));
// The single-account settings are now part of ETHEREAL_SENDERS.
text = text.replace(/^ETHEREAL_(USER|PASS)=.*\n?/gm, '');

console.log(`Senders: ${senders.map((s) => s.split(':')[0]).join(', ')}`);
console.log('See any sender\'s mail at https://ethereal.email/login with its address and password from .env.');

writeFileSync(envPath, text);
console.log('Setup complete.');
