// ---------------------------------------------------------------------------
// Shared Socket.IO emit helpers.
//
// The Socket.IO server lives ONLY on the persistent host (Server/index.js),
// which also serves the HTTP API. Every emitter therefore reads the io instance
// from the Express app (`app.set('io', io)`).
//
// If a process has no io attached (e.g. an API-only deploy), emits become
// no-ops — but we log ONCE per process so the failure is visible instead of
// silently dropping every realtime event.
// ---------------------------------------------------------------------------

let warnedMissingIo = false;

/** Return the io instance for this process, or null (warn once when missing). */
export const getIo = (req) => {
    const io = req?.app?.get?.('io');
    if (io) return io;
    if (!warnedMissingIo && process.env.NODE_ENV !== 'test') {
        warnedMissingIo = true;
        console.warn(
            '[realtime] No Socket.IO server attached to this process — realtime ' +
            'events will not be delivered. Keep the HTTP API and Socket.IO on the ' +
            'same persistent host (see Server/docs/VERCEL_DEPLOYMENT.md).'
        );
    }
    return null;
};

/** Emit a group-scoped event to `group:<groupId>`. No-op when unconfigured. */
export const emitToGroup = (req, groupId, event, payload) => {
    if (!groupId) return;
    const io = getIo(req);
    if (!io) return;
    try {
        io.to(`group:${groupId}`).emit(event, payload);
    } catch { /* socket failures must not break the request path */ }
};

/** Emit to an arbitrary room (e.g. `admin`). No-op when unconfigured. */
export const emitToRoom = (req, room, event, payload) => {
    if (!room) return;
    const io = getIo(req);
    if (!io) return;
    try {
        io.to(room).emit(event, payload);
    } catch { /* socket failures must not break the request path */ }
};
