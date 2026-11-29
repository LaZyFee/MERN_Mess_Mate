// Side-effect import: MUST stay first. It loads .env (or .env.test in test mode)
// before any of the modules below read process.env at import time.
import './config/env.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import passport from 'passport';
import MongoSessionStore from './config/mongoSessionStore.js';
import './config/passportJs.js';
import rateLimit from 'express-rate-limit';
import hpp from 'hpp';
import csrfProtection from './middleware/csrf.js';
import userRouter from './routes/userRoutes.js';
import adminRouter from './routes/adminRoutes.js';
import messGroupRouter from './routes/messGroupRoutes.js';
import mealRouter from './routes/mealRoutes.js';
import expenseRouter from './routes/expenseRoutes.js';
import summaryRouter from './routes/summaryRoutes.js';
import statsRouter from './routes/statsRoutes.js';
import membershipRoutes from './routes/membershipRoutes.js';
import policyRoutes from './routes/policyRoutes.js';
import periodRoutes from './routes/periodRoutes.js';
import moneyRoutes from './routes/moneyRoutes.js';
import statementRoutes from './routes/statementRoutes.js';
import recurringRoutes from './routes/recurringRoutes.js';
import reconciliationRoutes from './routes/reconciliationRoutes.js';
import disputeRoutes from './routes/disputeRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import sessionRoutes from './routes/sessionRoutes.js';
import attachmentRoutes from './routes/attachmentRoutes.js';
import depositAssetRoutes from './routes/depositAssetRoutes.js';
import inboxRoutes from './routes/inboxRoutes.js';
import supportRoutes from './routes/supportRoutes.js';
import supportAdminRoutes from './routes/supportAdminRoutes.js';
import routinesRoutes from './routes/routinesRoutes.js';
import totpRoutes from './routes/totpRoutes.js';
import inviteRoutes from './routes/inviteRoutes.js';
import shoppingListRoutes from './routes/shoppingListRoutes.js';
import kitchenInventoryRoutes from './routes/kitchenInventoryRoutes.js';
import pollRoutes from './routes/pollRoutes.js';
import healthRoutes from './routes/healthRoutes.js';
import budgetRoutes from './routes/budgetRoutes.js';
import { runWithRequestContext } from './utils/requestContext.js';
import crypto from 'node:crypto';
import session from 'express-session';

// ---------------------------------------------------------------------------
// Express application assembly ONLY.
//
// This module builds and exports the configured app. It deliberately does NOT:
//   • open a MongoDB connection
//   • create an HTTP server / call app.listen()
//   • initialise Socket.IO
//   • start background workers (outbox / scheduler)
//
// Those are environment-specific, so they live in the entry points:
//   Server/index.js     — long-running local/dev server (+ Socket.IO + workers)
//   Server/api/index.js — Vercel serverless function (stateless, no listeners)
//
// Keeping the assembly here means both entry points share ONE app instance
// with identical middleware, routes, auth, CSRF and error handling.
// ---------------------------------------------------------------------------

const app = express();
// One trusted proxy hop: Vercel → x-forwarded-for, and the Next.js BFF proxy
// → x-forwarded-*. Required for correct req.ip (rate limits, audit trail) and
// for the OAuth cookie round-trip. (express-rate-limit behind Render/Heroku/Vercel)
app.set('trust proxy', 1);

// ---------- Security headers ---------- (B3.4)
const isProd = process.env.NODE_ENV === 'production';
app.use(
    helmet({
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                imgSrc: ["'self'", 'data:', 'https://res.cloudinary.com'],
                connectSrc: ["'self'", process.env.FRONTEND_URL || 'http://localhost:5174'],
                frameAncestors: ["'none'"],
                styleSrc: ["'self'", "'unsafe-inline'"],
                scriptSrc: ["'self'"],
            },
        },
        referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
        permissionsPolicy: {
            camera: [],
            microphone: [],
            geolocation: [],
        },
        ...(isProd
            ? {
                strictTransportSecurity: {
                    maxAge: 31536000,
                    includeSubDomains: true,
                    preload: true,
                },
            }
            : {}),
    })
);

// no-store on authenticated JSON responses (B3 quick win)
app.use((req, res, next) => {
    const originalJson = res.json;
    res.json = function (body) {
        if (req.user || req.headers.cookie) {
            res.setHeader('Cache-Control', 'no-store');
        }
        return originalJson.call(this, body);
    };
    next();
});

// ---------- Rate limiting ----------
// Stricter limit on auth endpoints (brute-force protection)
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 50, // generous for OAuth+register+login bursts; still strong brute-force protection
    standardHeaders: true,
    legacyHeaders: false,
    message: { msg: 'Too many attempts, try again in 15 minutes' },
});

const generalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
});

