-- Initial schema. PostgreSQL is the source of truth; Redis/BullMQ only holds timers.

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  name          text NOT NULL,
  password_hash text,                 -- null for Google-only accounts
  google_sub    text UNIQUE,          -- Google account id, set after Google sign-in
  avatar_url    text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Ethereal SMTP accounts the app can send from (credentials stay in env, not here).
CREATE TABLE senders (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email      text NOT NULL UNIQUE,
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One "Compose" submission: shared subject/body and sending settings.
CREATE TABLE campaigns (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sender_id       uuid NOT NULL REFERENCES senders(id),
  subject         text NOT NULL,
  body_html       text NOT NULL,
  body_text       text NOT NULL,
  start_at        timestamptz NOT NULL,
  delay_seconds   integer NOT NULL DEFAULT 0 CHECK (delay_seconds >= 0),
  hourly_limit    integer CHECK (hourly_limit IS NULL OR hourly_limit > 0),
  recipient_count integer NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- One row per recipient. The status column is what makes sending idempotent.
CREATE TABLE emails (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id    uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sender_id      uuid NOT NULL REFERENCES senders(id),
  to_email       text NOT NULL,
  position       integer NOT NULL,
  status         text NOT NULL DEFAULT 'scheduled'
                 CHECK (status IN ('scheduled', 'sending', 'sent', 'failed', 'cancelled')),
  scheduled_at   timestamptz NOT NULL,
  deferred_until timestamptz,          -- set when an hourly limit pushes the send to a later hour
  sent_at        timestamptz,
  message_id     text,
  preview_url    text,
  attempts       integer NOT NULL DEFAULT 0,
  error          text,
  starred        boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, to_email)
);

CREATE INDEX emails_user_status_scheduled ON emails (user_id, status, scheduled_at);
CREATE INDEX emails_user_sent ON emails (user_id, sent_at DESC);
CREATE INDEX emails_pending ON emails (id) WHERE status IN ('scheduled', 'sending');

-- Slack "Connect" result per user: where to post rate-limit alerts.
CREATE TABLE slack_connections (
  user_id      uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  team_id      text,
  team_name    text,
  channel      text,
  webhook_url  text NOT NULL,
  access_token text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
