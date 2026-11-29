# MealMate — Vercel Deployment Guide (testing)

| | |
|---|---|
| **Frontend** | Next.js on Vercel — root directory `Client` |
| **Backend** | Express on Vercel Serverless Functions — root directory `Server` |
| **Database** | Existing MongoDB Atlas cluster |
| **Postponed** | Socket.IO, automatic background workers (outbox + scheduler) |
| **Entry points** | `Server/api/index.js` (Vercel) · `Server/index.js` (local dev) |

---

## 1. Deployment architecture

```
                    ┌──────────────────────────────┐
 browser  ────────► │  Next.js  (Vercel project A) │
                    │  /api/bff/[...path]  proxy   │
                    └───────────────┬──────────────┘
                                    │ HTTPS + forwarded cookies
                                    ▼
                    ┌──────────────────────────────┐
                    │  Express (Vercel project B)  │
                    │  ALL paths ─► api/index.js   │
                    │  (one serverless function)   │
                    └───────────────┬──────────────┘
                                    │ mongodb+srv (TLS)
                                    ▼
                    ┌──────────────────────────────┐
                    │  MongoDB Atlas (replica set) │
                    └──────────────────────────────┘

  Not deployed:  Socket.IO server  ·  outbox worker  ·  scheduler
```

### Code layout (one app, two entry points)

```
Server/
├── app.js          ← Express assembly ONLY: middleware, routes, auth, CSRF, errors
├── index.js        ← LOCAL/DEV: app + HTTP server + Socket.IO + workers + listen()
├── api/index.js    ← VERCEL: same app, lazy Mongo connect, nothing long-lived
├── config/
│   ├── db.js       ← idempotent, serverless-safe connection
│   └── runtime.js  ← WORKERS_MODE / SCHEDULER_ENABLED capability flags
├── services/outboxWorker.js   ← startOutboxWorker() (kept, disabled on API host)
└── services/schedulerService.js ← startScheduler() (kept, disabled on API host)
```

Why a single function instead of one function per route: the app is an Express
router tree with shared middleware (helmet, CORS, CSRF, session, rate limits,
error handler). Fanning it out would duplicate all of that and change behaviour;
one catch-all function is the standard, supported Express-on-Vercel pattern.

`api/index.js`:
- imports the **same** `app` that local dev uses → identical route table
- never calls `app.listen()` (Vercel owns the socket)
- never imports Socket.IO or the worker starters
- connects to MongoDB lazily, once per warm container, and **reuses** it
- returns `503 {"msg":"Database connection failed"}` if Atlas is unreachable
  (instead of crashing the function)

---

## 2. Required Vercel project configuration (backend)

Create a **new** Vercel project (do not reuse the frontend project).

| Setting | Value |
|---|---|
| Framework preset | **Other** |
| **Root Directory** | `Server` |
| Build Command | leave empty (no build step) |
| Output Directory | leave empty |
| Install Command | `npm install` |
| Node.js version | **20.x** (`engines.node: ">=20.0.0"` in `package.json`) |

