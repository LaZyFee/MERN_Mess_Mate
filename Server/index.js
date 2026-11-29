import User from './models/User.js';
import Membership from './models/Membership.js';
import MessGroup from './models/MessGroup.js';
import connectDB from './config/db.js';
import { app, allowedOrigins } from './app.js';
import { startOutboxWorker } from './services/outboxWorker.js';
import { startScheduler } from './services/schedulerService.js';
import { setSocketIo, getAdminUserIds } from './services/inboxService.js';
import { createServer } from 'http';
import { Server as SocketServer } from 'socket.io';
import jwt from 'jsonwebtoken';

// ---------------------------------------------------------------------------
// LOCAL / LONG-RUNNING ENTRY POINT
//
//   node index.js   (or `npm run dev`)
//
// Starts a real HTTP server, attaches Socket.IO and starts the background
// workers. This is the only entry point that does any of those things.
//
// Vercel uses Server/api/index.js instead, which imports the same Express app
// from Server/app.js and skips every long-lived resource.
// ---------------------------------------------------------------------------

// This process owns the long-lived resources, so it is the worker host unless
// the operator explicitly opts out (WORKERS_MODE=api / ENABLE_SCHEDULER=false).
process.env.WORKERS_MODE = process.env.WORKERS_MODE || 'worker';

// ---------- Socket.IO (JWT-authenticated realtime updates) ----------
// The Socket.IO server MUST run in the same process as the HTTP API: every
// controller emits through `req.app.get('io')` (process-local), so splitting the
// API (e.g. onto Vercel Functions) from this host would silently drop all events.
// Supported topology: frontend on Vercel, API + Socket.IO together on this
// persistent host (Render/Railway), MongoDB on Atlas.
// See Server/docs/VERCEL_DEPLOYMENT.md §10.
const httpServer = createServer(app);
const io = new SocketServer(httpServer, {
    cors: {
        origin: allowedOrigins,
        credentials: true,
    },
});

// Handshake: read access token from mm_at cookie (withCredentials), not query string.
// Query-string tokens are rejected (security quick win — token never in URL).
//
// NOTE: this requires `mm_at` to be attached to the Socket.IO origin. That holds
// for the supported topology (HTTP API + Socket.IO on the SAME host/domain).
io.use(async (socket, next) => {
    try {
        const cookieHeader = socket.handshake.headers.cookie || '';
        const match = cookieHeader.match(/(?:^|;\s*)mm_at=([^;]*)/);
        const token = match ? decodeURIComponent(match[1]) : null;
        if (!token) return next(new Error('Authentication required'));
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (!await User.exists({ _id: decoded.user.id, suspended: { $ne: true } })) return next(new Error('Invalid account'));
        socket.userId = decoded.user.id;
        socket.expiresAt = decoded.exp * 1000;
        socket.join(`user:${socket.userId}`); // per-user inbox room (B0.1)
        // Platform admins additionally join a private `admin` room so admin-only
        // events (e.g. support-updated) never reach ordinary users.
        try {
            const adminIds = await getAdminUserIds();
            if (adminIds.includes(String(socket.userId))) socket.join('admin');
        } catch { /* allowlist lookup failure must not block the connection */ }
        next();
    } catch {
        next(new Error('Invalid token'));
    }
});

io.on('connection', (socket) => {
    // Clients join a room per mess group; controllers emit `io.to(group:<id>).emit(...)`
    const expiry = setTimeout(() => socket.disconnect(true), Math.max(0, socket.expiresAt - Date.now()));
    socket.on('disconnect', () => clearTimeout(expiry));
    socket.on('join-group', async (groupId) => {
        if (typeof groupId !== 'string' || !/^[a-f\d]{24}$/i.test(groupId)) return;
        try {
            const now = new Date();
            const active = await Membership.exists({
                groupId, user: socket.userId, startDate: { $lte: now },
                $or: [{ endDate: null }, { endDate: { $gt: now } }]
            });
            if (active || await MessGroup.exists({ _id: groupId, admin: socket.userId })) {
                await socket.join('group:' + groupId);
            }
        } catch {
            socket.disconnect(true);
        }
    });
    socket.on('leave-group', (groupId) => {
        if (typeof groupId !== 'string' || !/^[a-f\d]{24}$/i.test(groupId)) return;
        socket.leave(`group:${groupId}`);
    });
});

// Make io available to controllers for realtime events
app.set('io', io);
// Wire io into the inbox service so notify() emits `inbox-new` to user rooms
setSocketIo(io);

// Export for supertest integration tests / tooling that needs the raw pieces.
// (The Vercel entry point imports `app` from ./app.js, NOT from here.)
export { app, httpServer, io };

await connectDB();
const PORT = process.env.PORT || 5000;
httpServer.listen(PORT, () => console.log(`Server running on port ${PORT}`));

// Background delivery worker (notification outbox → email/WhatsApp)
startOutboxWorker();

// Background scheduler (recurring rule draft generation & deadline reminders)
startScheduler();
