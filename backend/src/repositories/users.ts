import { query } from '../lib/db.js';

export interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string | null;
  google_sub: string | null;
  avatar_url: string | null;
  created_at: Date;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
}

export const toPublicUser = (u: UserRow): PublicUser => ({
  id: u.id,
  email: u.email,
  name: u.name,
  avatarUrl: u.avatar_url,
});

export async function findUserById(id: string): Promise<UserRow | null> {
  const { rows } = await query<UserRow>('SELECT * FROM users WHERE id = $1', [id]);
  return rows[0] ?? null;
}

export async function findUserByEmail(email: string): Promise<UserRow | null> {
  const { rows } = await query<UserRow>('SELECT * FROM users WHERE email = $1', [email.toLowerCase()]);
  return rows[0] ?? null;
}

/** Returns null if the email is already taken. */
export async function createPasswordUser(input: {
  email: string;
  name: string;
  passwordHash: string;
}): Promise<UserRow | null> {
  const { rows } = await query<UserRow>(
    `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING RETURNING *`,
    [input.email.toLowerCase(), input.name, input.passwordHash],
  );
  return rows[0] ?? null;
}

/**
 * Sign-in with Google. Matches by Google account id first, then by (Google-verified)
 * email so an existing email/password account gets linked instead of duplicated.
 */
export async function upsertGoogleUser(input: {
  sub: string;
  email: string;
  name: string;
  avatarUrl: string | null;
}): Promise<UserRow> {
  const bySub = await query<UserRow>(
    `UPDATE users SET name = $2, avatar_url = $3 WHERE google_sub = $1 RETURNING *`,
    [input.sub, input.name, input.avatarUrl],
  );
  if (bySub.rows[0]) return bySub.rows[0];

  const { rows } = await query<UserRow>(
    `INSERT INTO users (email, name, google_sub, avatar_url) VALUES ($1, $2, $3, $4)
     ON CONFLICT (email) DO UPDATE
       SET google_sub = EXCLUDED.google_sub, avatar_url = EXCLUDED.avatar_url
     RETURNING *`,
    [input.email.toLowerCase(), input.name, input.sub, input.avatarUrl],
  );
  return rows[0]!;
}
