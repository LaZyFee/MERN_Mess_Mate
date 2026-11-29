import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import NotificationOutbox from '../models/NotificationOutbox.js';
import { reclaimExpiredLeases } from '../services/outboxWorker.js';

let mongod;
const groupId = new mongoose.Types.ObjectId();

describe('Outbox lease recovery (S3.2)', () => {
    before(async () => {
        mongod = await MongoMemoryServer.create();
        await mongoose.connect(mongod.getUri());
    });
    after(async () => {
        await mongoose.disconnect();
        await mongod.stop();
    });
    beforeEach(async () => {
        await NotificationOutbox.deleteMany({});
    });

    test('expired processing lease is reclaimed to pending', async () => {
        const row = await NotificationOutbox.create({
            groupId, channel: 'in_app', purpose: 'statement',
            state: 'processing', attempts: 1,
            leasedUntil: new Date(Date.now() - 60_000),
        });
        const reclaimed = await reclaimExpiredLeases();
        assert.equal(reclaimed, 1);
        const after = await NotificationOutbox.findById(row._id).lean();
        assert.equal(after.state, 'pending');
        assert.equal(after.leasedUntil, null);
    });

    test('active lease is not reclaimed', async () => {
        const row = await NotificationOutbox.create({
            groupId, channel: 'in_app', purpose: 'statement',
            state: 'processing', attempts: 1,
            leasedUntil: new Date(Date.now() + 60_000),
        });
        const reclaimed = await reclaimExpiredLeases();
        assert.equal(reclaimed, 0);
        const after = await NotificationOutbox.findById(row._id).lean();
        assert.equal(after.state, 'processing');
    });

    test('pending rows without a lease are untouched', async () => {
        const row = await NotificationOutbox.create({
            groupId, channel: 'in_app', purpose: 'statement', state: 'pending',
        });
        const reclaimed = await reclaimExpiredLeases();
        assert.equal(reclaimed, 0);
        const after = await NotificationOutbox.findById(row._id).lean();
        assert.equal(after.state, 'pending');
    });

    test('schema exposes leasedUntil and lastAttemptAt', async () => {
        const paths = NotificationOutbox.schema.paths;
        assert.ok(paths.leasedUntil);
        assert.ok(paths.lastAttemptAt);
        assert.ok(NotificationOutbox.schema.indexes().some(([keys]) => keys['state'] === 1 && keys['leasedUntil'] === 1));
    });
});
