import './environment.js';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.ADMIN_EMAILS = 'root@example.com';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'testsecret';

let mongod;
before(async () => {
    mongod = await MongoMemoryServer.create({ instance: { dbName: 'mealmate-b0' } });
    // Standalone database for job and inbox integration.
    await mongoose.connect(mongod.getUri('mealmate-b0'));
});
after(async () => {
    await mongoose.disconnect();
    await mongod.stop();
});

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

describe('jobRunner (integration)', () => {
    test('two concurrent runJob calls execute fn exactly once', async () => {
        const { runJob } = await import('../../services/jobRunner.js');
        let executions = 0;
        const fn = async () => { executions += 1; await sleep(50); return { processed: 1 }; };
        const [a, b] = await Promise.all([
            runJob('conc-test', fn),
            runJob('conc-test', fn),
        ]);
        const skipped = [a, b].filter(r => r.skipped).length;
        assert.strictEqual(executions, 1);
        assert.strictEqual(skipped, 1);
    });

    test('throwing fn records status failed and releases the lock', async () => {
        const { runJob, claimLock } = await import('../../services/jobRunner.js');
        const r1 = await runJob('fail-test', async () => { throw new Error('boom'); });
        assert.strictEqual(r1.status, 'failed');
        assert.match(r1.error, /boom/);
        // Lock released -> a new claim succeeds
        const claimable = await claimLock('fail-test', 'new-owner', new Date(Date.now() + 60_000));
        assert.strictEqual(claimable, true);
    });

    test('active lock cannot be reclaimed; expired can', async () => {
        const { claimLock } = await import('../../services/jobRunner.js');
        const future = new Date(Date.now() + 60_000);
        assert.strictEqual(await claimLock('lock-a', 'owner1', future), true);
        assert.strictEqual(await claimLock('lock-a', 'owner2', future), false);
        const past = new Date(Date.now() - 1000);
        assert.strictEqual(await claimLock('lock-b', 'owner1', past), true);
        assert.strictEqual(await claimLock('lock-b', 'owner2', past), true); // expired -> reclaim
    });

    test('JobRun rows and TTL index exist', async () => {
        const { JobRun } = await import('../../models/JobRun.js');
        const { runJob } = await import('../../services/jobRunner.js');
        await runJob('ttl-test', async () => ({ processed: 1 }));
        const indexes = await JobRun.collection.indexes();
        const ttl = indexes.find(i => i.name === 'createdAt_1');
        assert.ok(ttl, 'createdAt index exists');
        assert.strictEqual(ttl.expireAfterSeconds, 30 * 24 * 3600);
        const count = await JobRun.countDocuments({ name: 'ttl-test' });
        assert.ok(count >= 1);
    });
});

describe('inboxService (integration)', () => {
    test('notify creates rows for exactly the given users; dedupe collapses duplicates', async () => {
        const User = (await import('../../models/User.js')).default;
        const InboxNotification = (await import('../../models/InboxNotification.js')).default;
        const { notify } = await import('../../services/inboxService.js');

        const u1 = await User.create({ username: 'u1', email: 'u1@example.com', password: 'x' });
        const u2 = await User.create({ username: 'u2', email: 'u2@example.com', password: 'x' });

        await notify({ userIds: [u1._id, u2._id], type: 'test.type', title: 'Hello', body: 'b' });
        let rows = await InboxNotification.find({ type: 'test.type' }).lean();
        assert.strictEqual(rows.length, 2);

        await notify({
            userIds: [u1._id, u2._id], type: 'test.dedupe', title: 'Hi',
            dedupeKey: 'same-key',
        });
        await notify({
            userIds: [u1._id, u2._id], type: 'test.dedupe', title: 'Hi again',
            dedupeKey: 'same-key',
        });
        rows = await InboxNotification.find({ type: 'test.dedupe' }).lean();
        assert.strictEqual(rows.length, 2); // one per user, not duplicated
    });

    test('mark-read only touches caller rows', async () => {
        const InboxNotification = (await import('../../models/InboxNotification.js')).default;
        const { notify } = await import('../../services/inboxService.js');
        const User = (await import('../../models/User.js')).default;

        const a = await User.create({ username: 'a', email: 'a@example.com', password: 'x' });
        const b = await User.create({ username: 'b', email: 'b@example.com', password: 'x' });
        const [na] = await notify({ userIds: [a._id], type: 't.mark', title: 'A' });
        const [nb] = await notify({ userIds: [b._id], type: 't.mark', title: 'B' });

        // A tries to mark B's row read -> count 0, B's row stays unread
        const res = await InboxNotification.updateOne(
            { _id: nb._id, userId: a._id, readAt: null },
            { readAt: new Date() }
        );
        assert.strictEqual(res.modifiedCount, 0);
        const nbAfter = await InboxNotification.findById(nb._id).lean();
        assert.strictEqual(nbAfter.readAt, null);

        // A marks own row
        await InboxNotification.updateOne(
            { _id: na._id, userId: a._id, readAt: null },
            { readAt: new Date() }
        );
        const count = await InboxNotification.countDocuments({ userId: a._id, readAt: null });
        assert.strictEqual(count, 0);
    });

    test('notifyAdmins reaches only ADMIN_EMAILS users with scope admin', async () => {
        const User = (await import('../../models/User.js')).default;
        const InboxNotification = (await import('../../models/InboxNotification.js')).default;
        const { notifyAdmins } = await import('../../services/inboxService.js');

        await User.create({ username: 'root', email: 'root@example.com', password: 'x' });
        await User.create({ username: 'pleb', email: 'pleb@example.com', password: 'x' });

        await notifyAdmins({ type: 'admin.event', title: 'Admins only' });
        const rows = await InboxNotification.find({ type: 'admin.event' }).lean();
        assert.strictEqual(rows.length, 1);
        assert.strictEqual(rows[0].scope, 'admin');
        const pleb = await User.findOne({ email: 'pleb@example.com' }).lean();
        assert.notStrictEqual(String(rows[0].userId), String(pleb._id));
    });

    test('InboxNotification TTL index on expiresAt exists', async () => {
        const InboxNotification = (await import('../../models/InboxNotification.js')).default;
        const indexes = await InboxNotification.collection.indexes();
        const ttl = indexes.find(i => i.name === 'expiresAt_1');
        assert.ok(ttl, 'TTL index on expiresAt');
        assert.strictEqual(ttl.expireAfterSeconds, 0);
        const sparse = indexes.find(i => i.name === 'userId_1_dedupeKey_1');
        assert.ok(sparse?.sparse, 'sparse unique dedupe index');
    });

    test('existing job functions are idempotent with a fixed now', async () => {
        const { jobIdempotencyCleanup } = await import('../../services/schedulerService.js');
        const r1 = await jobIdempotencyCleanup();
        const r2 = await jobIdempotencyCleanup();
        assert.strictEqual(typeof r1.processed, 'number');
        assert.strictEqual(r2.processed, 0); // nothing left to delete
    });
});
