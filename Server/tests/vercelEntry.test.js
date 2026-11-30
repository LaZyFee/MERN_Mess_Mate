import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

// ---------------------------------------------------------------------------
// Vercel serverless entry-point acceptance test.
//
// Boots Server/api/index.js exactly as Vercel would (import the module, call
// the default handler with (req, res) from a plain Node HTTP server — no
// app.listen(), no Socket.IO server) and drives real HTTP requests through the
// FULL production middleware stack: CORS, CSRF double-submit, cookies, JWT
// auth, role middleware, validation, MongoDB transactions.
//
// Uses a real MongoDB replica set on localhost, so transaction paths are
// exercised for real instead of being mocked.
// ---------------------------------------------------------------------------

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'a'.repeat(48);
process.env.JWT_REFRESH_SECRET = 'b'.repeat(48);
process.env.SESSION_SECRET = 'c'.repeat(48);
process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || 'test-google-client-id';
process.env.GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || 'test-google-client-secret';
process.env.CLOUDINARY_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || 'test-cloud';
process.env.CLOUDINARY_API_KEY = process.env.CLOUDINARY_API_KEY || '000000000000000';
process.env.CLOUDINARY_API_SECRET = process.env.CLOUDINARY_API_SECRET || 'test-secret';
// Two different registrable domains → cross-site deployment → SameSite=None; Secure
process.env.FRONTEND_URL = 'https://mealmate-client.vercel.app';

let mongod;
let handler;
let server;
let baseUrl;

const boot = () =>
    new Promise((resolve) => {
        server = http.createServer((req, res) => handler(req, res));
        server.listen(0, '127.0.0.1', () => {
            baseUrl = `http://127.0.0.1:${server.address().port}`;
            resolve();
        });
    });

const jar = () => {
    const store = new Map();
    return {
        store,
        header() {
            return [...store.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
        },
        absorb(res) {
            for (const c of res.headers.getSetCookie?.() || []) {
                const [pair] = c.split(';');
                const idx = pair.indexOf('=');
                const name = pair.slice(0, idx).trim();
                const value = pair.slice(idx + 1).trim();
                if (value === '') store.delete(name);
                else store.set(name, value);
            }
        },
    };
};

async function call(method, path, { body, headers = {}, cookies } = {}) {
    const init = { method, headers: { ...headers } };
    if (cookies) init.headers.cookie = cookies.header();
    if (body !== undefined) {
        init.headers['content-type'] = 'application/json';
        init.body = JSON.stringify(body);
    }
    const res = await fetch(baseUrl + path, init);
    if (cookies) cookies.absorb(res);
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = undefined; }
    return { status: res.status, headers: res.headers, json, text };
}

/** Mutating cookie-authenticated call: attaches CSRF double-submit + Origin. */
function mutate(method, path, { body, cookies, headers = {} } = {}) {
    return call(method, path, {
        body,
        cookies,
        headers: {
            'x-client': 'web',
            origin: process.env.FRONTEND_URL,
            'x-csrf-token': cookies?.store.get('mm_csrf') || '',
            ...headers,
        },
    });
}

