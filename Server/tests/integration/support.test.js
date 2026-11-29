import './environment.js';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import crypto from 'crypto';

process.env.ADMIN_EMAILS = 'root@example.com';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'testsecret';
process.env.SUPPORT_STRICT_TURNS = 'true';

let mongod;
let app;
let userA; // ticket owner
let userB; // unrelated user
let admin; // platform admin
const tokens = {};

before(async () => {
    mongod = await MongoMemoryServer.create({ instance: { dbName: 'mealmate-b1' } });
    // Connect mongoose FIRST, then import the app assembly (app.js — NOT the
    // local entry point index.js, which binds a port and starts workers).
    if (mongoose.connection.readyState !== 1) {
        await mongoose.connect(mongod.getUri('mealmate-b1'));
    }
    ({ app } = await import('../../app.js'));
    const { default: User } = await import('../../models/User.js');
    const jwt = (await import('jsonwebtoken')).default;

    userA = await User.create({ username: 'alice', email: 'alice@example.com', password: 'Passw0rd1' });
    userB = await User.create({ username: 'bob', email: 'bob@example.com', password: 'Passw0rd1' });
    admin = await User.create({ username: 'root', email: 'root@example.com', password: 'Passw0rd1' });
    const mk = (u) => jwt.sign({ user: { id: String(u._id) } }, process.env.JWT_SECRET, { expiresIn: '1h' });
    tokens.A = mk(userA);
    tokens.B = mk(userB);
    tokens.admin = jwt.sign({ user: { id: String(admin._id), amr: ['pwd', 'otp'] } }, process.env.JWT_SECRET, { expiresIn: '1h' });
});
after(async () => {
    await mongoose.disconnect();
    await mongod.stop();
});

const authed = (t) => request.agent(app).set('x-auth-token', t);
const H = { 'Content-Type': 'application/json' };

