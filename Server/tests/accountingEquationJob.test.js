import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import User from '../models/User.js';
import MessGroup from '../models/MessGroup.js';
import Membership from '../models/Membership.js';
import Journal from '../models/Journal.js';
import InboxNotification from '../models/InboxNotification.js';
import { runAccountingEquationCheck, runAccountingEquationCheckJob } from '../services/schedulerService.js';

let mongod;
const adminId = new mongoose.Types.ObjectId();
const memberId = new mongoose.Types.ObjectId();

let seedSeq = 0;

async function seedGroup(name, balanced = true) {
    const group = await MessGroup.create({ name, admin: memberId, code: `MM-TEST${++seedSeq}` });
    const membership = await Membership.create({
        groupId: group._id, user: memberId, displayName: 'M',
        startDate: new Date('2026-01-01'), endDate: null,
    });
    // contribution: fund debit 1000 / member credit 1000
    await Journal.create({
        groupId: group._id, sourceType: 'money_transaction', sourceId: new mongoose.Types.ObjectId(),
        postingKind: 'original', postedBy: memberId,
        lines: [
            { accountType: 'fund', accountId: new mongoose.Types.ObjectId(), direction: 'debit', amount: 1000 },
            { accountType: 'member', memberId: membership._id, direction: 'credit', amount: balanced ? 1000 : 900 },
        ],
    });
    return group;
}

describe('Nightly accounting equation check (S3.3)', () => {
    before(async () => {
        process.env.ADMIN_EMAILS = 'root@example.com';
        mongod = await MongoMemoryServer.create();
        await mongoose.connect(mongod.getUri());
        await User.create({ _id: adminId, email: 'root@example.com', password: 'x', username: 'root' });
    });
    after(async () => {
        await mongoose.disconnect();
        await mongod.stop();
    });
    beforeEach(async () => {
        await Promise.all([
            MessGroup.deleteMany({}), Membership.deleteMany({}), Journal.deleteMany({}),
            InboxNotification.deleteMany({}),
        ]);
    });

    test('balanced groups produce no alert', async () => {
        await seedGroup('Balanced');
        const result = await runAccountingEquationCheck();
        assert.equal(result.unbalanced.length, 0);
        assert.equal(result.failed, 0);
        assert.equal(await InboxNotification.countDocuments({ scope: 'admin' }), 0);
    });

    test('unbalanced group alerts the admin inbox once', async () => {
        await seedGroup('Broken', false);
        const result = await runAccountingEquationCheck();
        assert.equal(result.unbalanced.length, 1);
        const alerts = await InboxNotification.find({ scope: 'admin' }).lean();
        assert.equal(alerts.length, 1);
        assert.equal(alerts[0].type, 'security.accounting_mismatch');
        assert.match(alerts[0].body, /Broken/);
    });

    test('job wrapper reports counts for the job table', async () => {
        await seedGroup('OK');
        await seedGroup('Broken', false);
        const r = await runAccountingEquationCheckJob();
        assert.equal(r.processed, 2);
        assert.equal(r.unbalancedCount, 1);
    });
});
