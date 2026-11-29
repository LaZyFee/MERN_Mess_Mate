# MealMate — Vercel Testing Deployment TODO

**Scope:** Prepare the existing Express backend (`Server/`) to run as a Vercel
Serverless Function. No architecture rewrite, no new hosting provider, no
Socket.IO/worker redesign.

**Target:** `Client` on Vercel (Next.js) · `Server` on Vercel (Express serverless) · existing MongoDB Atlas.
**Postponed:** Socket.IO, automatic background workers (outbox + scheduler).

---

## 1. AUDIT SUMMARY (actual code, verified)

### Backend layout (real paths — there is no `Server/src/`)
| Concern | File |
|---|---|
| App assembly + route registration | `Server/index.js` (app built at module top level) |
| Local HTTP bootstrap | `Server/index.js` (bottom, guarded by `isMain`) |
| Vercel entry point (pre-existing) | `Server/api/index.js` |
| DB connection | `Server/config/db.js` |
| Session store (OAuth) | `Server/config/mongoSessionStore.js` |
| Passport / Google OAuth | `Server/config/passportJs.js` |
| Outbox worker | `Server/services/outboxWorker.js` (`startOutboxWorker`) |
| Scheduler (17 jobs) | `Server/services/schedulerService.js` (`startScheduler`) |
| Socket.IO | `Server/index.js` lines ~218–276 |
| Uploads | `Server/middleware/upload.js`, `Server/middleware/receiptUpload.js`, `route` `Server/routes/expenseRoutes.js` |

### Findings that changed the plan
1. **`isMain` heuristic was unsafe.** `process.argv[1].endsWith('index.js')`
   matches `Server/api/index.js` too. On Vercel the function would have
   (a) created a persistent Socket.IO server, (b) called `app.listen()`,
   (c) started the outbox worker and the scheduler. Vercel's Node launcher
   may or may not set `argv[1]`, so the guard was undefined behaviour.
   → **Replaced with an explicit entry-point split** (`app.js` = assembly,
   `index.js` = local server, `api/index.js` = serverless).
2. **`config/db.js` called `process.exit(1)`** on missing `MONGO_REPLICA_SET`
   in production. Inside a serverless function that kills/poisons the frozen
   Lambda container and is fatal for the whole deployment on a misconfig.
   `MONGO_REPLICA_SET` is *not* needed for the connection (the driver
   discovers topology); it is only needed so `withTransaction()` works.
   → **Validation moved to a non-fatal, transaction-aware check**; the env
   var is still accepted and still documented as required in production.
3. **Nothing guarded workers at the service level.** They were only guarded
   by the `isMain` check, so any other entry point that forgot the guard
   would start `setInterval` loops inside a serverless function.
   → **Added `WORKERS_MODE` / `SCHEDULER_ENABLED` kill switches** that also
   work when `NODE_ENV=production`.
4. **Existing `vercel.json` mixed `builds`+`routes`** (legacy SDK) with
   `cleanUrls` (which 308-redirects `/api/...` paths that have no dot to the
   extensionless URL). Using the modern `rewrites` form instead.
   The old `env: { NODE_ENV: "production" }` is removed — Vercel already sets
   it, and hardcoding it was not needed.
5. **Cookies in production were `SameSite=Strict`.** With the documented
   setup (browser → `Client` origin `/api/bff` → `Server` origin), every
   navigation-initiated request is cross-site and `Strict` drops the cookie.
   → **SameSite is now origin-aware** (`None; Secure` for cross-site, single
   origin keeps `Strict`), via one helper in `utils/tokens.js`.
6. **`Server/VERCEL_DEPLOYMENT.md` was corrupted** (sections spliced into each
   other, missing headings). → Rewritten from scratch.
7. **`DEPLOYMENT_TODO.md` had two conflicting task tables** (the second one was
   the abandoned Render/Railway plan). → Replaced by this file.