describe('support desk (integration)', () => {
    let ticketId;

    test('user A creates a ticket', async () => {
        const res = await authed(tokens.A).post('/api/support/tickets').send({
            category: 'bug', subject: 'App crashes on export', body: 'When I export the statement the app crashes.',
        });
        assert.strictEqual(res.status, 201, JSON.stringify(res.body));
        ticketId = res.body.ticket.id;
        assert.match(res.body.ticket.ticketNo, /^MM-T-\d{6}$/);
    });

    test('user B gets 404 on A ticket; non-admin gets 404 on admin routes', async () => {
        assert.strictEqual((await authed(tokens.B).get(`/api/support/tickets/${ticketId}`)).status, 404);
        assert.strictEqual((await authed(tokens.B).get('/api/admin/support/stats')).status, 404);
        assert.strictEqual((await authed(tokens.A).get('/api/admin/support/tickets')).status, 404);
    });

    test('user cannot comment while open (TICKET_AWAITING_ADMIN)', async () => {
        const res = await authed(tokens.A).post(`/api/support/tickets/${ticketId}/messages`).send({ body: 'hello?' });
        assert.strictEqual(res.status, 403);
        assert.strictEqual(res.body.code, 'TICKET_AWAITING_ADMIN');
    });

    test('admin reply -> answered; thread shows internal notes only to admin', async () => {
        const reply = await authed(tokens.admin).post(`/api/admin/support/tickets/${ticketId}/reply`).send({ body: 'Looking into it.' });
        assert.strictEqual(reply.status, 201);
        assert.strictEqual(reply.body.status, 'answered');

        // admin adds an internal note
        await authed(tokens.admin).post(`/api/admin/support/tickets/${ticketId}/internal-note`).send({ body: 'internal suspicion: cache' });

        const userView = await authed(tokens.A).get(`/api/support/tickets/${ticketId}`);
        assert.ok(!JSON.stringify(userView.body.messages).includes('internal suspicion'));
        const adminView = await authed(tokens.admin).get(`/api/admin/support/tickets/${ticketId}`);
        assert.ok(JSON.stringify(adminView.body.messages).includes('internal suspicion'));
    });

    test('user reply now allowed -> awaiting_admin; second denied in strict mode', async () => {
        const r1 = await authed(tokens.A).post(`/api/support/tickets/${ticketId}/messages`).send({ body: 'thanks, more info here' });
        assert.strictEqual(r1.status, 201);
        const r2 = await authed(tokens.A).post(`/api/support/tickets/${ticketId}/messages`).send({ body: 'one more!' });
        assert.strictEqual(r2.status, 403);
        assert.strictEqual(r2.body.code, 'TICKET_AWAITING_ADMIN');
    });

    test('admin resolve; user reopen; admin close; user blocked after', async () => {
        const resolve = await authed(tokens.admin).post(`/api/admin/support/tickets/${ticketId}/resolve`).send({ note: 'fixed in v2.1' });
        assert.strictEqual(resolve.status, 200);
        assert.strictEqual(resolve.body.status, 'resolved');

        const reopen = await authed(tokens.A).post(`/api/support/tickets/${ticketId}/reopen`).send({});
        assert.strictEqual(reopen.status, 200);
        assert.strictEqual(reopen.body.status, 'awaiting_admin');

        const premature = await authed(tokens.admin).post('/api/admin/support/tickets/' + ticketId + '/close').send({});
        assert.strictEqual(premature.status, 403);
        assert.strictEqual((await authed(tokens.admin).post('/api/admin/support/tickets/' + ticketId + '/resolve').send({})).status, 200);
        const close = await authed(tokens.admin).post(`/api/admin/support/tickets/${ticketId}/close`).send({});
        assert.strictEqual(close.status, 200);
        assert.strictEqual(close.body.status, 'closed');

        const blocked = await authed(tokens.A).post(`/api/support/tickets/${ticketId}/messages`).send({ body: 'still broken' });
        assert.strictEqual(blocked.status, 403);
        assert.strictEqual(blocked.body.code, 'TICKET_CLOSED');
    });

    test('limits: 4th open ticket -> 429 TICKET_LIMIT', async () => {
        for (let i = 0; i < 3; i++) {
            const r = await authed(tokens.B).post('/api/support/tickets').send({
                category: 'other', subject: `Ticket ${i}`, body: 'body of at least ten chars',
            });
            assert.strictEqual(r.status, 201);
        }
        const fourth = await authed(tokens.B).post('/api/support/tickets').send({
            category: 'other', subject: 'Ticket 3', body: 'body of at least ten chars',
        });
        assert.strictEqual(fourth.status, 429);
        assert.strictEqual(fourth.body.code, 'TICKET_LIMIT');
    });

    test('idempotency: same Idempotency-Key creates one ticket', async () => {
        const headers = { ...H, 'Idempotency-Key': 'test-key-1' };
        const body = { category: 'feature', subject: 'Dark mode please', body: 'would love dark mode support' };
        const r1 = await authed(tokens.A).post('/api/support/tickets').set(headers).send(body);
        const r2 = await authed(tokens.A).post('/api/support/tickets').set(headers).send(body);
        assert.strictEqual(r1.status, 201);
        assert.strictEqual(r2.status, 200);
        assert.strictEqual(r2.body.__idempotentReplay, true);
    });

    test('concurrent admin replies do not corrupt revision (no 500)', async () => {
        const c = await authed(tokens.A).post('/api/support/tickets').send({
            category: 'bug', subject: 'Concurrency test', body: 'body of at least ten chars',
        });
        const id = c.body.ticket.id;
        // admin replies to make it answered first
        await authed(tokens.admin).post(`/api/admin/support/tickets/${id}/reply`).send({ body: 'first reply' });

        const [p1, p2] = await Promise.all([
            authed(tokens.admin).post(`/api/admin/support/tickets/${id}/reply`).send({ body: 'reply one' }),
            authed(tokens.admin).post(`/api/admin/support/tickets/${id}/reply`).send({ body: 'reply two' }),
        ]);
        for (const p of [p1, p2]) {
            assert.ok([200, 201, 409].includes(p.status), `unexpected ${p.status}`);
        }
        const after = await authed(tokens.admin).get(`/api/admin/support/tickets/${id}`);
        assert.strictEqual(after.status, 200);
    });

    test('action token: resolve once; reuse and expired -> neutral; hash stored not plaintext', async () => {
        const { SupportTicket, SupportActionToken } = await import('../../models/Support.js');
        const { guardedTransition } = await import('../../controllers/supportController.js');
        const t = await SupportTicket.create({
            ticketNo: 'MM-T-999001', userId: userA._id, category: 'other',
            subject: 'token test', status: 'resolved',
            firstResponseDueAt: new Date(), resolvedAt: new Date(), revision: 0,
        });
        const plaintext = crypto.randomBytes(32).toString('hex');
        await SupportActionToken.create({
            ticketId: t._id, userId: userA._id, purpose: 'close',
            tokenHash: crypto.createHash('sha256').update(plaintext).digest('hex'),
            expiresAt: new Date(Date.now() + 3600_000),
        });
        // DB stores hash, not plaintext
        const raw = await SupportActionToken.collection.findOne({ ticketId: t._id });
        assert.notStrictEqual(raw.tokenHash, plaintext);

        const ok = await request(app).post(`/api/support/actions/${plaintext}`).send({});
        assert.strictEqual(ok.status, 200);
        assert.match(ok.body.msg, /completed/i);

        const after = await SupportTicket.findById(t._id).lean();
        assert.strictEqual(after.status, 'closed');

        const reuse = await request(app).post(`/api/support/actions/${plaintext}`).send({});
        assert.match(reuse.body.msg, /invalid or (has )?expired/i);

        // expired token
        const expired = crypto.randomBytes(32).toString('hex');
        await SupportActionToken.create({
            ticketId: t._id, userId: userA._id, purpose: 'resolve',
            tokenHash: crypto.createHash('sha256').update(expired).digest('hex'),
            expiresAt: new Date(Date.now() - 1000),
        });
        const r = await request(app).post(`/api/support/actions/${expired}`).send({});
        assert.match(r.body.msg, /invalid or (has )?expired/i);
    });

    test('admin alert inbox rows created for admins only', async () => {
        const InboxNotification = (await import('../../models/InboxNotification.js')).default;
        const adminRows = await InboxNotification.find({ scope: 'admin', type: 'support.ticket_created' }).lean();
        assert.ok(adminRows.length >= 1);
        const aRows = await InboxNotification.find({ userId: userA._id, type: 'support.ticket_created' }).lean();
        assert.strictEqual(aRows.length, 0);
    });

    test('priority in user create body is ignored', async () => {
        const r = await authed(tokens.A).post('/api/support/tickets').send({
            category: 'other', subject: 'Priority hack attempt', body: 'trying to set priority urgent',
            priority: 'urgent',
        });
        assert.ok([201, 400].includes(r.status)); // stripped or rejected, never honoured
        if (r.status === 201) {
            const { SupportTicket } = await import('../../models/Support.js');
            const t = await SupportTicket.findById(r.body.ticket.id).lean();
            assert.strictEqual(t.priority, 'normal');
        }
    });

    test('SLA watcher fires exactly once at 75% even when run twice', async () => {
        const { SupportTicket } = await import('../../models/Support.js');
        const { supportSlaWatcherFn } = await import('../../services/supportJobs.js');
        const now = new Date();
        const t = await SupportTicket.create({
            ticketNo: 'MM-T-999002', userId: userA._id, category: 'bug',
            subject: 'sla test', status: 'open', firstAdminReplyAt: null,
            createdAt: new Date(now.getTime() - 24 * 3600 * 1000),
            firstResponseDueAt: new Date(now.getTime() + 3600 * 1000), // 96% elapsed -> 75% stage
            revision: 0,
        });
        await supportSlaWatcherFn(now);
        await supportSlaWatcherFn(now); // second run must be deduped
        const InboxNotification = (await import('../../models/InboxNotification.js')).default;
        const rows = await InboxNotification.find({ type: 'support.sla_75', 'link.id': t._id }).lean();
        assert.strictEqual(rows.length, 1);
    });

    test('auto-close job closes resolved >72h only', async () => {
        const { SupportTicket } = await import('../../models/Support.js');
        const { supportAutoCloseFn } = await import('../../services/supportJobs.js');
        const now = new Date();
        const old = await SupportTicket.create({
            ticketNo: 'MM-T-999003', userId: userA._id, category: 'other',
            subject: 'old resolved', status: 'resolved', resolvedAt: new Date(now.getTime() - 80 * 3600 * 1000),
            firstResponseDueAt: now, revision: 0,
        });
        await supportAutoCloseFn(now);
        const after = await SupportTicket.findById(old._id).lean();
        assert.strictEqual(after.status, 'closed');
        assert.strictEqual(after.closedBy, 'system');
    });

    test('appeal: neutral for unknown email, works for suspended', async () => {
        const { default: User } = await import('../../models/User.js');
        const susp = await User.create({ username: 'susp', email: 'susp@example.com', password: 'Passw0rd1', suspended: true });
        const unknown = await request(app).post('/api/support/appeal').send({ email: 'ghost@example.com', message: 'please review my suspension now' });
        assert.strictEqual(unknown.status, 200);

        const ok = await request(app).post('/api/support/appeal').set('X-Forwarded-For', '192.0.2.2').send({ email: 'susp@example.com', message: 'please review my suspension now' });
        assert.strictEqual(ok.status, 200);
        assert.deepStrictEqual(unknown.body, ok.body); // same neutral shape

        const { SupportTicket } = await import('../../models/Support.js');
        const tickets = await SupportTicket.find({ userId: susp._id, category: 'appeal' }).lean();
        assert.strictEqual(tickets.length, 1);

        // suspended user blocked from normal routes
        const jwt = (await import('jsonwebtoken')).default;
        const tok = jwt.sign({ user: { id: String(susp._id) } }, process.env.JWT_SECRET, { expiresIn: '1h' });
        assert.strictEqual((await authed(tok).get('/api/support/tickets')).status, 403);
    });
});