describe('Vercel serverless entry point (api/index.js)', () => {
    before(async () => {
        mongod = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
        process.env.MONGO_URI = mongod.getUri('mealmate_vercel');

        ({ default: handler } = await import('../api/index.js'));
        await boot();
    });

    after(async () => {
        await new Promise((r) => server.close(r));
        await mongoose.disconnect();
        await mongod.stop();
    });

    test('module exports a default request handler and a maxDuration config', async () => {
        assert.equal(typeof handler, 'function');
        const mod = await import('../api/index.js');
        assert.equal(typeof mod.config?.maxDuration, 'number');
    });

    test('serverless runtime: no workers, no scheduler, no Socket.IO', async () => {
        assert.equal(process.env.WORKERS_MODE, 'api');
        assert.equal(process.env.SCHEDULER_ENABLED, 'false');

        const { getSchedulerHeartbeat, startScheduler } = await import('../services/schedulerService.js');
        assert.equal(getSchedulerHeartbeat().running, false, 'scheduler must not run in serverless');
        startScheduler(); // must be a no-op even if something calls it
        assert.equal(getSchedulerHeartbeat().running, false);

        const { startOutboxWorker, stopOutboxWorker } = await import('../services/outboxWorker.js');
        startOutboxWorker(); // must be a no-op
        stopOutboxWorker();

        // The socket.io installer is only called from index.js; app has no io here.
        const { app } = await import('../app.js');
        assert.equal(app.get('io'), undefined, 'no Socket.IO server attached');
    });

    test('health endpoint reports DB up', async () => {
        const { status, json } = await call('GET', '/api/health');
        assert.equal(status, 200);
        assert.equal(json.status, 'ok');
        assert.equal(json.db.ok, true);
        assert.equal(json.scheduler.running, false);
    });

    test('unknown route returns the JSON 404 contract', async () => {
        const { status, json } = await call('GET', '/api/definitely-not-a-route');
        assert.equal(status, 404);
        assert.deepEqual(json, { msg: 'Route not found' });
    });

    test('CORS allowlist rejects foreign origins and allows FRONTEND_URL', async () => {
        const bad = await call('GET', '/api/health', { headers: { origin: 'https://evil.example' } });
        assert.notEqual(bad.status, 200, 'foreign origin must not be served');

        const good = await call('GET', '/api/health', { headers: { origin: process.env.FRONTEND_URL } });
        assert.equal(good.status, 200);
        assert.equal(good.headers.get('access-control-allow-origin'), process.env.FRONTEND_URL);
        assert.equal(good.headers.get('access-control-allow-credentials'), 'true');
    });

    test('auth lifecycle: register → login → cookies → refresh → logout', async () => {
        const cookies = jar();
        const email = `owner+${Date.now()}@example.com`;
        const password = 'Password123';

        const reg = await call('POST', '/api/users/register', {
            body: { username: 'Owner One', email, password },
        });
        assert.equal(reg.status, 201, `register failed: ${reg.text}`);

        const login = await call('POST', '/api/users/login', {
            body: { email, password },
            headers: { 'x-client': 'web', origin: process.env.FRONTEND_URL },
            cookies,
        });
        assert.equal(login.status, 200, `login failed: ${login.text}`);

        // Secure, HttpOnly, cross-site cookies (SameSite=None ⇒ must be Secure)
        // The cookie helpers key off NODE_ENV, so assert the production policy
        // explicitly instead of depending on the suite's NODE_ENV.
        const setCookie = login.headers.getSetCookie().join('\n');
        for (const name of ['mm_at', 'refreshToken', 'mm_csrf']) {
            assert.match(setCookie, new RegExp(`${name}=`), `${name} cookie missing`);
        }
        const prevEnv = process.env.NODE_ENV;
        process.env.NODE_ENV = 'production';
        try {
            const tokens = await import('../utils/tokens.js');
            const { setCSRFCookie } = await import('../middleware/csrf.js');
            const fakeRes = (out) => ({ append: (k, v) => out.push(v) });
            const attrs = [];
            tokens.setAccessTokenCookie(fakeRes(attrs), 'tok');
            tokens.setRefreshTokenCookieWide(fakeRes(attrs), 'fam:tok');
            setCSRFCookie(fakeRes(attrs));
            assert.equal(attrs.length, 3);
            for (const line of attrs) {
                assert.match(line, /Secure/);
                assert.match(line, /SameSite=None/, `expected cross-site None: ${line}`);
                // Only the JS-readable CSRF cookie may lack HttpOnly (double-submit)
                if (line.startsWith('mm_csrf=')) assert.doesNotMatch(line, /HttpOnly/);
                else assert.match(line, /HttpOnly/);
            }

            // Same-site deployment (frontend under the API's registrable domain)
            process.env.API_PUBLIC_URL = 'https://api.mealmate.app';
            process.env.FRONTEND_URL = 'https://app.mealmate.app';
            assert.equal(tokens.cookieSameSite(true), 'Strict');
        } finally {
            process.env.NODE_ENV = prevEnv;
            process.env.FRONTEND_URL = 'https://mealmate-client.vercel.app';
            delete process.env.API_PUBLIC_URL;
        }

        // Protected route via cookie only
        const profile = await call('GET', '/api/users/profile', { cookies });
        assert.equal(profile.status, 200);
        assert.equal(profile.json.email, email);

        // Refresh rotates the session and returns new cookies
        const before = cookies.store.get('refreshToken');
        const refresh = await mutate('POST', '/api/users/refresh', {
            body: {},
            cookies,
        });
        assert.equal(refresh.status, 200, `refresh failed: ${refresh.text}`);
        assert.notEqual(cookies.store.get('refreshToken'), before, 'refresh token must rotate');

        // Still authenticated with the rotated cookie
        assert.equal((await call('GET', '/api/users/profile', { cookies })).status, 200);

        const logout = await mutate('POST', '/api/users/logout', {
            body: {},
            cookies,
        });
        assert.equal(logout.status, 200);
    });

    test('CSRF: cookie-authenticated mutation is rejected without the double-submit token', async () => {
        const cookies = jar();
        const email = `csrf+${Date.now()}@example.com`;
        const password = 'Password123';
        await call('POST', '/api/users/register', { body: { username: 'Csrf User', email, password } });
        const login = await call('POST', '/api/users/login', {
            body: { email, password }, headers: { 'x-client': 'web', origin: process.env.FRONTEND_URL }, cookies,
        });
        assert.equal(login.status, 200);

        const noToken = await call('POST', '/api/messgroups/create', {
            body: { name: 'CSRF Probe' },
            cookies,
            headers: { origin: process.env.FRONTEND_URL },
        });
        assert.equal(noToken.status, 403);
        assert.match(noToken.json.msg, /CSRF/);
    });

    test('group creation + role middleware + protected read (transaction-backed path)', async () => {
        const cookies = jar();
        const email = `group+${Date.now()}@example.com`;
        const password = 'Password123';
        await call('POST', '/api/users/register', { body: { username: 'Group Owner', email, password } });
        await call('POST', '/api/users/login', {
            body: { email, password }, headers: { 'x-client': 'web', origin: process.env.FRONTEND_URL }, cookies,
        });

        const created = await mutate('POST', '/api/messgroups/create', {
            body: { name: 'Serverless Mess' }, cookies,
        });
        assert.equal(created.status, 201, `create failed: ${created.text}`);
        const groupId = created.json._id;
        assert.ok(mongoose.isValidObjectId(groupId));

        // Owner is seeded with a Membership + PolicyVersion + default categories
        const group = await mutate('GET', `/api/messgroups/${groupId}`, { cookies });
        assert.equal(group.status, 200, `get group failed: ${group.text}`);

        const cats = await mutate('GET', `/api/messgroups/categories/${groupId}`, { cookies });
        assert.equal(cats.status, 200, `categories failed: ${cats.text}`);
        assert.ok(Array.isArray(cats.json) && cats.json.length > 0, 'default categories seeded');

        // Invalid ObjectId → validation middleware answers 400 (not a crash)
        const invalid = await mutate('GET', '/api/messgroups/not-an-object-id', { cookies });
        assert.equal(invalid.status, 400);

        // Role middleware: a second user with no membership must be denied
        const outsider = jar();
        const oEmail = `outsider+${Date.now()}@example.com`;
        await call('POST', '/api/users/register', { body: { username: 'Outsider', email: oEmail, password } });
        await call('POST', '/api/users/login', {
            body: { email: oEmail, password }, headers: { 'x-client': 'web', origin: process.env.FRONTEND_URL }, cookies: outsider,
        });
        const denied = await call('GET', `/api/messgroups/${groupId}`, { cookies: outsider });
        assert.ok([403, 404].includes(denied.status), `expected 403/404, got ${denied.status}`);
    });

    test('unauthenticated protected route returns 401 JSON', async () => {
        const { status, json } = await call('GET', '/api/expenses/groups/000000000000000000000000/list');
        assert.equal(status, 401);
        assert.match(json.msg, /token/i);
    });

    test('uploads use in-memory multer (no filesystem path needed)', async () => {
        const upload = (await import('../middleware/upload.js')).default;
        assert.equal(upload.storage.constructor.name, 'MemoryStorage');
        const receipt = await import('../middleware/receiptUpload.js');
        assert.equal(receipt.receiptMulter.storage.constructor.name, 'MemoryStorage');
    });

    test('/__vercel/config answers without hitting Mongo', async () => {
        // The probe must work even when Atlas is unreachable — it is the first
        // thing to check on a broken deployment.
        const { status, json } = await call('GET', '/__vercel/config');
        assert.equal(status, 200, `config probe failed: ${JSON.stringify(json)}`);
        assert.equal(json.ok, true);
        assert.deepEqual(json.missing, []);
        assert.equal(json.runtime.workersMode, 'api');
    });

    test('request-triggered jobs: no target → 400, status → job list, bare run is never implicit', async () => {
        const jobs = (await import('../api/jobs/run.js')).default;
        const { JobRun } = await import('../models/JobRun.js');
        await JobRun.create({ name: 'probeJob', startedAt: new Date(), status: 'ok', processed: 3 });

        const invoke = async (url, headers = {}) => {
            const nodeServer = http.createServer((req, res) => jobs(req, res));
            await new Promise((r) => nodeServer.listen(0, '127.0.0.1', r));
            try {
                const out = await new Promise((resolve, reject) => {
                    http.get({ host: '127.0.0.1', port: nodeServer.address().port, path: url, headers }, (res) => {
                        let data = '';
                        res.on('data', (c) => (data += c));
                        res.on('end', () => resolve({ status: res.statusCode, text: data }));
                    }).on('error', reject);
                });
                return { status: out.status, json: JSON.parse(out.text) };
            } finally {
                await new Promise((r) => nodeServer.close(r));
            }
        };

        const noTarget = await invoke('/api/jobs/run');
        assert.equal(noTarget.status, 400);

        const status = await invoke('/api/jobs/run?target=status');
        assert.equal(status.status, 200, status.text);
        assert.ok(Array.isArray(status.json.jobs), `status body: ${status.text}`);
        assert.ok(status.json.jobs.some((j) => j.name === 'probeJob'), `status lists the last run per job: ${status.text}`);

        // With CRON_SECRET set, the same call must be rejected without the header.
        const prev = process.env.CRON_SECRET;
        process.env.CRON_SECRET = 'cron-test-secret';
        try {
            assert.equal((await invoke('/api/jobs/run?target=status')).status, 401);
            const allowed = await invoke('/api/jobs/run?target=status', { authorization: 'Bearer cron-test-secret' });
            assert.equal(allowed.status, 200, allowed.text);
        } finally {
            if (prev === undefined) delete process.env.CRON_SECRET;
            else process.env.CRON_SECRET = prev;
        }
    });
});