// ---------- CORS (strict allowlist — no wildcard) ----------
// On Vercel the browser normally talks to the Next.js BFF (same origin), so
// CORS matters only for direct browser→API calls. Keep the strict allowlist;
// FRONTEND_URL must contain every deployed frontend origin.
const allowedOrigins = (process.env.FRONTEND_URL || 'http://localhost:5174').split(',').map(o => o.trim());
app.use(cors({
    origin: (origin, cb) => {
        if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
        cb(new Error('Not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
    // Without this the browser blocks the CSRF double-submit header on
    // cross-origin (localhost:3000 → :5000) XHRs, so every cookie-authenticated
    // mutation fails the CSRF check in local development.
    allowedHeaders: ['Content-Type', 'Authorization', 'x-auth-token', 'x-csrf-token', 'x-client', 'Idempotency-Key', 'X-Admin-Key'],
    exposedHeaders: ['Deprecation', 'Sunset', 'Link', 'X-Request-Id'],
}));

// Request correlation (S3.5): every request gets an id, echoed in X-Request-Id and
// attached to audit rows written from that request (audit() reads req.requestId).
app.use((req, res, next) => {
    const incoming = req.headers['x-request-id'];
    const id = typeof incoming === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(incoming)
        ? incoming
        : crypto.randomUUID();
    req.requestId = id;
    res.setHeader('X-Request-Id', id);
    runWithRequestContext({ requestId: id, ip: req.ip || '' }, next);
});

// ---------- Body parsing + sanitization ----------
app.use('/api/notifications/whatsapp/webhook', express.json({
    limit: '10kb',
    verify: (req, res, buffer) => { req.rawBody = buffer; },
}));
app.use(express.json({ limit: '10kb' })); // reject oversized payloads
app.use(express.urlencoded({ extended: true, limit: '10kb' }));
// NoSQL injection sanitization is done in Server/validation/validate.js
// (express-mongo-sanitize middleware reassigns req.query, which Express 5 forbids)
app.use(hpp()); // HTTP parameter pollution defense
app.use(csrfProtection); // CSRF protection for cookie-authenticated mutations

// ---------- Session (only used for the Google OAuth handshake) ----------
app.use(
    session({
        secret: process.env.SESSION_SECRET,
        resave: false,
        saveUninitialized: false,
        store: new MongoSessionStore(), // off MemoryStore → MongoDB (multi-instance safe)
        cookie: {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            maxAge: 10 * 60 * 1000, // 10 min is enough for OAuth flow
        },
    })
);
app.use(passport.initialize());
app.use(passport.session());

// ---------- Routes ----------
app.get('/', (req, res) => res.send('Meal Mate Server is running'));
// Unauthenticated liveness/readiness probe — no tenant data (S3.1)
app.use('/api/health', healthRoutes);
app.use('/api/users', authLimiter, totpRoutes, userRouter);
// Platform admin control plane — hidden (guard replies 404 to non-admins), unlinked
app.use('/api/admin', adminRouter);
app.use('/api/messgroups', generalLimiter, messGroupRouter);
app.use('/api/meals', generalLimiter, mealRouter);
app.use('/api/expenses', generalLimiter, expenseRouter);
app.use('/api/summary', generalLimiter, summaryRouter);
app.use('/api/stats', generalLimiter, statsRouter);
app.use('/api/memberships', generalLimiter, membershipRoutes);
app.use('/api/policies', generalLimiter, policyRoutes);
app.use('/api/periods', generalLimiter, periodRoutes);
app.use('/api/money', generalLimiter, moneyRoutes);
app.use('/api/statements', generalLimiter, statementRoutes);
app.use('/api/recurring', generalLimiter, recurringRoutes);
app.use('/api/reconciliation', generalLimiter, reconciliationRoutes);
app.use('/api/disputes', generalLimiter, disputeRoutes);
app.use('/api/notifications', generalLimiter, notificationRoutes);
app.use('/api/sessions', generalLimiter, sessionRoutes);
app.use('/api/attachments', generalLimiter, attachmentRoutes);
app.use('/api/assets', generalLimiter, depositAssetRoutes);
app.use('/api/inbox', generalLimiter, inboxRoutes);
app.use('/api/support', generalLimiter, supportRoutes);
app.use('/api/admin/support', supportAdminRoutes);
app.use('/api/routines', generalLimiter, routinesRoutes);
app.use('/api/shopping-list', generalLimiter, shoppingListRoutes);
app.use('/api/kitchen-inventory', generalLimiter, kitchenInventoryRoutes);
app.use('/api/polls', generalLimiter, pollRoutes);
app.use('/api/invite', generalLimiter, inviteRoutes);
app.use('/api/budgets', generalLimiter, budgetRoutes);

// ---------- 404 ----------
app.use((req, res) => res.status(404).json({ msg: 'Route not found' }));

// ---------- Global Error Handler ----------
app.use((err, req, res, next) => {
    console.error(err.stack);
    // Never leak internal error messages to the client (data leakage)
    res.status(err.status || 500).json({ msg: 'Server error' });
});

export { app, allowedOrigins };
export default app;
