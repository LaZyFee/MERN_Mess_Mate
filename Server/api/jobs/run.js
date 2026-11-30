/**
 * Request-triggered background run — what replaces the long-lived worker on
 * Vercel.
 *
 *   GET|POST /api/jobs/run?target=outbox       one outbox delivery pass
 *   GET|POST /api/jobs/run?target=scheduler    runAllJobs() (17 jobs, each JobLock-guarded)
 *   GET      /api/jobs/run?target=status       last run per job (read-only, same auth)
 *
 * `target` is mandatory. The Vercel Cron entries in vercel.json call this
 * function directly (/api/jobs/run → this file via an explicit rewrite).
 *
 * This is NOT a bypass of the "no background loops on serverless" rule: nothing
 * is started on boot, no interval is installed, and each call is a single
 * awaited pass with a time budget. Delivery/lease state lives in MongoDB, and
 * every scheduler job goes through runJob() (JobLock + JobRun), so repeated or
 * overlapping triggers are safe.
 *
 * Auth:
 *   • CRON_SECRET set → `Authorization: Bearer <CRON_SECRET>` (Vercel Cron sends
 *     exactly this header) or `x-cron-secret: <CRON_SECRET>`.
 *   • CRON_SECRET unset + NODE_ENV !== 'production' → open (local convenience).
 *   • CRON_SECRET unset in production → 503, so the route is never open.
 */

// Plain Node res on Vercel — Express helpers (`res.status`, `res.type`) do not exist.
const json = (res, status, body) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
};

/**
 * Read one query param without assuming `req.query`.
 * Vercel pre-parses `req.query`; a plain Node server (and `vercel dev` fallbacks)
 * does not, so parse `req.url` ourselves and prefer whichever exists.
 */
const queryParam = (req, key) => {
    const fromObject = req.query?.[key];
    if (fromObject !== undefined) return Array.isArray(fromObject) ? String(fromObject[0]) : String(fromObject);
    try {
        return new URL(req.url || '/', 'http://localhost').searchParams.get(key) || '';
    } catch {
        return '';
    }
};

const authorized = (req) => {
    const secret = process.env.CRON_SECRET;
    if (!secret) return process.env.NODE_ENV !== 'production';
    const auth = String(req.headers.authorization || '');
    const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    return bearer === secret || String(req.headers['x-cron-secret'] || '') === secret;
};

export default async function jobsRun(req, res) {
    if (!authorized(req)) {
        if (!process.env.CRON_SECRET) {
            return json(res, 503, { msg: 'CRON_SECRET is not configured; background runs are disabled' });
        }
        return json(res, 401, { msg: 'Unauthorized' });
    }

    const target = queryParam(req, 'target').toLowerCase();
    const ALLOWED = ['outbox', 'scheduler', 'status', 'all'];
    if (!ALLOWED.includes(target)) {
        // No default: a bare /api/jobs/run must never silently run every job.
        return json(res, 400, { msg: 'target is required: one of outbox, scheduler, status, all' });
    }

    const startedAt = Date.now();
    const result = { target, startedAt: new Date(startedAt).toISOString() };

    // The jobs read/write Mongo — reuse the entry point's shared connection.
    try {
        const { connectOnce } = await import('../index.js');
        await connectOnce();
    } catch (err) {
        return json(res, 503, { msg: 'Database connection failed', error: err.message });
    }

    if (target === 'outbox' || target === 'all') {
        try {
            const { runOutboxOnce } = await import('../services/outboxWorker.js');
            result.outbox = await runOutboxOnce(25, 40000);
        } catch (err) {
            result.outbox = { ok: false, error: err.message };
        }
    }

    if (target === 'scheduler' || target === 'all') {
        try {
            const { runAllJobs } = await import('../services/schedulerService.js');
            // Every job logs its result; JobRun is the audit trail.
            result.scheduler = await runAllJobs(new Date());
        } catch (err) {
            result.scheduler = { ok: false, error: err.message };
        }
    }

    if (target === 'status') {
        try {
            const { JobRun, JobLock } = await import('../../models/JobRun.js');
            const [runs, locks] = await Promise.all([
                JobRun.find({}).sort({ startedAt: -1 }).limit(40).lean(),
                JobLock.find({}).lean(),
            ]);
            const lastByName = new Map();
            for (const run of runs) if (!lastByName.has(run.name)) lastByName.set(run.name, run);
            result.jobs = [...lastByName.values()].map((r) => ({
                name: r.name,
                status: r.status,
                startedAt: r.startedAt,
                finishedAt: r.finishedAt,
                processed: r.processed,
                failed: r.failed,
                error: r.error || '',
            }));
            result.locks = locks.map((l) => ({ name: l.name, lockedUntil: l.lockedUntil, owner: l.owner }));
        } catch (err) {
            result.error = err.message;
        }
    }

    result.durationMs = Date.now() - startedAt;
    return json(res, 200, result);
}

// Vercel reads this for the function's own limits. 60 s is the Hobby ceiling;
// lower it on Pro/custom plans only if you know the jobs are slower.
export const config = {
    maxDuration: 60,
    api: { bodyParser: false },
};
