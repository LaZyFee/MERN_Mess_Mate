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
// ---------------------------------------------------------------------------

// Disable automatic background execution even if the service level guard is
// ever bypassed. Vercel has no process supervisor, so intervals would be
// killed mid-flight and could double-deliver notifications.
process.env.WORKERS_MODE = process.env.WORKERS_MODE || 'api';
process.env.SCHEDULER_ENABLED = process.env.SCHEDULER_ENABLED || 'false';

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

export default async function handler(req, res) {
    try {
        await connectOnce();
    } catch (err) {
        console.error('[vercel] DB connection failed:', err.message);
        if (!res.headersSent) {
            res.status(503).json({ msg: 'Database connection failed' });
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
