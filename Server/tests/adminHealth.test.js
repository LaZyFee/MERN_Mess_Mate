import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import NotificationOutbox from '../models/NotificationOutbox.js';
import Attachment from '../models/Attachment.js';
import Reconciliation from '../models/Reconciliation.js';
import Expense from '../models/Expense.js';
import { JobLock, JobRun } from '../models/JobRun.js';
import { getHealth } from '../controllers/adminController.js';

let mongod;
const groupId = new mongoose.Types.ObjectId();
const userId = new mongoose.Types.ObjectId();

const call = async () => {
    let payload;
    const req = {};
    const res = { json: (body) => { payload = body; } };
    await getHealth(req, res, (err) => { if (err) throw err; });
    return payload;
};

describe('Admin operational health (S3.4)', () => {
    before(async () => {
        mongod = await MongoMemoryServer.create();
        await mongoose.connect(mongod.getUri());
    });
    after(async () => {
        await mongoose.disconnect();
        await mongod.stop();
    });
    beforeEach(async () => {
        await Promise.all([
            NotificationOutbox.deleteMany({}), Attachment.deleteMany({}),
            Reconciliation.deleteMany({}), Expense.deleteMany({}),
            JobLock.deleteMany({}), JobRun.deleteMany({}),
        ]);
    });

    test('reports outbox depth, oldest pending age and stuck processing rows', async () => {
        await NotificationOutbox.create({ groupId, channel: 'in_app', state: 'pending', createdAt: new Date(Date.now() - 3 * 3600_000) });
        await NotificationOutbox.create({ groupId, channel: 'in_app', state: 'processing', leasedUntil: new Date(Date.now() - 60_000) });
        await NotificationOutbox.create({ groupId, channel: 'in_app', state: 'sent' });
        const health = await call();
        assert.equal(health.outbox.pending, 1);
        assert.equal(health.outbox.stuckProcessing, 1);
        assert.ok(health.outbox.oldestPendingAgeMinutes >= 179);
    });

    test('reports scan status counts and reconciliation variance', async () => {
        await Attachment.create({ groupId, originalName: 'a.pdf', storedName: 'a.pdf', storagePath: '/x', sha256: 'x', size: 10, scanStatus: 'pending', mimeType: 'application/pdf', uploadedBy: userId });
        await Attachment.create({ groupId, originalName: 'b.pdf', storedName: 'b.pdf', storagePath: '/x', sha256: 'y', size: 10, scanStatus: 'clean', mimeType: 'application/pdf', uploadedBy: userId });
        await Reconciliation.create({ groupId, accountId: new mongoose.Types.ObjectId(), asOf: new Date(), expectedBalance: 1000, actualBalance: 900, variance: -100, reviewedBy: userId });
        const health = await call();
        assert.equal(health.scans.pending, 1);
        assert.equal(health.scans.clean, 1);
        assert.equal(health.reconciliation.open, 1);
        assert.equal(health.reconciliation.varianceTotal, -100);
    });

    test('reports job age, failures and lock holders', async () => {
        await JobRun.create({ name: 'nightly', startedAt: new Date(Date.now() - 600_000), finishedAt: new Date(), status: 'failed', processed: 0, failed: 1, error: 'boom' });
        await JobLock.create({ name: 'nightly', owner: 'pid:1', lockedUntil: new Date(Date.now() + 60_000) });
        const health = await call();
        assert.equal(health.jobs.count, 1);
        assert.equal(health.jobs.recentFailures.length, 1);
        assert.equal(health.locks.length, 1);
        assert.equal(health.locks[0].held, true);
        assert.ok(health.jobs.oldest[0].ageMinutes >= 10);
    });

    test('never exposes payloads or recipient data', async () => {
        await NotificationOutbox.create({ groupId, channel: 'email', state: 'pending', recipientEmail: 'secret@example.com', payload: { text: 'private' } });
        const body = JSON.stringify(await call());
        assert.ok(!body.includes('secret@example.com'));
        assert.ok(!body.includes('private'));
    });
});
