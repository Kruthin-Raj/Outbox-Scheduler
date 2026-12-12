import { query } from '../lib/db.js';

export interface SlackConnection {
  userId: string;
  teamId: string | null;
  teamName: string | null;
  channel: string | null;
  webhookUrl: string;
  accessToken: string | null;
  createdAt: Date;
}

interface Row {
  user_id: string;
  team_id: string | null;
  team_name: string | null;
  channel: string | null;
  webhook_url: string;
  access_token: string | null;
  created_at: Date;
}

const map = (r: Row): SlackConnection => ({
  userId: r.user_id,
  teamId: r.team_id,
  teamName: r.team_name,
  channel: r.channel,
  webhookUrl: r.webhook_url,
  accessToken: r.access_token,
  createdAt: r.created_at,
});

export async function getSlackConnection(userId: string): Promise<SlackConnection | null> {
  const { rows } = await query<Row>('SELECT * FROM slack_connections WHERE user_id = $1', [userId]);
  return rows[0] ? map(rows[0]) : null;
}

/** Connecting again (e.g. to a different channel) replaces the old connection. */
export async function saveSlackConnection(c: Omit<SlackConnection, 'createdAt'>): Promise<void> {
  await query(
    `INSERT INTO slack_connections (user_id, team_id, team_name, channel, webhook_url, access_token)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id) DO UPDATE SET
       team_id = EXCLUDED.team_id, team_name = EXCLUDED.team_name, channel = EXCLUDED.channel,
       webhook_url = EXCLUDED.webhook_url, access_token = EXCLUDED.access_token, updated_at = now()`,
    [c.userId, c.teamId, c.teamName, c.channel, c.webhookUrl, c.accessToken],
  );
}

export async function deleteSlackConnection(userId: string): Promise<SlackConnection | null> {
  const { rows } = await query<Row>('DELETE FROM slack_connections WHERE user_id = $1 RETURNING *', [userId]);
  return rows[0] ? map(rows[0]) : null;
}