8. `mongodb-memory-server` (integration-test tool) is a devDependency — fine
   on Vercel (dev deps are installed during build), left untouched.

### API operations that depend on background workers (will NOT complete during testing)
| Operation | What it enqueues | Runs automatically? |
|---|---|---|
| Finalize/close a statement (`/api/statements/.../finalize`) | `enqueueNotification` → `NotificationOutbox` document (email + WhatsApp per member) | ❌ no delivery |
| `POST /api/notifications/...` resend/webhook paths | outbox rows | ❌ no delivery |
| Period deadline reminders, weekly digest, duty reminders, debtor reminders, accounting-equation check, anomaly sweep, idempotency cleanup/lease reclaim, default-meal fill, recurring drafts, support SLA/auto-close/retention, roster horizon, receipt rescan | scheduler jobs | ❌ never run |

All of these **write** their outbox/job documents correctly — they just sit in
`pending` until a worker host exists. Data written by the API itself (expenses,
meals, money, statements, inbox notifications) is fully functional.

### Real-time features unavailable during testing (Socket.IO not served on Vercel)
`meal-updated`, `expense-updated`, `duty-updated`, `menu-updated`,
`note-created`, `note-updated`, `shoppingList-updated`,
`kitchenInventory-updated`, `roster-published`, `inbox-new`.
Everything still refreshes on navigation/reload — only live pushes are lost.

---

## 2. TASK BOARD

> Status legend: ✅ done & verified · 🔄 in progress · ⬜ pending

| # | Priority | Task | Status |
|---|---|---|---|
| V1 | P0 | Audit backend, client integration, env usage | ✅ |
| V2 | P0 | Create `DEPLOYMENT_TODO.md` (this file) | ✅ |
| V3 | P0 | Split `index.js` → `app.js` (assembly) + `index.js` (local bootstrap with Socket.IO/workers) | ✅ |
| V4 | P0 | Rewrite `api/index.js`: idempotent init, lazy Mongo connect with warm reuse, `export default app` + `module.exports.config.maxDuration` | ✅ |
| V5 | P0 | `config/db.js`: single in-flight connection promise, no `process.exit`, non-fatal transaction-capability warning | ✅ |
| V6 | P0 | Worker kill switches in `outboxWorker.js` + `schedulerService.js`; disabled on serverless | ✅ |
| V7 | P0 | `vercel.json`: modern `rewrites`, no conflicting `cleanUrls`/legacy `routes` | ✅ |
| V8 | P0 | `package.json`: `start` script + `engines.node`, keep `dev`/`test` intact | ✅ |
| V9 | P1 | Cookie `SameSite` helper in `utils/tokens.js` (cross-site safe, single-origin `Strict` preserved) | ✅ |
| V10 | P1 | `.env.example`: Vercel section, `WORKERS_MODE`, `SCHEDULER_ENABLED`, `MONGO_REPLICA_SET` guidance, no secrets | ✅ |
| V11 | P1 | CORS / `trust proxy` review for the Vercel frontend + proxy chain | ✅ |
| V12 | P2 | Frontend: Socket.IO provider must not reconnect-storm against a serverless backend | ✅ |
| V13 | P2 | Write `tests/vercelEntry.test.js` — boots the real handler, asserts workers/`listen`/socket are off | ✅ 10/10 pass |
| V14 | P2 | End-to-end serverless smoke: register → login → protected route → CSRF mutation → refresh → 404 → CORS | ✅ (inside V13) |
| V15 | P2 | Run the full unit test suite (baseline 238/238) | ✅ 248/248 pass |
| V16 | P2 | Rewrite `Server/VERCEL_DEPLOYMENT.md` | ✅ |

Execution order: V3 → V4 → V5 → V6 → V7 → V8 → V9 → V10 → V11 → V12 → V13 → V14 → V15 → V16.

---

## 3. EXPLICITLY OUT OF SCOPE (do not do now)

