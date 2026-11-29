import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import IdempotencyRecord from '../models/IdempotencyRecord.js';
import User from '../models/User.js';
import MessGroup from '../models/MessGroup.js';

let mongod;
let groupId;
let actorId;

describe('Idempotency lease (S1.7)', async () => {
    before(async () => {
        mongod = await MongoMemoryServer.create();
        await mongoose.connect(mongod.getUri());
        groupId = new mongoose.Types.ObjectId();
        actorId = new mongoose.Types.ObjectId();
    });
    after(async () => {
        await mongoose.disconnect();
        await mongod.stop();
    });
    beforeEach(async () => {
        await IdempotencyRecord.deleteMany({});
        await User.deleteMany({});
        await MessGroup.deleteMany({});
    });

    test('leaseUntil + sourceId fields are stored and indexed', async () => {
        const now = new Date();
        const future = new Date(Date.now() + 60 * 1000);
        const past = new Date(Date.now() - 60 * 1000);

        await User.create({ _id: actorId, email: 'a@e.com', password: 'x', username: 'a' });
        await MessGroup.create({ _id: groupId, name: 'T', admin: actorId });

        // Leased record
        const leased = await IdempotencyRecord.create({
            groupId, actorId, operation: 'money.confirm', key: 'k1',
            requestHash: 'hash1', expiresAt: new Date(Date.now() + 3600000),
            leaseUntil: future, sourceId: 'src-1',
        });
        assert.strictEqual(leased.leaseUntil.getTime(), future.getTime());
        assert.strictEqual(leased.sourceId, 'src-1');

        // Non-leased record
        const notLeased = await IdempotencyRecord.create({
            groupId, actorId, operation: 'money.confirm', key: 'k2',
            requestHash: 'hash2', expiresAt: new Date(Date.now() + 3600000),
        });
        assert.strictEqual(notLeased.leaseUntil, null);
        assert.strictEqual(notLeased.sourceId, null);
    });

    test('reclaimExpiredIdempotencyLeases clears expired leases only', async () => {
        const { reclaimExpiredIdempotencyLeases } = await import('../services/schedulerService.js');

        const now = new Date();
        const future = new Date(Date.now() + 60 * 1000);
        const past = new Date(Date.now() - 60 * 1000);

        await User.create({ _id: actorId, email: 'a@e.com', password: 'x', username: 'a' });
        await MessGroup.create({ _id: groupId, name: 'T', admin: actorId });

        // Expired lease (should be reclaimed)
        await IdempotencyRecord.create({
            groupId, actorId, operation: 'money.confirm', key: 'expired1',
            requestHash: 'h1', expiresAt: new Date(Date.now() + 3600000),
            leaseUntil: past, sourceId: 'src-expired',
        });
        // Active lease (should NOT be reclaimed)
        await IdempotencyRecord.create({
            groupId, actorId, operation: 'money.confirm', key: 'active1',
            requestHash: 'h2', expiresAt: new Date(Date.now() + 3600000),
            leaseUntil: future, sourceId: 'src-active',
        });
        // No lease (should be untouched)
        await IdempotencyRecord.create({
            groupId, actorId, operation: 'money.confirm', key: 'nolease1',
            requestHash: 'h3', expiresAt: new Date(Date.now() + 3600000),
        });

        const result = await reclaimExpiredIdempotencyLeases();
        assert.strictEqual(result.processed, 1, 'exactly one lease reclaimed');

        const expired = await IdempotencyRecord.findOne({ key: 'expired1' });
        assert.strictEqual(expired.leaseUntil, null, 'expired lease cleared');

        const active = await IdempotencyRecord.findOne({ key: 'active1' });
        assert.strictEqual(active.leaseUntil.getTime(), future.getTime(), 'active lease untouched');

        const noLease = await IdempotencyRecord.findOne({ key: 'nolease1' });
        assert.strictEqual(noLease.leaseUntil, null, 'no lease remains null');
    });

    test('reclaimExpiredIdempotencyLeases returns 0 when none expired', async () => {
        const { reclaimExpiredIdempotencyLeases } = await import('../services/schedulerService.js');
        const result = await reclaimExpiredIdempotencyLeases();
        assert.strictEqual(result.processed, 0);
    });
});