// ---------------------------------------------------------------------------
// Runtime capability flags for long-lived background work.
//
// Vercel serverless functions are frozen/killed between invocations: a
// setInterval loop would run unpredictably, could be cut off mid-delivery and
// could double-deliver notifications when several containers run at once.
//
//   WORKERS_MODE=api      → API host only; do NOT run outbox/scheduler loops
//   WORKERS_MODE=worker   → dedicated worker host; run them
//   (unset)               → local/dev default: run them (previous behaviour)
//
// The explicit `ENABLE_SCHEDULER=false` / `SCHEDULER_ENABLED=false` flags are
// still honoured for backwards compatibility.
// ---------------------------------------------------------------------------

export const isApiHost = () => process.env.WORKERS_MODE === 'api';

/** Should automatic background workers (outbox delivery) start in this process? */
export const workersEnabled = () => {
    if (process.env.WORKERS_MODE === 'api') return false;
    if (process.env.DISABLE_WORKERS === 'true') return false;
    return true;
};

/** Should the scheduler start in this process? */
export const schedulerEnabled = () => {
    if (process.env.WORKERS_MODE === 'api') return false;
    if (process.env.SCHEDULER_ENABLED === 'false') return false;
    if (process.env.ENABLE_SCHEDULER === 'false') return false;
    return true;
};
