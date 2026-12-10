# Outbox Email Scheduler

Schedule emails for a future time and have them sent automatically, reliably and at a controlled pace.

- **Backend:** Node.js + TypeScript, Express 5, BullMQ (delayed jobs on Redis), MongoDB (Mongoose), Nodemailer → Ethereal SMTP
- **Frontend:** React 19 + TypeScript, Vite, Tailwind CSS, React Router

```
.
├── backend/            Express API + BullMQ worker
│   ├── src/
│   │   ├── server.ts         API process entry
│   │   ├── worker.ts         Worker process entry
│   │   ├── routes/           auth, emails, health
│   │   ├── queue/            BullMQ queue + job helpers
│   │   ├── worker/           job processor + startup reconcile
│   │   ├── services/         mailer (Ethereal), per-user rate limiter
│   │   ├── models/           User, Email (Mongoose)
│   │   └── config/env.ts     validated environment variables
│   └── scripts/              setup (env + Ethereal account), load-test
├── frontend/           React dashboard
└── docker-compose.yml  optional Redis + MongoDB
```

---

## 1. Prerequisites

| Tool | Version used | Notes |
|---|---|---|
| Node.js | 24 | npm 11 |
| MongoDB | any recent | local install, Atlas, or `docker compose up -d` |
| Redis | 6.2+ (tested on 8.0) | Windows: install inside WSL (Ubuntu) or use Docker |

**Redis on Windows (WSL):**

```bash
# inside the Ubuntu terminal
sudo apt-get update && sudo apt-get install -y redis-server
# turn on disk persistence (AOF) so delayed jobs survive a Redis restart
redis-cli config set appendonly yes && redis-cli config rewrite
```

> WSL shuts the Ubuntu VM down when nothing is running in it, which stops Redis. `npm run redis:wsl` (or `npm run dev:wsl`) keeps it alive while you work.

**Or with Docker:** `docker compose up -d` starts Redis (with AOF persistence) and MongoDB.

---

## 2. Setup (environment variables and Ethereal Email)

```bash
npm run setup
```

This installs all dependencies and runs `backend/scripts/setup.ts`, which:

1. copies `backend/.env.example` → `backend/.env`
2. generates a random `JWT_SECRET`
3. **creates a free Ethereal test account** (via Nodemailer's `createTestAccount`) and writes `ETHEREAL_USER` / `ETHEREAL_PASS` into `.env`

It's safe to re-run: it only fills in values that are still empty.

**Ethereal** is a fake SMTP service: it accepts mail but never delivers it. Every sent email gets a **preview URL** (shown in the dashboard), and you can see the whole inbox by logging in at <https://ethereal.email/login> with the credentials from `backend/.env`.
To set it up by hand instead, create an account at <https://ethereal.email/create> and paste the user/password into `.env`.

### Environment variables (`backend/.env`)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | API port |
| `CLIENT_ORIGIN` | `http://localhost:5173` | CORS allow-list (comma-separated) |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/outbox_scheduler` | MongoDB connection |
| `REDIS_URL` | `redis://127.0.0.1:6379` | Redis connection (`rediss://` for TLS) |
| `JWT_SECRET` / `JWT_EXPIRES_IN` | generated / `7d` | Login tokens |
| `SMTP_HOST` / `SMTP_PORT` | `smtp.ethereal.email` / `587` | SMTP server |
| `ETHEREAL_USER` / `ETHEREAL_PASS` | generated | SMTP credentials |
| `WORKER_CONCURRENCY` | `5` | Emails one worker process sends in parallel |
| `MIN_DELAY_BETWEEN_EMAILS_MS` | `1000` | Pause each worker slot takes after a send |
| `GLOBAL_RATE_LIMIT_MAX` / `GLOBAL_RATE_LIMIT_DURATION_MS` | `20` / `60000` | Max sends per window across **all** workers |
| `MAX_EMAILS_PER_HOUR_PER_USER` | `100` | Per-user hourly cap; extra emails move to the next hour |
| `SEND_ATTEMPTS` | `3` | Retries with exponential back-off (5 s, 10 s, …) |

The frontend needs no `.env` in development (Vite proxies `/api` to `localhost:4000`). See `frontend/.env.example` for hosting it separately.

---

## 3. Running the backend

The backend is **two processes**: the **API** (Express) and the **worker** (BullMQ). They share MongoDB and Redis but can be started, stopped and scaled independently.

```bash
cd backend
npm run dev          # API + worker together, auto-reload on change
# or separately, in two terminals:
npm run dev:api      # http://localhost:4000
npm run dev:worker
```

`npm start` / `start:api` / `start:worker` are the same without file watching.
Health check: `GET http://localhost:4000/api/health` → `{"ok":true,"mongo":"up","redis":"up"}`.

## 4. Running the frontend

```bash
cd frontend
npm run dev          # http://localhost:5173
```

**Everything at once** from the project root: `npm run dev` (backend + frontend), or `npm run dev:wsl` (also keeps WSL Redis alive).

---

## 5. Architecture overview

```
 ┌────────────┐  REST/JSON   ┌──────────────┐   insert rows   ┌──────────┐
 │  React UI  │ ───────────▶ │  Express API │ ──────────────▶ │ MongoDB  │  source of truth:
 │ (Vite)     │ ◀─────────── │              │                 │ emails,  │  what to send and
 └────────────┘   polling    └──────┬───────┘                 │ users    │  what happened
                                    │ add delayed job          └────▲─────┘
                                    ▼ (jobId = email id)             │ claim / mark sent
                              ┌───────────┐   job due   ┌────────────┴──┐   SMTP   ┌──────────┐
                              │   Redis   │ ──────────▶ │ BullMQ worker │ ───────▶ │ Ethereal │
                              │  (BullMQ) │ ◀────────── │ (N slots)     │          └──────────┘
                              └───────────┘  rate-limit └───────────────┘
                                             counters
```

### How scheduling works

1. `POST /api/emails` validates the request and **saves one `Email` document per recipient** in MongoDB with `status: "scheduled"` and its `scheduledAt` time (an optional *gap between recipients* staggers them).
2. For each email it adds a **BullMQ delayed job**: `delay = scheduledAt − now`, and `jobId = "email-<mongoId>"`. No cron and no polling of the database: Redis holds the job in a sorted set keyed by due time, and BullMQ moves it to "waiting" when it's due.
3. The **worker** picks up the due job and:
   - loads the email and skips it if it's already `sent` or `cancelled` (idempotent);
   - checks the **per-user hourly limit** (see below);
   - **atomically claims** it (`scheduled → sending` with a conditional update), so a cancel or a second worker can't race it;
   - sends it through Ethereal and stores `status: "sent"`, `sentAt`, `messageId` and the **preview URL**;
   - on an SMTP error, BullMQ retries with exponential back-off; after the last attempt the email is marked `failed` (you can **Retry** it from the dashboard).
4. The dashboard polls every 3 seconds, so emails move from *Scheduled* to *Sent* on their own.

### How persistence on restart is handled

- **Jobs live in Redis, not in process memory.** Stopping the API or the worker loses nothing: the delayed jobs stay in Redis and the worker picks them up as soon as it starts again. Emails that became due while the server was down are sent straight after startup.
- **Redis itself is durable**: it runs with AOF persistence (`appendonly yes`), so even a Redis restart keeps the jobs.
- **Startup reconcile (safety net):** when the worker starts, it scans MongoDB for emails still `scheduled`/`sending` and checks each has a live BullMQ job. Any that are missing (for example, Redis was wiped, or the API crashed between saving the row and queueing the job) are re-queued. Because the `jobId` is derived from the email id, this **can never create duplicates**.
- **Graceful shutdown:** on Ctrl+C the worker calls `worker.close()`, which lets in-flight sends finish before exiting. If the process is killed hard mid-send, BullMQ's stalled-job detection hands the job to the next worker.

*Verified during development:* scheduled 3 emails 40 s ahead, stopped the backend, **deleted one of the jobs from Redis by hand**, waited until all 3 were overdue, then started it again. The worker logged `reconcile: 3 pending email(s) checked, 1 re-queued`, and all 3 were sent exactly once.

### How rate limiting and concurrency are implemented

Three layers, all configurable through `.env`:

| Layer | Mechanism | Scope |
|---|---|---|
| **Concurrency** | BullMQ `Worker({ concurrency: WORKER_CONCURRENCY })`: that many jobs processed in parallel per worker process. Nodemailer uses a pooled SMTP connection of the same size. | per worker process |
| **Global throughput** | BullMQ's built-in `limiter: { max, duration }`. The counter is in Redis, so it caps the **whole queue** even if you run several worker processes. When the limit is hit, workers stop fetching jobs until the window resets; jobs just wait. | all workers |
| **Per-user hourly cap** | A fixed-window counter per user in Redis (`ratelimit:user:<id>:<hourStart>`), incremented by an **atomic Lua script** (INCR + EXPIRE + roll-back if over the limit), so concurrent workers can't overshoot. When a user is over the limit, the job is **moved back to delayed** until the next hour (plus up to 60 s of jitter) with `job.moveToDelayed()` + `DelayedError`. It is **not dropped and not counted as a failure**, and the dashboard shows a *rate-limited* tag. | per user |
| **Pacing** | `MIN_DELAY_BETWEEN_EMAILS_MS`: each worker slot pauses after a send, smoothing bursts. | per slot |

*Verified:* the load test (30 emails at once, limit 20/min) sent the first batch, **paused about 40 s** until the window reset, then sent the rest. With `MAX_EMAILS_PER_HOUR_PER_USER=2`, 4 emails gave 2 sent and 2 deferred to the start of the next hour.

---

## 6. Features implemented

### Backend
| Requirement | Implementation |
|---|---|
| **Scheduler** | BullMQ delayed jobs (`queue/emailQueue.ts`), one job per recipient, deterministic job ids, retries with exponential back-off |
| **Persistence** | MongoDB as source of truth, Redis AOF, startup reconcile (`worker/reconcile.ts`), graceful shutdown, stalled-job recovery |
| **Rate limiting** | Global BullMQ limiter + per-user hourly Redis counter with deferral (`services/rateLimiter.ts`) + per-slot pacing |
| **Concurrency** | Configurable worker concurrency, pooled SMTP, atomic claim to prevent double sends (`worker/processor.ts`) |
| Auth | Register/login with bcrypt-hashed passwords and JWT; all email routes scoped to the logged-in user |
| Validation | Zod schemas for env vars and every request body; clear 400 errors per field |
| Extras | Cancel a scheduled email, retry a failed one, health endpoint, stats endpoint, load-test script |

### Frontend
| Requirement | Implementation |
|---|---|
| **Login** | Log in / sign up page; token kept in `localStorage`; auto-logout on expiry |
| **Dashboard** | Summary cards (scheduled, sent, failed, *sent this hour / limit*); refreshes every 3 s |
| **Tables** | Tabs for **Scheduled**, **Sent**, Failed and Cancelled; search, pagination, relative times ("in 5m"), Ethereal preview links, row click opens a detail view |
| **Compose** | Multiple recipients (typed or **CSV upload**), subject, message, *send now* or date-time picker, optional gap between recipients |

### API reference

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/auth/register` | `{ name, email, password }` → `{ token, user }` |
| `POST` | `/api/auth/login` | `{ email, password }` → `{ token, user }` |
| `GET` | `/api/auth/me` | Current user |
| `POST` | `/api/emails` | `{ recipients[], subject, body, scheduledAt?, intervalSeconds? }`; omitting `scheduledAt` means send now |
| `GET` | `/api/emails?status=scheduled,sending&q=&page=&pageSize=` | List (paginated) |
| `GET` | `/api/emails/stats` | Counts per status, hourly quota, queue counts |
| `GET` | `/api/emails/:id` | One email |
| `POST` | `/api/emails/:id/cancel` | Cancel while still scheduled |
| `POST` | `/api/emails/:id/retry` | Re-queue a failed email |
| `GET` | `/api/health` | MongoDB and Redis status |

All `/api/emails` routes need `Authorization: Bearer <token>`.

---

## 7. Demo walkthrough

1. **Create scheduled emails:** log in → *Compose* → add a few recipients, pick a time 1–2 minutes ahead → *Schedule*. They appear under **Scheduled** with a countdown.
2. **Dashboard:** when the time comes they move to **Sent**; click *View ↗* to open the email in Ethereal.
3. **Restart scenario:** schedule emails 1–2 minutes ahead → stop the backend (Ctrl+C) → wait until they're overdue → start it again (`npm run dev`). The worker logs the reconcile and sends them straight away.
4. **Rate limiting under load (bonus):**
   ```bash
   npm run load-test -- 60        # 60 emails to send now
   npm run load-test -- 60 30     # ...or 30 seconds from now
   ```
   The terminal prints progress every 3 s and the worker logs each send. With the defaults you'll see bursts of 5 (concurrency) capped at 20 per minute (global limit). Log in as `loadtest@example.com` / `loadtest123` to watch it in the dashboard. Lower `MAX_EMAILS_PER_HOUR_PER_USER` to see emails get the *rate-limited* tag and move to the next hour.

---

## 8. Assumptions, shortcuts and trade-offs

- **One email per recipient.** A batch to 50 people becomes 50 independent emails/jobs, so each has its own status, retry and preview link.
- **Sender address.** Ethereal only accepts its own account as the sender, so every email is sent *from* the Ethereal address with the user's name as the display name and their email as **Reply-To**. With a real provider (SES, SendGrid) you'd verify per-user sender domains.
- **At-least-once delivery.** If the worker crashes *after* the SMTP server accepted the email but *before* MongoDB was updated, the retry can send it again. Avoiding this completely needs provider-side idempotency keys; in practice the window is a few milliseconds.
- **Overdue emails are sent immediately** after downtime, not dropped. A real product might want an "expire if more than X late" option.
- **Per-user limit is a fixed hourly window** (simple, cheap, easy to explain). A sliding window or token bucket would be smoother at the window edges. A send attempt that later fails still counts towards the hour.
- **Rate-limit values come from `.env`** (one global config) rather than per-user settings stored in the database.
- **Simple email + password auth with JWT** in `localStorage` instead of OAuth/Google sign-in or httpOnly cookies. Fine for a demo, but I'd use httpOnly cookies and refresh tokens in production.
- **Polling, not WebSockets**, for live dashboard updates (every 3 s). Simpler and enough at this scale.
- **Plain-text bodies only**; no HTML editor, attachments or templates.
- **MongoDB** was chosen for zero-setup local development; the data model is simple enough that Postgres would work equally well.
- **No automated test suite**; the behaviour was verified with end-to-end scripts (auth, validation, scheduling, cancel, restart with a deleted job, load and per-user limit) whose results are described above.
- `docker-compose.yml` is provided for convenience, but development and testing were done with a local MongoDB and Redis in WSL.
