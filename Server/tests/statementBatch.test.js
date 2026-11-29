import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { buildStatementDraft, finalizeStatement } from '../services/statementService.js';
import { withTransaction } from '../utils/transaction.js';
import User from '../models/User.js';
import MessGroup from '../models/MessGroup.js';
import Membership from '../models/Membership.js';
import Expense from '../models/Expense.js';
import MoneyTransaction from '../models/MoneyTransaction.js';
import Meal from '../models/Meal.js';
import Statement from '../models/Statement.js';
import Period from '../models/Period.js';
import ExpenseCategory from '../models/ExpenseCategory.js';
import PolicyVersion from '../models/PolicyVersion.js';
import NotificationOutbox from '../models/NotificationOutbox.js';

let mongod;
const groupId = new mongoose.Types.ObjectId();
const month = '2026-04';

// Golden month: 2 members × 30 days × 3 units = 180 units, 2 expenses in 2 categories.
async function seed() {
    const admin = await User.create({ email: `g${Date.now()}@e.com`, password: 'x', username: 'admin' });
    await MessGroup.create({ _id: groupId, name: 'Golden', admin: admin._id, code: 'MM-GOLDEN' });
    const catMeal = await ExpenseCategory.create({ groupId, name: 'Bazar', kind: 'meal', splitMode: 'meal', createdBy: admin._id });
    const catRent = await ExpenseCategory.create({ groupId, name: 'Rent', kind: 'other', splitMode: 'equal', createdBy: admin._id });
    const m1 = await Membership.create({ groupId, user: admin._id, displayName: 'Admin', role: 'owner', startDate: new Date('2026-04-01'), endDate: null });
    const m2 = await Membership.create({ groupId, user: new mongoose.Types.ObjectId(), displayName: 'Peer', role: 'member', startDate: new Date('2026-04-01'), endDate: null });
    await User.create({ _id: m2.user, email: `p${Date.now()}@e.com`, password: 'x', username: 'peer' });

    const meals = [];
    for (let day = 1; day <= 30; day++) {
        for (const userId of [admin._id, m2.user]) {
            meals.push({
                groupId, userId, month, date: new Date(Date.UTC(2026, 3, day)),
                breakfast: { state: 'consumed', portionSubunits: 1000 },
                lunch: { state: 'consumed', portionSubunits: 1000 },
                snacks: { state: 'consumed', portionSubunits: 0 },
                dinner: { state: 'consumed', portionSubunits: 1000 },
            });
        }
    }
    await Meal.insertMany(meals);

    // 1800 poisha of food (meal-split) + 600 poisha rent (equal split)
    await Expense.create({
        groupId, createdBy: admin._id, date: new Date('2026-04-05'), costPeriod: month, status: 'approved',
        amount: 1800, payers: [{ memberId: m1._id, amount: 1800 }],
        lines: [{ categoryId: catMeal._id, amount: 1800 }],
    });
    await Expense.create({
        groupId, createdBy: admin._id, date: new Date('2026-04-06'), costPeriod: month, status: 'approved',
        amount: 600, payers: [{ memberId: m2._id, amount: 600 }],
        lines: [{ categoryId: catRent._id, amount: 600 }],
    });
    await MoneyTransaction.create({ groupId, kind: 'contribution', amount: 2000, fromMember: m1._id, toMember: m1._id, submittedBy: admin._id, status: 'confirmed', paidAt: new Date('2026-04-10') });
    await PolicyVersion.create({ groupId, effectiveFrom: '2026-04', version: 1, publishedBy: admin._id, mealWeights: { breakfast: 1000, lunch: 1000, dinner: 1000 } });
    return { admin, m1, m2, catMeal, catRent };
}

describe('Batched statement build (S4.5)', () => {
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
            Statement.deleteMany({}), Period.deleteMany({}), Expense.deleteMany({}),
            MoneyTransaction.deleteMany({}), Meal.deleteMany({}), Membership.deleteMany({}),
            ExpenseCategory.deleteMany({}), PolicyVersion.deleteMany({}), NotificationOutbox.deleteMany({}),
            MessGroup.deleteMany({}), User.deleteMany({}),
        ]);
    });

    test('golden totals are unchanged by the batched build', async () => {
        await seed();
        const draft = await buildStatementDraft({ groupId, month });
        assert.equal(draft.totalExpenses, 2400, '1800 food + 600 rent');
        assert.equal(draft.mealExpenses, 1800);
        assert.equal(draft.otherExpenses, 600);
        assert.equal(draft.totalUnits, 180, '2 members × 30 days × 3 units');
        // mealRate is poisha per weighted unit: 1800 poisha / 180 units = 10 poisha/unit
        assert.equal(draft.mealRate, Math.round(1800 / draft.totalUnits));

        const byName = Object.fromEntries(draft.items.map(i => [i.displayName, i]));
        // food: 90 units each → 900 poisha; rent: 300 each
        assert.equal(byName.Admin.mealCost, 900);
        assert.equal(byName.Admin.otherCost, 300);
        assert.equal(byName.Admin.totalCharge, 1200);
        assert.equal(byName.Peer.totalCharge, 1200);
        // admin contributed 2000, owes 1200 → receives 800; peer contributed 600, owes 1200 → owes 600
        assert.equal(byName.Admin.closingCredit, -1200 + 2000);
        assert.equal(byName.Admin.status, 'receives');
        assert.equal(byName.Peer.closingCredit, 0 - 1200 + 0); // no contribution, owes only charges
        assert.equal(byName.Peer.status, 'owes');
    });

    test('opening balance carries the prior month closing credit', async () => {
        const { admin } = await seed();
        const april = await withTransaction(session => finalizeStatement({ groupId, month, userId: admin._id, session }));
        assert.ok(april);

        // one day of resolved slots (the rest of the month is closed so it needs no records)
        const may = '2026-05';
        await Meal.deleteMany({});
        await Meal.create({
            groupId, userId: admin._id, month: may, date: new Date(Date.UTC(2026, 4, 1)),
            breakfast: { state: 'consumed', portionSubunits: 1000 },
            lunch: { state: 'confirmed_zero' }, snacks: { state: 'confirmed_zero' }, dinner: { state: 'confirmed_zero' },
        });
        await Membership.updateOne({ displayName: 'Peer' }, { $set: { startDate: new Date('2026-05-02'), endDate: new Date('2026-05-02') } });
        await Membership.updateOne({ displayName: 'Admin' }, { $set: { endDate: new Date('2026-05-02') } });
        const draft = await buildStatementDraft({ groupId, month: may });
        const adminItem = draft.items.find(i => i.displayName === 'Admin');
        assert.equal(adminItem.openingCredit, 800, 'April closing credit becomes May opening credit');
    });

    test('a finalize with a stale expected revision is rejected (409)', async () => {
        const { admin } = await seed();
        const april = await withTransaction(session => finalizeStatement({ groupId, month, userId: admin._id, session }));
        assert.ok(april);
        // a correction attempt that observed a different revision must not overwrite the frozen input set
        await assert.rejects(
            withTransaction(session => finalizeStatement({ groupId, month, userId: admin._id, expectedRevision: 99, reason: 'correction', session })),
            err => err.status === 409
        );
    });
});