`Server/vercel.json` (already committed):

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": null,
  "rewrites": [{ "source": "/(.*)", "destination": "/api/index.js" }],
  "functions": { "api/index.js": { "maxDuration": 30, "memory": 1024 } }
}
```

Notes:
- `rewrites` forwards **every** path (including `/`, `/api/health`, all
  `/api/**`) to the function, so existing API paths are unchanged.
- No `cleanUrls`/`trailingSlash` rules — those caused redirect loops and 308s
  on the extensionless API paths.
- The old `env: {"NODE_ENV":"production"}` was dropped; Vercel already sets it.
- `maxDuration` is capped per plan (Hobby 60 s, Pro 300 s). 30 s is plenty for
  the report/PDF/XLSX export routes; if an export ever needs more, raise it
  *and* the `config.maxDuration` export in `api/index.js`.

---

## 3. Root directory & build settings

The repository contains **both** apps. Two separate Vercel projects:

| Project | Root Directory | Notes |
|---|---|---|
| `mealmate-client` | `Client` | Next.js, own env vars (`BACKEND_URL`, …) |
| `mealmate-api` | `Server` | Express, env vars below |

If you ever deploy from the repository root instead, set
`"rootDirectory": "Server"` in the project settings — the `vercel.json` here
assumes `Server/` is the project root.

---

## 4. Required environment variables (backend project)

Set in **Project → Settings → Environment Variables** (Production + Preview).

### Required

| Variable | Purpose | Example |
|---|---|---|
| `NODE_ENV` | `production` → Secure cookies, HSTS, relaxed CORS-origin alias | `production` |
| `MONGO_URI` | Atlas SRV connection string | `mongodb+srv://user:pass@cluster0.xxxxx.mongodb.net/mealmate` |
| `JWT_SECRET` | Access-token signing | 32+ random chars |
| `JWT_REFRESH_SECRET` | Refresh-token signing (≠ `JWT_SECRET`) | 32+ random chars |
| `SESSION_SECRET` | Express session (Google OAuth handshake) | 32+ random chars |
| `FRONTEND_URL` | CORS allowlist, CSP `connect-src`, OAuth redirect target. Comma-separated. | `https://mealmate.vercel.app` |
| `API_PUBLIC_URL` | This API's own origin — decides cookie `SameSite` | `https://mealmate-api.vercel.app` |

### Feature-specific

| Variable | Feature |
|---|---|
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth login |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Profile pictures, receipt/attachment storage |
| `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, optional `BREVO_SENDER_NAME` | Brevo transactional email for resets, verification and invitations. Use a verified sender address. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Alternative mail transport when the Brevo API key is unset |
| `ADMIN_EMAILS` | Platform-admin allowlist (`/api/admin/*`) |
| `ADMIN_PANEL_KEY` | Optional extra header key for `/api/admin/*` |
| `INVITE_PEPPER` | **Set it.** Salts invite-code hashes; the built-in default is public |
| `TOTP_ENCRYPTION_KEY` | Encrypts stored 2FA secrets |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_TEMPLATE_NAME` | WhatsApp channel / webhook (only enqueues without a worker) |
| `CAPTCHA_PROVIDER`, `TURNSTILE_SECRET` | Support-ticket captcha |
| `MONGO_REPLICA_SET` | Optional — see §5 |
| `COOKIE_SAMESITE` | Optional override: `none` \| `strict` \| `lax` |
| `COOKIE_DOMAIN` | Optional. Set only when API and Socket.IO are on different **subdomains** of one registrable domain (e.g. `.mealmate.app`) so `mm_at` reaches both. Unset otherwise (see §10.A) |
| `ADMIN_EMAILS` | Platform-admin allowlist; their sockets join the private `admin` realtime room |
| `LEGACY_REFRESH_SUNSET`, `LEGACY_SUNSET_DATE` | Legacy route/token sunset dates |

### Not needed on Vercel (handled in code)

`PORT` (platform-managed) · `WORKERS_MODE` / `SCHEDULER_ENABLED` (forced inside
`api/index.js`) · `ENABLE_SCHEDULER`, `OUTBOX_LEASE_MS` (worker host only).
`GOOGLE_*` **must** be present — `config/passportJs.js` throws at import if
missing, which would make every request 500.

### Frontend-only variables (frontend project — never in the backend)

| Variable | Purpose |
|---|---|
| `BACKEND_URL` | Backend origin used by the `/api/bff` proxy (server-side only) |
| `NEXT_PUBLIC_APP_URL` | Public frontend URL (invite links) |
| `SOCKET_ORIGIN` | CSP `connect-src` for the Socket.IO host (same origin as `NEXT_PUBLIC_SOCKET_URL`) |
| `NEXT_PUBLIC_SOCKET_URL` | **Switches realtime on.** Set to the API+Socket.IO host origin. Leave unset while no realtime host exists (client stays offline) |
| `ADMIN_PANEL_KEY` | Must equal the backend value (BFF adds `X-Admin-Key`) |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Browser captcha site key (non-secret) |

**Never commit `Server/.env`** (gitignored). `.env.example` contains placeholders only.

---

## 5. MongoDB Atlas configuration

### Replica set: required *for transactions*, discovered automatically

The app uses multi-document transactions (`withTransaction`) for statement
finalisation, outbox enqueueing, idempotency records and audit writes. Those
**require a replica set** — MongoDB Atlas is a replica set by default.

The driver learns the topology from `mongodb+srv://…`, so `MONGO_REPLICA_SET`
is **not** needed to connect. `config/db.js` therefore no longer refuses to
boot in production without it (a `process.exit(1)` inside a serverless
function would kill whole deployments on a typo). Instead it logs a warning.

- All Atlas clusters → nothing to do.
- Self-managed replica set with a non-discoverable URI → set
  `MONGO_REPLICA_SET` to the set name; it is passed straight to the driver.

### Connection handling (serverless)

- `mongoose.connection.readyState === 1` → reuse the warm connection
- concurrent cold-start requests share **one** in-flight connect promise
- a failed connect clears the promise so the next request retries
- `maxPoolSize: 10`, `serverSelectionTimeoutMS: 10000`
- transactions still work unchanged

### Steps

1. Atlas → **Network Access** → allow Vercel. Serverless egress IPs are large
   and shared, so for testing use `0.0.0.0/0` (tighten later with a VPC/private
   endpoint or Atlas IP access lists on a fixed egress proxy).
2. Atlas → **Database Access** → user with `readWrite` on the `mealmate` DB.
3. Atlas → **Connect → Drivers** → copy the SRV string into `MONGO_URI`.
4. Confirm the cluster type is `ReplicaSet` (Atlas M0+ is always `ReplicaSet`).

---

## 6. Frontend / backend domain configuration

### Request path
Browser → `https://<frontend>/api/bff/<path>` → Next.js route handler →
`https://<api>/api/<path>`. The proxy forwards cookies, `x-csrf-token`,
`authorization`, and adds `X-Client: web` (and `X-Admin-Key` for `/admin`).

**Deploy the backend first**, then set `BACKEND_URL` on the frontend project and
redeploy the frontend.

### CORS
`FRONTEND_URL` is a strict allowlist (no wildcard). Put the exact deployed
frontend origins in it, comma-separated:

```
FRONTEND_URL=https://mealmate.vercel.app,https://mealmate-git-develop-<team>.vercel.app
```

CORS only matters for direct browser→API calls; the BFF path is same-origin.

### Cookies
`SameSite` is now **origin-aware** (`utils/tokens.js → cookieSameSite()`):

| Deployment | `SameSite` | `Secure` |
|---|---|---|
| Local dev (`http://localhost`) | `Lax` | — |
| Production, frontend same site as API (`API_PUBLIC_URL` shares registrable domain) | `Strict` | ✔ |
| Production, cross-site (e.g. two `*.vercel.app` projects) | `None` | ✔ |

Because `*.vercel.app` is a public suffix, two Vercel projects are **cross-site**
→ `SameSite=None; Secure` automatically. These cookies are only ever sent over
HTTPS, which Vercel provides. Override with `COOKIE_SAMESITE` if you use a
custom domain setup where you want `Strict`.

| Cookie | Path | HttpOnly |
|---|---|---|
| `mm_at` (access, 1 h) | `/` | ✔ |
| `refreshToken` (7 d, rotated) | `/api` | ✔ |
| `mm_csrf` (double-submit) | `/` | ✖ (JS must read it) |

### CSRF
Every cookie-authenticated mutation needs `x-csrf-token` = `mm_csrf` cookie and
an allowed `Origin`/`Referer`. The BFF forwards both. Public endpoints
(register/login/forgot/reset) are exempt. Note: `POST /api/users/refresh` and
`/logout` are **not** exempt — the frontend client must include the CSRF header
for them (it does).

### `trust proxy`
`app.set('trust proxy', 1)` — one trusted hop (Vercel/Next proxy). Correct
`req.ip` for rate limits and audit rows.

### Google OAuth callback
`config/passportJs.js` uses the relative callback
`/api/users/auth/google/callback`. Register these as authorized redirect URIs
in Google Cloud Console:

```
https://<api>.vercel.app/api/users/auth/google/callback
```

The failure/redirect target after login is `FRONTEND_URL` + `/login/success`.

---

## 7. Local testing instructions

### Backend
```powershell
cd Server
npm install
npm run dev          # nodemon index.js  → http://localhost:5001
```
Local dev is unchanged: it starts Socket.IO, the outbox worker and the
scheduler. Verify:

```powershell
Invoke-WebRequest http://localhost:5001/api/health            # 200, db.ok = true, scheduler.running = true
Invoke-WebRequest "http://localhost:5001/socket.io/?EIO=4&transport=polling"   # 200
```

### Simulate the Vercel runtime locally
```powershell
cd Server
$env:WORKERS_MODE="api"; $env:SCHEDULER_ENABLED="false"; $env:NODE_ENV="test"
node --test tests/vercelEntry.test.js
```
This boots the real `api/index.js` handler against an in-memory **replica set**
and asserts: default handler export, no scheduler/outbox/Socket.IO, health,
404 contract, CORS, register→login→cookies→refresh→logout, CSRF rejection,
group creation + role middleware + validation, 401 on unauthenticated routes,
and in-memory uploads.

### Full test suite
```powershell
cd Server
npm test             # node --test --test-concurrency 1 tests/   (248 tests)
```

### Frontend
```powershell
cd Client
npm install
npm run dev          # next dev -p 5174
```
`Client/.env.local`: `BACKEND_URL=http://localhost:5001`.

### `vercel dev` (optional)
```powershell
cd Server
npx vercel dev       # emulates the function + rewrites locally
```

---

## 8. Deployment instructions

1. **Rotate secrets** if the current `.env` values were ever shared. Generate:
   `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
2. Push to Git (confirm `Server/.env` is **not** staged).
3. Vercel → **Add New Project** → import repo → **Root Directory `Server`** →
   framework *Other* → Node 20.
4. Add every variable from §4 to **Production** (and **Preview**).
5. **Deploy**. Note the URL, e.g. `https://mealmate-api.vercel.app`.
6. Create the **frontend** project (`Root Directory Client`) with
   `BACKEND_URL=https://mealmate-api.vercel.app`, `NEXT_PUBLIC_APP_URL=<frontend>`,
   and **no** `NEXT_PUBLIC_SOCKET_URL`. Deploy.
7. Set `FRONTEND_URL` on the **backend** to the final frontend origin and
   redeploy the backend (CORS + OAuth redirects depend on it).
8. Add the Google OAuth redirect URI (§6).

### Post-deploy verification checklist
```powershell
$api = "https://mealmate-api.vercel.app"
Invoke-RestMethod "$api/api/health"                       # status "ok", db.ok true, scheduler.running false
Invoke-RestMethod "$api/api/nope"                         # 404 {"msg":"Route not found"}
```
Then in the browser: register → login → create a mess group → reload (session
persists) → create a meal/expense → wait > 1 h and confirm a protected call
still works after automatic refresh.

---

## 9. Known limitations (testing deployment)

| Limitation | Impact | Mitigation |
|---|---|---|
| **No background workers** | Outbox rows (emails/WhatsApp) are written but never delivered; scheduler jobs never run | Deploy a worker host later (§10) |
| **No Socket.IO** | No live updates; UI updates on reload/navigation | Realtime host later (§10) |
| **Cold starts** | First request after idle: +1–3 s (Mongo handshake) | Acceptable for testing |
| **Connection per warm container** | Each container holds its own pool (≤10) | Keep pool small; Atlas tier must tolerate N containers |
| **In-process rate limiting** | `express-rate-limit` memory store resets per container | Effective protection needs Redis store later |
| **Auth LRU cache per container** | Suspension is re-checked within ≤30 s instead of instantly across containers | Acceptable |
| **No persistent filesystem** | Only `/tmp` exists (ClamAV temp file) | Uploads already go memory → Cloudinary |
| **ClamAV unavailable** | Receipts stored with `scanStatus: pending` | Central rescan job when worker exists |
| **Function duration/payload limits** | `maxDuration` 30 s; request/response body limits apply (Hobby ≈4.5 MB) | Small JSON cap (10 kb) already enforced; exports stream |
| **WhatsApp webhook** | Enqueues replies; nothing drains the outbox | Worker later |
| **Preview deploys** | New origin each time → not in CORS/cookies unless added to `FRONTEND_URL` | Add wildcard-free preview origins explicitly |

---

## 10. Features postponed — future work

### A. Real-time (Socket.IO)
Preserved code: `Server/index.js` (server) and
`Client/src/components/realtime/RealtimeProvider.jsx` (client).
Unavailable in this (Vercel-only API) layout: `meal-updated`,
`expense-updated`, `duty-updated`, `menu-updated`, `note-created`,
`note-updated`, `emergency-broadcast`, `shoppingList-updated`,
`kitchenInventory-updated`, `roster-published`, `inbox-new`, `support-updated`
(admin only).

**IMPORTANT — the API and Socket.IO must run in the SAME process.**
Every emitter reads a process-local `io` (`req.app.get('io')` in controllers,
`setSocketIo` in `services/inboxService.js`). With the HTTP API on Vercel and
Socket.IO on another host, all of those emits become silent no-ops. The
supported topology is therefore:

```
Frontend (Vercel)  ──HTTP/WS──►  API + Socket.IO (Render/Railway, `node index.js`)  ──►  MongoDB Atlas
```

To deploy it:
1. Run `node index.js` on a persistent host (Render/Railway/Fly.io) with `PORT`,
   `MONGO_URI`, `JWT_SECRET`, and `FRONTEND_URL` (covers both CORS and the
   Socket.IO CORS origin — `index.js` reuses `allowedOrigins`).
2. Point the frontend's API calls at that host (set `BACKEND_URL`) and set
   `NEXT_PUBLIC_SOCKET_URL` + `SOCKET_ORIGIN` to the same origin. The client is
   gated on `NEXT_PUBLIC_SOCKET_URL`, so it stays off until then.
3. Cookie delivery: the socket handshake reads `mm_at`, which is only sent to
   the host that set it. Because the API lives on the socket host, this works
   unchanged. If you later move the API to a different *subdomain* of the same
   registrable domain, set `COOKIE_DOMAIN` (e.g. `.mealmate.app`) so the cookie
   is presented to both. **Do not** split API and Socket.IO onto different
   registrable domains (`*.vercel.app` vs `*.onrender.com`): the browser will
   not send `mm_at` to the socket host and every connection is rejected.
4. Keep sticky sessions (and a single instance) until a shared adapter exists.
   Socket.IO's long-polling fallback issues several HTTP requests per
   connection; without stickiness a load balancer can route them to different
   processes and the handshake fails.
5. Do not scale to multiple socket instances yet: a controller request may land
   on a process that holds none of the target users' sockets, so emits would be
   partial. Multi-instance realtime needs Redis + `@socket.io/redis-adapter`
   on the socket host AND a Redis emitter in the API process (both run
   together here, but they must share the publisher).
6. Never run Socket.IO inside the Vercel function (pinned instance + 30 s
   `maxDuration` ⇒ no cross-user rooms).

See `Server/.env.example` (Realtime section) and `Client/.env.example`
(`NEXT_PUBLIC_SOCKET_URL`, `SOCKET_ORIGIN`) for the exact variables.

### B. Outbox delivery worker
Preserved: `services/outboxWorker.js` (`startOutboxWorker`, `leaseBatch`,
`deliver`, `reclaimExpiredLeases`), `models/NotificationOutbox.js`.
Rows currently accumulate in `pending`/`failed`.

Future: create a dedicated entry (`Server/worker.js`) that connects to Mongo and
calls `startOutboxWorker()` — `WORKERS_MODE=worker`. Leases and backoff already
make it safe to run several instances. Trigger it from a scheduled host or a
`CRON_SECRET`-protected Vercel Cron hitting an admin endpoint.

### C. Scheduler (17 jobs)
Preserved: `services/schedulerService.js` — `ALL_JOBS` covers recurring drafts,
default meals, deadline reminders, idempotency cleanup/lease reclaim, weekly
digest, support SLA/auto-close/retention, duty reminders, missed duties, note
expiry, roster horizon, anomaly sweep, receipt rescan, accounting-equation
check, debtor reminders.

Future options: same dedicated worker host with `schedulerEnabled()` true, or
map each `runJob(...)` to a Vercel Cron entry. `runJob` already uses MongoDB
distributed locks (`JobLock`/`JobRun`), so duplicate triggers are safe.

### D. API operations that stay "write-only" until (B) exists
| API call | What it does today | What is missing |
|---|---|---|
| `POST /api/statements/.../finalize` | Creates the statement **and** `pending` outbox rows (email + WhatsApp per member) in one transaction | Delivery |
| `POST /api/notifications/...` resend | Queues a new outbox row | Delivery |
| `POST /api/statements/.../remind-debtors` | Reminder service enqueues rows | Delivery |
| WhatsApp webhook | Verifies + processes statuses | Inbound replies are not auto-sent |

These endpoints **return success** because enqueueing is the API's job. Do not
tell testers that emails/WhatsApp messages were delivered.

---

## 11. Files changed for this deployment

| File | Change |
|---|---|
| `Server/app.js` | **New** — Express assembly extracted from `index.js` (identical middleware/routes) |
| `Server/index.js` | Now local-only: HTTP server + Socket.IO + workers + `listen()`; sets `WORKERS_MODE=worker` |
| `Server/api/index.js` | Rewritten — imports `../app.js`, idempotent lazy Mongo connect, `config.maxDuration` |
| `Server/config/db.js` | No `process.exit`; shared in-flight connect; pool limit; replica-set warning instead of hard gate |
| `Server/config/runtime.js` | **New** — `workersEnabled()` / `schedulerEnabled()` flags |
| `Server/services/outboxWorker.js` | `startOutboxWorker()` returns early when workers are disabled |
| `Server/services/schedulerService.js` | `startScheduler()` returns early when the scheduler is disabled |
| `Server/utils/tokens.js` | `cookieSameSite()` helper; all auth cookies use it |
| `Server/middleware/csrf.js`, `Server/controllers/userController.js` | Use `cookieSameSite()` |
| `Server/vercel.json` | Modern `rewrites` + function config; dead `env`/`cleanUrls` removed |
| `Server/package.json` | `start` script, `engines.node`, portable `test` script |
| `Server/.env.example` | Vercel section, worker switches, `API_PUBLIC_URL`, `INVITE_PEPPER` |
| `Server/tests/vercelEntry.test.js` | **New** — 10 acceptance tests against the real handler |
| `Client/src/components/realtime/RealtimeProvider.jsx` | Socket.IO connects only when `NEXT_PUBLIC_SOCKET_URL` is set |
| `Server/VERCEL_DEPLOYMENT.md` | This document (rewritten — previous copy was corrupted) |
| `DEPLOYMENT_TODO.md` | Rewritten with the actual audit + verified status |
