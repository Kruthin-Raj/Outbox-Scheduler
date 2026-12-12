# Outbox Email Scheduler

A production-style email scheduler with a dashboard: schedule a campaign for a start time, and the system sends one email per recipient through Ethereal SMTP. It enforces hourly limits and a minimum delay between sends, survives restarts without losing or duplicating emails, and posts a Slack alert when a sender hits its hourly limit.

> **Live link: not hosted yet. The app runs locally, and the demo video shows every feature.**
> No free host could run this project as-is. It needs:
> - an **always-on BullMQ worker** to send the delayed emails, which rules out serverless hosts such as Vercel and Netlify;
> - **outbound SMTP on port 587** for Ethereal, which Render's and Railway's free tiers block;
> - **HTTPS** for the Google and Slack OAuth callbacks.
>
> The remaining free options (Koyeb, Fly.io, Oracle Cloud, Azure, Heroku, DigitalOcean) now require a payment card or a verified college email, which I couldn't provide in time. The code is ready to deploy as one service (`npm run build`, then `npm start`) on any host that allows a long-running process. See [8. Hosting](#8-hosting) for details, and [3](#3-running-the-backend) / [4](#4-running-the-frontend) to run it locally.
>
> **Demo video:** linked in the submission form.

| Layer | Stack |
|---|---|
| Backend | Node.js 20+, **TypeScript**, **Express 5**, **BullMQ** on **Redis**, **PostgreSQL** (`pg`, plain SQL with migrations), **Elasticsearch 9**, Nodemailer → **Ethereal**, Bull Board |
| Frontend | **React 19 + TypeScript**, Vite, **Tailwind CSS 4**, React Router, lucide icons, DOMPurify |
| Auth and integrations | **Google OAuth 2.0** (authorization-code flow) plus email/password, JWT; **Slack OAuth v2** (incoming webhooks) |

```
.
├── backend/
│   ├── migrations/            SQL schema (applied automatically on start)
│   ├── src/
│   │   ├── server.ts          API process entry
│   │   ├── worker.ts          BullMQ worker process entry
│   │   ├── app.ts             Express app (routes, Bull Board, serves the built frontend)
│   │   ├── routes/            auth (incl. Google), emails, senders, integrations (Slack), health
│   │   ├── repositories/      SQL for users, senders, emails, slack connections
│   │   ├── services/          mailer, rateLimiter, search (Elasticsearch), slack, google, oauthState
│   │   ├── queue/             BullMQ queue + job helpers
│   │   ├── worker/            job processor + startup reconcile
│   │   ├── admin/             Bull Board (live queue dashboard)
│   │   └── config/env.ts      validated environment variables
│   └── scripts/               setup, load-test, reindex
├── frontend/src/
│   ├── components/ui/         Button, IconButton, TextField, Avatar, Popover, Toast, EmptyState, Spinner
│   ├── components/layout/     AppLayout, Sidebar, UserMenu, Logo
│   ├── components/emails/     EmailRow, StatusPill, StarButton, MailboxToolbar
│   ├── components/compose/    RecipientInput, RichTextEditor, SendLaterPopover, SenderSelect
│   ├── components/integrations/SlackCard
│   ├── pages/                 Login, AuthCallback, Mailbox (Scheduled/Sent), EmailDetail, Compose
│   └── lib/                   api client, auth + stats context, types, hooks, formatting
├── scripts/wsl-services.sh    keeps WSL services awake on Windows
└── docker-compose.yml         optional Postgres + Redis + Elasticsearch
```

---

## 1. Prerequisites

| Tool | Version used | Notes |
|---|---|---|
| Node.js | 24 (20+ works) | npm 11 |
| PostgreSQL | 18 (14+ works) | any reachable instance |
| Redis | 8.0 (6.2+ works) | needs AOF persistence and `noeviction` for BullMQ |
| Elasticsearch | 9.6 | single node, security off for local dev. If it's unavailable, search falls back to Postgres. |

**Option A, Docker:** `docker compose up -d` starts all three. Then set `DATABASE_URL=postgres://outbox:outbox@127.0.0.1:5432/outbox_scheduler`.

**Option B, Windows with WSL (what I used for development):** in the Ubuntu terminal:

