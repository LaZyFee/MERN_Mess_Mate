import './environment.js';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import Meal from '../../models/Meal.js';
import Allocation from '../../models/Allocation.js';
import Journal from '../../models/Journal.js';
import { allocateLine } from '../../services/allocationService.js';
import { postJournal } from '../../services/ledgerService.js';
import { withTransaction } from '../../utils/transaction.js';

let replica;
const id = () => new mongoose.Types.ObjectId();
before(async () => {
    replica = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replica.getUri('financial'));
    await Promise.all([Allocation.init(), Journal.init(), Meal.init()]);
});
after(async () => {
    await mongoose.disconnect();
    await replica?.stop();
});

test('half-portion costs conserve poisha on repeated previews and allocation rolls back on abort', async () => {
    const groupId = id();
    const user = id();
    const date = new Date('2026-10-01T00:00:00Z');
    await Meal.collection.insertOne({ groupId, userId: user, date, totalMeals: 0.5 });
    const input = {
        groupId, expense: { _id: id() }, lineTotal: 1251, category: { splitMode: 'meal_units' },
        memberships: [{ _id: id(), user }], serviceFrom: date, serviceTo: new Date('2026-10-02'),
        userId: user,
    };
    for (let attempt = 0; attempt < 2; attempt++) {
        const allocation = await allocateLine({ ...input, persist: false });
        assert.equal(allocation.entries[0].charge, 1251);
    }
    assert.equal(await Allocation.countDocuments({ groupId }), 0);
    await assert.rejects(withTransaction(async session => {
        await allocateLine({ ...input, session });
        throw new Error('fixture rollback');
    }), /fixture rollback/);
    assert.equal(await Allocation.countDocuments({ groupId }), 0);
});

test('concurrent duplicate source postings leave one balanced journal', async () => {
    const input = {
        groupId: id(), sourceType: 'adjustment', sourceId: id(), postedBy: id(),
        lines: [
            { accountType: 'clearing', clearingName: 'opening', direction: 'debit', amount: 1001 },
            { accountType: 'fund', accountId: id(), direction: 'credit', amount: 1001 },
        ],
    };
    const [first, second] = await Promise.all([postJournal(input), postJournal(input)]);
    assert.equal(String(first._id), String(second._id));
    assert.equal(await Journal.countDocuments({ groupId: input.groupId }), 1);
    assert.equal(first.lines[0].amount, first.lines[1].amount);
});
