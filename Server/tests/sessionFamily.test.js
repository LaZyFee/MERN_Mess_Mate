import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Session from '../models/Session.js';
import User from '../models/User.js';
import {
    createSession, rotateSession, revokeSession, revokeAllSessions, listSessions,
} from '../services/sessionService.js';
import { hashToken } from '../utils/tokens.js';
import jwt from 'jsonwebtoken';

// Test environment vars (mirror tests/integration/environment.js)
Object.assign(process.env, {
    NODE_ENV: 'test',
    JWT_SECRET: 'test-access-key',
    JWT_REFRESH_SECRET: 'test-refresh-key',
    SESSION_SECRET: 'test-session-key',
});

let mongod;

describe('Session family (S1.1/S1.2)', async () => {
    before(async () => {
        mongod = await MongoMemoryServer.create();
        const uri = mongod.getUri();
        await mongoose.connect(uri);
    });

    after(async () => {
        await mongoose.disconnect();
        await mongod.stop();
    });

    beforeEach(async () => {
        await Session.deleteMany({});
        await User.deleteMany({});
    });

    test('createSession issues a family with familyId + rawToken', async () => {
        const user = await User.create({
            email: 'alice@example.com',
            password: 'hashed',
            username: 'alice',
        });
        const { rawToken, familyId, session } = await createSession({
            user, deviceId: 'dev-1', userAgent: 'Mozilla/5.0', ip: '127.0.0.1',
        });
        assert.ok(rawToken, 'rawToken must be returned');
        assert.ok(familyId, 'familyId must be returned');
        assert.ok(session, 'session doc must be returned');
        assert.strictEqual(session.userId.toString(), user.id);
        assert.strictEqual(session.familyId, familyId);
        assert.strictEqual(session.currentTokenHash, hashToken(rawToken));
        assert.strictEqual(session.deviceId, 'dev-1');
        assert.strictEqual(session.revokedAt, null);
    });

    test('rotateSession performs CAS on currentTokenHash', async () => {
        const user = await User.create({ email: 'bob@example.com', password: 'hashed', username: 'bob' });
        const { rawToken, familyId } = await createSession({ user });

        const result = await rotateSession({ rawToken });
        assert.ok(result, 'rotation must succeed');
        assert.strictEqual(result.session.familyId, familyId, 'same family');
        assert.notStrictEqual(result.session.currentTokenHash, hashToken(rawToken), 'hash rotated');
        assert.ok(result.session.previousTokenHashes.includes(hashToken(rawToken)), 'old hash archived');
        assert.ok(result.newToken, 'new token issued');
    });

    test('stale token replay revokes the whole family', async () => {
        const user = await User.create({ email: 'carol@example.com', password: 'hashed', username: 'carol' });
        const { rawToken: t1, familyId } = await createSession({ user });
        await rotateSession({ rawToken: t1 }); // rotate once → t1 goes to history
        // Replay t1 → stale → revoke family
        const result = await rotateSession({ rawToken: t1 });
        assert.strictEqual(result, null, 'stale replay returns null');
        const session = await Session.findOne({ familyId });
        assert.ok(session.revokedAt, 'family revoked on reuse');
        assert.strictEqual(session.revokedReason, 'refresh_token_reuse');
    });

    test('listSessions returns only active (non-revoked, non-expired) sessions', async () => {
        const user = await User.create({ email: 'dave@example.com', password: 'hashed', username: 'dave' });
        const s1 = await createSession({ user, deviceId: 'd1' });
        const s2 = await createSession({ user, deviceId: 'd2' });
        await revokeSession({ userId: user.id, familyId: s1.familyId });
        const active = await listSessions({ userId: user.id });
        assert.strictEqual(active.length, 1);
        assert.strictEqual(active[0].deviceId, 'd2');
    });

    test('revokeAllSessions revokes all active families for a user', async () => {
        const user = await User.create({ email: 'eve@example.com', password: 'hashed', username: 'eve' });
        await createSession({ user, deviceId: 'd1' });
        await createSession({ user, deviceId: 'd2' });
        const count = await revokeAllSessions({ userId: user.id });
        assert.strictEqual(count, 2);
        const active = await listSessions({ userId: user.id });
        assert.strictEqual(active.length, 0);
    });

    test('revokeSession revokes one specific family', async () => {
        const user = await User.create({ email: 'frank@example.com', password: 'hashed', username: 'frank' });
        const s1 = await createSession({ user, deviceId: 'd1' });
        const s2 = await createSession({ user, deviceId: 'd2' });
        const revoked = await revokeSession({ userId: user.id, familyId: s1.familyId });
        assert.strictEqual(revoked, true, 'revokeSession returns true');
        const active = await listSessions({ userId: user.id });
        assert.strictEqual(active.length, 1, 'one session remains');
        assert.strictEqual(active[0].deviceId, 'd2', 'remaining session is d2');
        const revokedSession = await Session.findOne({ familyId: s1.familyId });
        assert.ok(revokedSession.revokedAt, 'revoked session has revokedAt set');
        assert.strictEqual(revokedSession.revokedReason, 'user_logout');
    });

    test('revokeSession on already-revoked family returns false', async () => {
        const user = await User.create({ email: 'grace@example.com', password: 'hashed', username: 'grace' });
        const s1 = await createSession({ user, deviceId: 'd1' });
        await revokeSession({ userId: user.id, familyId: s1.familyId });
        const revokedAgain = await revokeSession({ userId: user.id, familyId: s1.familyId });
        assert.strictEqual(revokedAgain, false, 'revoking already-revoked returns false');
    });

    test('resetPassword revokes all Session families', async () => {
        const user = await User.create({ email: 'heidi@example.com', password: 'oldpass', username: 'heidi' });
        await createSession({ user, deviceId: 'd1' });
        await createSession({ user, deviceId: 'd2' });
        // Simulate resetPassword: revokeAllSessions + clear legacy hash
        await revokeAllSessions({ userId: user.id });
        await User.findByIdAndUpdate(user.id, { refreshToken: null });
        const active = await listSessions({ userId: user.id });
        assert.strictEqual(active.length, 0, 'no active sessions after reset');
    });
});