```bash
sudo apt-get update
sudo apt-get install -y redis-server postgresql
# Redis: write every change to disk, so delayed jobs survive a Redis restart
redis-cli config set appendonly yes && redis-cli config rewrite
# Postgres: an app user and database
sudo -u postgres psql -c "CREATE ROLE outbox LOGIN PASSWORD 'choose-a-password'"
sudo -u postgres createdb -O outbox outbox_scheduler
# Elasticsearch 9: official apt repository (https://www.elastic.co/docs/deploy-manage/deploy/self-managed/install-elasticsearch-with-debian-package)
# then in /etc/elasticsearch/elasticsearch.yml for local development:
#   discovery.type: single-node, network.host: 127.0.0.1, xpack.security.enabled: false
# and so Windows can reach it through WSL's localhost forwarding (Java otherwise listens on IPv6):
echo '-Djava.net.preferIPv4Stack=true' | sudo tee /etc/elasticsearch/jvm.options.d/ipv4.options
sudo systemctl enable --now elasticsearch
```

> WSL shuts Ubuntu down when nothing is running in it. `npm run services:wsl` (or `npm run dev:wsl`) waits until Redis, Postgres and Elasticsearch answer, then keeps WSL awake while you work.

---

## 2. Setup: environment variables and Ethereal Email

```bash
npm run setup
```

This installs all dependencies and runs `backend/scripts/setup.ts`, which:

1. copies `backend/.env.example` → `backend/.env`
2. generates a random `JWT_SECRET`
3. **creates three free Ethereal sender accounts** (Nodemailer's `createTestAccount`) and stores them in `ETHEREAL_SENDERS`

It's safe to re-run: it only fills in values that are still empty. Then set `DATABASE_URL` for your Postgres.

**Ethereal** is a fake SMTP service: it accepts mail but never delivers it. Every sent email gets a **preview URL** (linked from the email's detail page). You can also log in at <https://ethereal.email/login> with any sender's address and password from `.env` to see its whole mailbox. To add senders by hand, create accounts at <https://ethereal.email/create> and append `user:pass` pairs to `ETHEREAL_SENDERS`.

### Google sign-in (OAuth)

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project. Under **APIs & Services → OAuth consent screen**, choose *External* and add your Google account as a **test user**.
2. Go to **Credentials → Create credentials → OAuth client ID → Web application**. Add this **Authorised redirect URI**:
   `http://localhost:5173/api/auth/google/callback` (deployed: `https://<your-app>/api/auth/google/callback`)
3. Put the client ID and secret in `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` and restart the backend.

### Slack alerts (OAuth)

1. At <https://api.slack.com/apps>, **Create New App → From scratch**, and pick your workspace. Under **Incoming Webhooks**, switch **Activate Incoming Webhooks** on.
2. Under **OAuth & Permissions → Scopes**, add the bot scope **`incoming-webhook`**.
3. Copy **Client ID** and **Client Secret** from *Basic Information* into `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET`.
4. Add the **Redirect URL** under **OAuth & Permissions**. Slack only accepts **https** addresses.
   - **Deployed:** `https://<your-app>/api/integrations/slack/callback`.
   - **Running locally:** open a free HTTPS tunnel to the API with [Cloudflare's quick tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/). No account is needed.
     ```bash
     winget install --id Cloudflare.cloudflared     # once (Windows)
     cloudflared tunnel --url http://localhost:4000  # prints https://<random>.trycloudflare.com
     ```
     Put the printed address in `SLACK_REDIRECT_BASE_URL` and restart the backend. Add `https://<random>.trycloudflare.com/api/integrations/slack/callback` as the Redirect URL in Slack.

     Only Slack's callback goes through the tunnel. You keep using the app on <http://localhost:5173>, and Google sign-in is unchanged. The tunnel address changes each time you start it, so update both places when it does.

### Environment variables (`backend/.env`)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | API port |
| `APP_URL` | `http://localhost:5173` | Where users open the app; OAuth flows redirect back here |
| `API_PUBLIC_URL` | = `APP_URL` | Public API base for OAuth callback URLs (set only if the API is on a different domain) |
| `CLIENT_ORIGIN` | = `APP_URL` | Extra CORS origins, comma-separated |
| `DATABASE_URL` | `postgres://outbox:outbox@127.0.0.1:5432/outbox_scheduler` | PostgreSQL |
| `REDIS_URL` | `redis://127.0.0.1:6379` | Redis (`rediss://` for TLS) |
| `ELASTICSEARCH_URL` / `ELASTICSEARCH_API_KEY` / `ELASTICSEARCH_INDEX` | `http://127.0.0.1:9200` / – / `emails` | Search. Empty URL turns it off. |
| `JWT_SECRET` / `JWT_EXPIRES_IN` | generated / `7d` | Session tokens |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | – | Google sign-in |
| `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET` | – | Slack connect |
| `SLACK_REDIRECT_BASE_URL` | = `API_PUBLIC_URL` | https base for the Slack callback only (a tunnel when running locally) |
| `SMTP_HOST` / `SMTP_PORT` | `smtp.ethereal.email` / `587` | SMTP server |
| `ETHEREAL_SENDERS` | generated (3) | Sender accounts, `user:pass,user:pass` |
| `WORKER_CONCURRENCY` | `5` | Jobs one worker process handles in parallel |
| `MIN_DELAY_BETWEEN_EMAILS_MS` | `2000` | **Minimum 2 seconds between two sends from the same sender** (shared by all workers) |
| `MAX_EMAILS_PER_HOUR_PER_SENDER` | `100` | Hourly cap per sender; extra emails move to the next hour |
| `SEND_ATTEMPTS` | `3` | Tries per email, exponential back-off (5 s, 10 s) |
| `BULL_BOARD_USER` / `BULL_BOARD_PASS` | – | Password-protect `/admin/queues` (recommended when deployed) |

The frontend needs no `.env` in development: Vite proxies `/api` and `/admin` to `localhost:4000`. Set `VITE_API_URL` only when hosting the frontend separately.

---

## 3. Running the backend

The backend is **two processes**, the **API** (Express) and the **worker** (BullMQ). They share Postgres and Redis and can be started, stopped and scaled independently. Both apply pending migrations on start (guarded by a Postgres advisory lock).

```bash
cd backend
npm run dev          # API + worker together, auto-reload on change
# or separately:
npm run dev:api      # http://localhost:4000
npm run dev:worker
```

`npm start` / `start:api` / `start:worker` are the same without file watching. Other scripts:
- `npm run reindex` rebuilds the Elasticsearch index from Postgres.
- `npm run load-test` is described in the demo section.

Health check: `GET /api/health` → `{"ok":true,"postgres":"up","redis":"up","elasticsearch":"up"}`.
**Live queue dashboard (Bull Board):** <http://localhost:5173/admin/queues> (also linked from the sidebar).

## 4. Running the frontend

```bash
cd frontend
npm run dev          # http://localhost:5173
```

**Everything at once** from the project root: `npm run dev` (backend + frontend), or on Windows `npm run dev:wsl` (also keeps the WSL services awake).

**Production build:** `npm run build` then `npm start` at the root. The API then also serves the built React app, so one process tree and one URL serve everything.

---

## 5. Architecture overview

```
 ┌───────────┐ REST/JSON ┌─────────────┐ 1. insert campaign + emails ┌────────────┐
 │ React UI  │ ────────▶ │ Express API │ ───────────────────────────▶ │ PostgreSQL │ source of truth
 └───────────┘ ◀──────── │             │ 3. index for search  ┌─────▶ └─────▲──────┘
   polling 4 s           └──────┬──────┘ ────────────────────┐│             │ claim / mark sent
                                │ 2. delayed job per email   ▼│             │
                                ▼   jobId = email-<id>  ┌───────────────┐   │
                          ┌──────────┐   job due        │ Elasticsearch │   │
                          │  Redis   │ ───────────────▶ └───────────────┘   │
                          │ (BullMQ, │ ┌──────────────────────────────────┴─┐ SMTP ┌──────────┐
                          │ counters)│◀│ Worker: limits → pacing → claim →  │────▶ │ Ethereal │
                          └──────────┘ │ send → mark sent / retry / defer   │      └──────────┘
                                       └──────────────┬─────────────────────┘
                                                      │ hourly limit hit
                                                      ▼
                                                  Slack webhook
```

### How scheduling works (no cron)

1. `POST /api/emails` validates the request and, **in one transaction**, stores a `campaigns` row (subject, HTML body, sender, start time, delay, hourly limit) and **one `emails` row per recipient**. Recipient *i* is scheduled at `startAt + i × delaySeconds` ("Delay between 2 emails").
2. It then adds one **BullMQ delayed job** per email: `delay = scheduledAt − now`, `jobId = "email-<uuid>"`. Redis keeps delayed jobs in a sorted set by due time, and BullMQ promotes them when due. There is no cron and no database polling.
3. The emails are indexed in **Elasticsearch** for search.
4. When a job is due, the **worker**:
   1. loads the email and **skips it unless it's still `scheduled`/`sending`** (idempotency);
   2. checks the **hourly limits** (per sender, and per campaign if set). If one is full, the job is **moved to the next hour window** with `job.moveToDelayed()` + `DelayedError`. It is never dropped and never counted as failed, and the user gets a **Slack alert**;
   3. waits for this **sender's next free send slot** (minimum delay between sends);
   4. **atomically claims** the email: `UPDATE emails SET status='sending' … WHERE id=$1 AND status IN ('scheduled','sending') RETURNING …`. A cancelled or already-sent email can never be claimed;
   5. sends it through that sender's Ethereal SMTP account, stores `sent`, `sent_at`, `message_id` and the **preview URL**, and updates the search index;
   6. on an SMTP error, BullMQ retries with exponential back-off; after the last attempt the email becomes `failed` (it can be retried from its detail page).

### How persistence on restart is handled

- **Jobs live in Redis, not in process memory.** Stopping the API or worker loses nothing; delayed jobs wait in Redis. Emails that fall due while the worker is down are sent right after it starts again. Redis runs with **AOF persistence**, so a Redis restart keeps them too.
- **Startup reconcile (safety net):** when the worker starts, it walks every `scheduled`/`sending` email in Postgres and checks that a live BullMQ job exists. Missing ones are re-queued (for example, Redis lost data, or the API crashed between the insert and the enqueue). The deterministic `jobId` means this **can't create duplicates**, and the atomic claim means an email can't be sent twice.
- **No restart from scratch:** sent emails are `sent` in Postgres, so nothing is re-sent after a restart. Emails moved to a later hour keep their `deferred_until`.
- **Graceful shutdown:** on SIGINT/SIGTERM the worker calls `worker.close()`, letting in-flight sends finish. If a process is killed mid-send, BullMQ's stalled-job check hands the job to another worker.

*Verified:*
1. I scheduled 3 emails 40 s ahead and **killed the backend**.
2. I **deleted one of the jobs from Redis by hand** and waited until all 3 were overdue.
3. I started it again. The worker logged `reconcile: 5 pending email(s) checked, 1 re-queued`, and all 3 were sent **exactly once** (`attempts = 1`), still 2 s apart.

### How rate limiting and concurrency are implemented

| Control | How | Scope |
|---|---|---|
| **Worker concurrency** | `new Worker(…, { concurrency: WORKER_CONCURRENCY })`, plus one pooled SMTP connection per sender. Parallel jobs are safe because each email is claimed with an atomic SQL update and every counter is in Redis. | per worker process |
| **Delay between sends** | `MIN_DELAY_BETWEEN_EMAILS_MS` (default **2 s**). Before sending, a worker reserves the sender's next free time slot with an atomic Redis Lua script that uses Redis' own clock, and waits until then. So two sends from the same sender start at least 2 s apart, **even across several workers and machines**. Different senders send in parallel. | per sender, global |
| **Emails per hour, per sender** | `MAX_EMAILS_PER_HOUR_PER_SENDER`, a fixed-window counter in Redis keyed by `sender + hour window` | per sender, global |
| **Emails per hour, per campaign** | the compose form's **Hourly Limit**, a counter keyed by `campaign + hour window` | per campaign |
| **Compose "Delay between 2 emails"** | spaces recipients' `scheduledAt` times | per campaign |

**Atomic check-and-count:** both hourly counters are checked and incremented by a single Lua script ("if every counter is below its limit, increment them all"). Concurrent workers therefore can't overshoot, and a send blocked by one limit doesn't use up the other.

**When an hourly limit is reached:**
- The email is **re-delayed to the start of the next hour window**, plus a 0–60 s offset taken from its original position in the hour. That **keeps the original order** and avoids a thundering herd at hh:00:00.
- `deferred_until` is saved, so the dashboard shows the new time with a "limit" tag.
- A Slack message is posted to the user's channel.

**Behaviour under load (1000+ emails at the same moment):**
- The API inserts them with one `INSERT … SELECT unnest(...)` and queues them with `addBulk` in chunks of 500, so scheduling 1000 takes well under a second.
- When due, the worker sends them one sender slot every 2 s (about 30/min per sender) until the sender's hourly cap.
- Every email above the cap is moved, in order, to the next window, and so on each hour. Nothing is dropped, and memory use stays flat because waiting emails are Redis entries, not in-process timers.

*Verified:*
- A campaign with **Hourly Limit = 2** and 4 recipients sent 2 and moved the other two (the *last* two, so order was kept) to `09:00:05` in the next window.
- 4 emails from one sender at the same moment **started 2000 / 2005 / 2010 ms apart**.
- The *finish* times vary by 0.5–3 s, which is Ethereal's SMTP latency.

### Search (Elasticsearch)

Every email is indexed (recipient, subject, plain-text body, sender, status, user). The search box sends `q`:
- Elasticsearch runs a typo-tolerant `multi_match` with `fuzziness: AUTO`, plus a prefix match. Email addresses use the `simple` analyzer, so `olive`, `oliv` and `example` all find `olive@example.com`.
- Searches are always filtered to the current user.
- Elasticsearch returns the matching ids, and **Postgres** then applies the tab, the filter, the sort order and the pagination. Postgres stays the source of truth, so a slightly stale index can't show a wrong status.
- If Elasticsearch is down, search falls back to a Postgres `ILIKE` query, and the UI says which one answered.
- A new index is backfilled from Postgres automatically, or with `npm run reindex`.

### Slack notification on rate-limit hit

- "Connect Slack" in the sidebar runs Slack's real **OAuth v2** flow (`incoming-webhook` scope). The user picks a channel, and the backend stores the webhook **per user**.
- The OAuth `state` is random, single-use and stored in Redis for 10 minutes, which protects against CSRF.
- When a send hits an hourly limit, the worker posts to that webhook **at that moment**. A Redis `SET NX` marker keeps it to **one message per user, limit and hour**, so 1000 deferred emails produce one alert, not 1000.
- **No Slack connected:** nothing is sent and nothing crashes.
- **Connect later:** the worker reads the connection from Postgres on every hit, so alerts start immediately, without a redeploy.
- **Slack app removed:** if Slack answers `no_service` / `invalid_token`, the connection is deleted.
- **Disconnect:** removes the connection and revokes the token.
- "Send test" posts a test message.

### Live BullMQ dashboard

[Bull Board](https://github.com/felixmosh/bull-board) is mounted at **`/admin/queues`**. It shows delayed, waiting, active, completed and failed jobs in real time, with each job's data, attempts and errors. It is optionally protected with HTTP Basic auth (`BULL_BOARD_USER` / `BULL_BOARD_PASS`).

---

## 6. Features implemented

### Backend
| Requirement | Implementation |
|---|---|
| **Scheduler** | BullMQ delayed jobs, one per recipient, deterministic job ids, retries with exponential back-off (`queue/emailQueue.ts`, `worker/processor.ts`) |
| **Persistence** | PostgreSQL as source of truth (`migrations/001_init.sql`), Redis AOF, startup reconcile (`worker/reconcile.ts`), graceful shutdown, stalled-job recovery |
| **Rate limiting** | Per-sender and per-campaign hourly Redis counters with an atomic Lua script, deferral to the next window in order (`services/rateLimiter.ts`) |
| **Delay between sends** | Per-sender send-slot reservation in Redis (`reserveSendSlot`) |
| **Concurrency** | Configurable worker concurrency; atomic `UPDATE … RETURNING` claim prevents double sends |
| **Multiple senders** | `ETHEREAL_SENDERS`, a `senders` table synced on startup, one SMTP pool per sender, "From" picker |
| **Idempotency** | Unique job id per email + status-guarded claim + skip if not pending |
| **Search** | Elasticsearch index with a Postgres fallback (`services/search.ts`) |
| **Queue dashboard** | Bull Board at `/admin/queues` (`admin/bullBoard.ts`) |
| **Slack alerts** | OAuth v2 connect/disconnect, per-user webhook, one alert per limit per hour (`services/slack.ts`, `routes/integrations.ts`) |
| **Auth** | Google OAuth 2.0 authorization-code flow with CSRF state, plus email/password (bcrypt); JWT; every query scoped to the user |
| **Validation** | Zod for env vars and every request; per-field 400 errors |

### Frontend (follows the Figma)
| Requirement | Implementation |
|---|---|
| **Login** | Card with **Login with Google**, "or sign up through email", Email ID / Password, green Login; create-account toggle |
| **Header / user** | Sidebar user card with **avatar, name and email**; dropdown with **Logout** |
| **Dashboard** | Sidebar with **Compose**, **Scheduled** and **Sent** (with counts), Slack card, queue dashboard link |
| **Scheduled / Sent lists** | Inbox-style rows: *To*, status pill (orange time pill, grey *Sent*, red *Failed*, "limit" tag when moved), **bold subject** - preview, star. Search (Elasticsearch), filter, refresh, pagination, **loading and empty states**, auto-refresh every 4 s |
| **Email detail** | Back arrow + subject, star, cancel / retry, sender avatar and address, "to …" with delivery details, status note, link to the received message in Ethereal, sanitised HTML body |
| **Compose** | **From** (sender) picker with usage this hour; **To** chips (type, paste, "+N"); **Upload List** (CSV/TXT, shows the number of addresses detected); Subject; **Delay between 2 emails**; **Hourly Limit**; rich text editor with the design's toolbar; **Send Later** popover (date-time picker plus *Tomorrow* presets) |
| **Code quality** | Reusable UI components, typed API responses (`lib/types.ts`), shared hooks, toasts for errors and successes |

### API reference

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/auth/config` | Which of Google / Slack are configured |
| `POST` | `/api/auth/register` · `/api/auth/login` | Email/password → `{ token, user }` |
| `GET` | `/api/auth/google` → `/api/auth/google/callback` | Google OAuth; ends at `/auth/callback#token=…` |
| `GET` | `/api/auth/me` | Current user |
| `GET` | `/api/senders` | Sender accounts + usage this hour |
| `POST` | `/api/emails` | `{ senderId, recipients[], subject, bodyHtml, startAt?, delaySeconds?, hourlyLimit? }` |
| `GET` | `/api/emails?tab=scheduled\|sent&q=&status=&starred=&page=&pageSize=` | List / search |
| `GET` | `/api/emails/stats` | Counts per status, sender usage, queue counts |
| `GET` · `PATCH` | `/api/emails/:id` | Detail · `{ starred }` |
| `POST` | `/api/emails/:id/cancel` · `/api/emails/:id/retry` | Cancel while scheduled · retry a failed email |
| `GET` · `DELETE` | `/api/integrations/slack` | Slack status · disconnect |
| `POST` | `/api/integrations/slack/connect` · `/test` | Get the Slack authorize URL · send a test message |
| `GET` | `/api/health` | Postgres, Redis, Elasticsearch status |
| – | `/admin/queues` | Bull Board |

---

## 7. Demo walkthrough

1. **Log in with Google**: the sidebar shows your avatar, name and email.
2. **Compose:**
   - pick a sender;
   - upload a CSV (the number of addresses detected is shown);
   - set *Delay between 2 emails* = 5 and *Hourly Limit* = 3;
   - write the message, click the clock icon, pick a time 1–2 minutes ahead, then **Send Later**.
3. **Dashboard:** the emails appear under **Scheduled** with orange time pills. When due they move to **Sent**. Open one and click *open the received message* to see it in Ethereal. Open **Queue dashboard** to see the delayed and completed jobs live.
4. **Restart:** schedule emails 1–2 minutes ahead → stop the backend (Ctrl+C) → wait until they're overdue → start it again. The worker logs `reconcile: … checked` and sends them right away, each exactly once.
5. **Rate limit + Slack (bonus):** with Slack connected, run
   ```bash
   npm run load-test -- 20 0 5     # 20 emails now, campaign hourly limit 5
   ```
   - The worker sends 5, two seconds apart, and moves the other 15 to the next hour (they show a "limit" tag).
   - **One** Slack message arrives at the moment the limit is hit.
   - Log in as `loadtest@example.com` / `loadtest123` to see it in the dashboard.

---

## 8. Hosting

**There is no live deployment; the project is submitted as code plus a demo video.** The app needs three things from a host:
- **A process that runs all the time.** The BullMQ worker must be awake to send delayed emails, so serverless platforms such as Vercel and Netlify can only host the website.
- **Outbound SMTP on port 587** for Ethereal. Many free tiers block it: Render's free web services block 25/465/587, and Railway only allows SMTP on paid plans. Ethereal's other port, 2525, belongs to a different service and rejects these accounts.
- **HTTPS**, for the Google and Slack OAuth callbacks.

The free hosts I tried either block SMTP, or need a payment card or a verified college email to sign up. Koyeb, for example, stopped free sign-ups in February 2026.

The app is ready for a standard host (a small VM, or any container platform with a persistent process):
1. Run `npm run build`, then `npm start`. That serves the API, the worker and the website together, so there's one URL.
2. Provide a Postgres URL, a Redis URL (eviction policy `noeviction`) and, optionally, an Elasticsearch URL + API key.
3. Set the variables from section 2, with `APP_URL` set to the public https URL.
4. Add `<APP_URL>/api/auth/google/callback` in Google and `<APP_URL>/api/integrations/slack/callback` in Slack.
5. Set `BULL_BOARD_USER` / `BULL_BOARD_PASS` to protect the queue dashboard.

---

## 9. Assumptions, shortcuts and trade-offs

- **One email per recipient.** A campaign to 500 people becomes 500 independent emails and jobs, each with its own status, retries and preview link.
- **Sender accounts come from configuration** (`ETHEREAL_SENDERS`) and are shared by all users. In a real product each tenant would connect their own sending domains or mailboxes. The user's name is used as the display name and their email as **Reply-To**.
- **At-least-once delivery.** If a worker dies *after* the SMTP server accepted a message but *before* Postgres was updated, the retry can send it again. Exactly-once would need provider-side idempotency keys; the window is a few milliseconds.
- **Fixed hourly windows** (clock hours), so they're simple and cheap. A sliding window or token bucket would be smoother at window edges. A send attempt that later fails still counts towards the hour. Window boundaries use each worker's clock; the pacing slots use Redis' clock.
- **Pacing holds a worker slot while it waits** (at most `concurrency × delay`). That's simple and correct, but with one busy sender, other senders' emails can wait a few seconds for a free slot.
- **Overdue emails are sent immediately** after downtime, not dropped. A real product may want an "expire if more than X late" option.
- **Attachments are not supported.** The paperclip from the design is shown but disabled; the brief doesn't require attachments.
- **The rich text editor uses the browser's built-in editing commands** (`contentEditable` / `execCommand`). They're deprecated but supported everywhere, and they keep the bundle dependency-free. The HTML is sanitised with DOMPurify before being shown.
- **JWT in `localStorage`** rather than httpOnly cookies. That's fine for a demo; production should use httpOnly cookies and refresh tokens. The Google flow passes the token in the URL fragment, which browsers never send to servers.
- **Polling (every 4 s), not WebSockets**, for live updates: simple, and enough at this scale.
- **Elasticsearch is best-effort.** Indexing failures are logged, and search falls back to Postgres. Postgres remains the source of truth.
- **Plain SQL with a small migration runner** instead of an ORM. The queries that matter (bulk insert with `unnest`, the atomic claim) are explicit and easy to review.
- **No automated unit-test suite.** Behaviour was verified with end-to-end scripts against the running system:
  - 52 API checks: auth, validation, ownership, scheduling, delay and send order, cancel, star, Elasticsearch search (typos, per user), hourly limit with deferral, stats, Slack endpoints, Bull Board, SPA fallback;
  - the pacing test;
  - the restart-with-a-deleted-job test;
  - a Slack test against a mock webhook: one alert per window, test message, revoked webhook, disconnect.
- `docker-compose.yml` is provided for convenience. Development used Postgres, Redis and Elasticsearch in WSL.