- Running a persistent Socket.IO server on Vercel / replacing it with Pusher/Ably.
- Moving workers to another provider or rewriting them as Vercel Cron jobs.
- Migrating the backend off Express or splitting it into per-route functions.
- Changing API paths, response shapes, auth flow, CSRF rules, or business logic.
- Committing `.env`, adding credentials, or rotating real secrets.

---

## 4. NOTES / CONSTRAINTS

- `Server/.env` is gitignored; `.env.example` holds placeholders only.
- Local dev (`npm run dev` → `node index.js`) keeps Socket.IO, the outbox worker
  and the scheduler exactly as before.
- File uploads already use `multer.memoryStorage()` → Cloudinary streams, so
  they are serverless-compatible. The only filesystem touch is a ClamAV temp
  file in `os.tmpdir()` (writable on Vercel `/tmp`, and failure is already
  non-fatal → `scanner-unavailable`).
- Rate limiters and the auth LRU cache are per-invocation on serverless
  (weaker but acceptable for a testing deployment).

---

## 5. VERIFICATION RESULTS (actually run, not assumed)

| Check | Command | Result |
|---|---|---|
| Serverless entry imports & exports a handler | `node _check` → `typeof handler === 'function'` | ✅ |
| `config` export (`maxDuration`) present | same | ✅ |
| DB unreachable → `503`, not a crash | same | ✅ |
| Serverless `WORKERS_MODE=api` forced | serverless test #2 | ✅ |
| Scheduler not running after `startScheduler()` call | serverless test #2 | ✅ |
| `app.get('io') === undefined` (no Socket.IO) | serverless test #2 | ✅ |
| `GET /api/health` → 200 `db.ok:true` | serverless test #3 | ✅ |
| 404 contract `{msg:"Route not found"}` | serverless test #4 | ✅ |
| CORS: foreign origin blocked, `FRONTEND_URL` allowed + credentials | serverless test #5 | ✅ |
| register → login → cookies → profile → refresh (rotates) → logout | serverless test #6 | ✅ |
| Cookie policy: `SameSite=None; Secure` cross-site, `Strict` same-site, `mm_csrf` not HttpOnly | serverless test #6 | ✅ |
| CSRF double-submit: mutation without token → 403 | serverless test #7 | ✅ |
| Group create (201) → read (200) → default categories seeded → invalid id 400 → outsider 403/404 | serverless test #8 | ✅ |
| Protected route without token → 401 | serverless test #9 | ✅ |
| Uploads use `multer.memoryStorage` | serverless test #10 | ✅ |
| Local dev unchanged: `node index.js` boots, health 200, Socket.IO handshake 200, scheduler running | manual run | ✅ |
| Full suite (238 existing + 10 new) | serial run | ✅ 248/248 |
| Syntax + JSON validity of changed files | `node --check`, `ConvertFrom-Json` | ✅ |

### Not verified (cannot be, from this machine)
- **A real Vercel deployment** (needs the user's Vercel account + the Atlas
  URI/secrets). Everything above runs the same code path with a local replica set.
- **Real Atlas connectivity** from Vercel egress (IP allowlist / DNS).
- **Google OAuth round-trip** against the deployed callback URL.
- **Cloudinary uploads** with real credentials.
- Request/response size limits as enforced by Vercel's edge.

### Still open / follow-ups
1. Set `INVITE_PEPPER` in production — the built-in default is public.
2. Rotate `JWT_*` / `SESSION_SECRET` if they were ever shared outside `.env`.
3. `FRONTEND_URL` must list the exact deployed origins (incl. previews you test).
4. Add the Google redirect URI `https://<api>/api/users/auth/google/callback`.
5. Workers (outbox delivery + 17 scheduler jobs) and Socket.IO remain offline
   on Vercel by design — see `Server/VERCEL_DEPLOYMENT.md` §9–§10.
