import './environment.js';
import bcrypt from 'bcrypt';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'testsecret';

let mongod;
let app;
let token;
let groupId;
let membershipIds = [];

describe('Cursor pagination (S4.2/S4.3)', () => {
    before(async () => {
        mongod = await MongoMemoryServer.create({ instance: { dbName: 'mealmate-cursor' } });
        if (mongoose.connection.readyState !== 1) await mongoose.connect(mongod.getUri('mealmate-cursor'));
        ({ app } = await import('../../app.js'));

        const User = (await import('../../models/User.js')).default;
        const MessGroup = (await import('../../models/MessGroup.js')).default;
        const Membership = (await import('../../models/Membership.js')).default;
        const Dispute = (await import('../../models/Dispute.js')).default;
        const DepositAsset = (await import('../../models/DepositAsset.js')).default;

        const user = await User.create({
            username: 'cursoruser', email: 'cursor@example.com',
            password: await bcrypt.hash('Passw0rd1', 4),
        });
        const login = await request(app).post('/api/users/login')
            .send({ email: 'cursor@example.com', password: 'Passw0rd1' });
        token = login.body.accessToken;
        assert.ok(token, 'login returns an access token for non-cookie clients');

        const group = await MessGroup.create({ name: 'Cursor Mess', admin: user._id, code: 'MM-CURSOR' });
        groupId = String(group._id);

        for (let i = 0; i < 7; i++) {
            const m = await Membership.create({
                groupId: group._id, user: user._id, displayName: `Member ${i}`,
                startDate: new Date('2026-01-01'), endDate: null,
            });
            membershipIds.push(m._id);
        }
        for (let i = 0; i < 6; i++) {
            await Dispute.create({
                groupId: group._id, raisedBy: user._id, targetType: 'expense',
                targetId: new mongoose.Types.ObjectId(), reason: `dispute ${i}`, status: 'open',
            });
        }
        for (let i = 0; i < 5; i++) {
            await DepositAsset.create({
                groupId: group._id, name: `Asset ${i}`, kind: 'landlord_deposit',
                initialAmount: 1000 * (i + 1), currentValuation: 1000 * (i + 1),
                fundingShares: [{ membershipId: membershipIds[0], amount: 1000 * (i + 1) }],
                createdBy: user._id,
            });
        }
    });

    after(async () => {
        const mods = await Promise.all([
            import('../../models/Membership.js'), import('../../models/Dispute.js'), import('../../models/DepositAsset.js'),
        ]);
        for (const mod of mods) await mod.default.deleteMany({});
        await mongoose.disconnect();
        await mongod.stop();
    });

    const authed = (path) => request(app).get(path).set('x-auth-token', token);

    test('memberships: first page has nextCursor, second page has the rest', async () => {
        const p1 = await authed(`/api/memberships/groups/${groupId}/memberships?limit=3`);
        assert.equal(p1.status, 200);
        assert.equal(p1.body.memberships.length, 3);
        assert.equal(p1.body.hasMore, true);
        assert.ok(p1.body.nextCursor);

        const p2 = await authed(`/api/memberships/groups/${groupId}/memberships?limit=3&cursor=${encodeURIComponent(p1.body.nextCursor)}`);
        assert.equal(p2.status, 200);
        assert.equal(p2.body.memberships.length, 3);
        const ids = new Set([...p1.body.memberships, ...p2.body.memberships].map(m => String(m._id)));
        assert.equal(ids.size, 6, 'no overlapping rows across pages');
    });

    test('memberships: ?all=true returns the full history without paging', async () => {
        const res = await authed(`/api/memberships/groups/${groupId}/memberships?all=true`);
        assert.equal(res.status, 200);
        assert.equal(res.body.memberships.length, 7);
        assert.equal(res.body.hasMore, false);
        assert.equal(res.body.nextCursor, null);
    });

    test('disputes: cursor paging covers every row exactly once', async () => {
        const seen = [];
        let cursor = null;
        const createdAtSeen = [];
        for (let page = 0; page < 10; page++) {
            const qs = `limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
            const res = await authed(`/api/disputes/groups/${groupId}/disputes?${qs}`);
            assert.equal(res.status, 200);
            seen.push(...res.body.disputes.map(d => String(d._id)));
            createdAtSeen.push(...res.body.disputes.map(d => new Date(d.createdAt).getTime()));
            cursor = res.body.nextCursor;
            if (!res.body.hasMore) break;
        }
        assert.equal(seen.length, 6);
        assert.equal(new Set(seen).size, 6);
        // strict descending order across page boundaries
        for (let i = 1; i < createdAtSeen.length; i++) assert.ok(createdAtSeen[i] <= createdAtSeen[i - 1]);
    });

    test('assets: cursor paging + all=true', async () => {
        const p1 = await authed(`/api/assets/groups/${groupId}?limit=2`);
        assert.equal(p1.status, 200);
        assert.equal(p1.body.assets.length, 2);
        assert.equal(p1.body.hasMore, true);
        const p2 = await authed(`/api/assets/groups/${groupId}?limit=50&cursor=${encodeURIComponent(p1.body.nextCursor)}`);
        assert.equal(p2.body.assets.length, 3);
        const overlap = new Set(p1.body.assets.map(a => String(a._id)));
        assert.ok(p2.body.assets.every(a => !overlap.has(String(a._id))), 'second page never repeats page 1');
        const all = await authed(`/api/assets/groups/${groupId}?all=true`);
        assert.equal(all.body.assets.length, 5);
    });

    test('invalid cursor/limit is rejected with a validation error', async () => {
        const res = await authed(`/api/assets/groups/${groupId}?limit=1000`);
        assert.equal(res.status, 400);
    });

    test('outbox and polls accept the cursor query contract', async () => {
        const outbox = await authed(`/api/notifications/groups/${groupId}/notifications?limit=5`);
        assert.equal(outbox.status, 200);
        assert.deepEqual(Object.keys(outbox.body).sort(), ['hasMore', 'messages', 'nextCursor']);
        const polls = await authed(`/api/polls/groups/${groupId}?limit=5`);
        assert.equal(polls.status, 200);
        assert.deepEqual(Object.keys(polls.body).sort(), ['hasMore', 'nextCursor', 'polls']);
    });
});
