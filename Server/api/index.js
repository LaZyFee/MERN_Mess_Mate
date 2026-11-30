import connectDB from '../config/db.js';
import { app } from '../app.js';

// ---------------------------------------------------------------------------
// VERCEL SERVERLESS ENTRY POINT  (root directory = Server/, see vercel.json)
//
// All HTTP traffic is rewritten to this one function. It:
//   • reuses the SAME Express app as local dev (../app.js) — one route table,
//     one middleware stack, zero duplicated registrations
//   • never calls app.listen() (Vercel owns the socket)
//   • never starts Socket.IO (serverless cannot hold a WebSocket server)
//   • never starts the outbox worker or the scheduler (no long-running process)
//   • connects to MongoDB lazily, once per warm container, and reuses it
//
// This module is evaluated once per cold start. Module-level state below
// survives between invocations on the same warm container.
//
// NOTE ON PATHS: app.js matches absolute paths (`/api/users`, …), and
// vercel.json mounts this function at `/api` (NOT `/(.*)`), so Express always
// sees the full `/api/...` path. Mounting it under a different prefix would
// make CSRF exemptions, route matching and the 404 contract silently break.
// ---------------------------------------------------------------------------

// Disable automatic background execution even if the service level guard is
// ever bypassed. Vercel has no process supervisor, so intervals would be
// killed mid-flight and could double-deliver notifications.
process.env.WORKERS_MODE = process.env.WORKERS_MODE || 'api';
process.env.SCHEDULER_ENABLED = process.env.SCHEDULER_ENABLED || 'false';

// Required by the frontend for cookie login. A missing secret must not throw
// (that would take the whole deployment down) — the config probe reports it.
const REQUIRED_ENV = ['MONGO_URI', 'JWT_SECRET', 'JWT_REFRESH_SECRET', 'SESSION_SECRET', 'FRONTEND_URL'];
const missingEnv = () => REQUIRED_ENV.filter((k) => !process.env[k]);
if (missingEnv().length) {
    console.error(`[vercel] missing required env: ${missingEnv().join(', ')}`);
}

/** One in-flight connection attempt shared by concurrent cold-start requests. */
let connectionPromise = null;

async function connectOnce() {
    const mongoose = (await import('mongoose')).default;
    if (mongoose.connection.readyState === 1) return; // already usable
    if (!connectionPromise) {
        connectionPromise = connectDB().catch((err) => {
            // Clear the cached promise so the next request can retry instead of
            // being permanently poisoned by a transient Atlas/DNS failure.
            connectionPromise = null;
            throw err;
        });
    }
    await connectionPromise;
}

// Shared with api/jobs/run.js so the request-triggered background pass uses the
// same single in-flight connection instead of opening its own pool.
export { connectOnce };

// Vercel hands the handler plain Node (req, res) — no Express helpers. The
// previous `res.status(...).json(...)` here threw "res.status is not a function"
// exactly when the DB failed, i.e. when the error was most needed.
function sendJson(res, status, body) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
}

export default async function handler(req, res) {
    // Env preflight — answers even when Mongo is unreachable, so a broken
    // deployment can be diagnosed from the browser or curl.
    // Path differs by how the request reached us: `/api/__config` through the
    // `/api/:path*` rewrite, or `/__vercel/config` when called directly.
    const probePath = req.url?.split('?')[0] || '';
    if (probePath.endsWith('/__config') || probePath === '/__vercel/config') {
        const missing = missingEnv();
        sendJson(res, missing.length ? 503 : 200, {
            ok: missing.length === 0,
            missing,
            runtime: {
                nodeEnv: process.env.NODE_ENV,
                workersMode: process.env.WORKERS_MODE,
                schedulerEnabled: process.env.SCHEDULER_ENABLED !== 'false',
                cronSecretSet: Boolean(process.env.CRON_SECRET),
                plan: process.env.VERCEL_PLAN || null,
            },
            time: new Date().toISOString(),
        });
        return;
    }

    try {
        await connectOnce();
    } catch (err) {
        console.error('[vercel] DB connection failed:', err.message);
        if (!res.headersSent) {
            sendJson(res, 503, {
                msg: 'Database connection failed',
                hint: process.env.MONGO_URI
                    ? 'Check Atlas network access (allow 0.0.0.0/0 for Vercel) and the SRV DNS lookup'
                    : 'MONGO_URI is not set on this Vercel project',
            });
        }
        return;
    }

    // Express 5 applications are (req, res) request handlers themselves.
    return app(req, res);
}

// Vercel reads this export to configure the function (maxDuration).
// Hobby: up to 60s; Pro: up to 300s. 30s is a safe default for report/export routes.
export const config = {
    maxDuration: 30,
    api: { bodyParser: false }, // Express does its own body parsing
};
