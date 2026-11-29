import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { finalizeStatement } from '../services/statementService.js';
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
const month = '2026-02';

async function seed() {
    const admin = await User.create({ email: `a${Date.now()}@e.com`, password: 'x', username: 'a' });
    await MessGroup.create({ _id: groupId, name: 'T', admin: admin._id });
    const cat = await ExpenseCategory.create({ groupId, name: 'G', kind: 'meal', createdBy: admin._id });
    const m1 = await Membership.create({ groupId, user: admin._id, displayName: 'Admin', role: 'owner', startDate: new Date('2026-01-01'), endDate: null });
    const m2 = await Membership.create({ groupId, user: new mongoose.Types.ObjectId(), displayName: 'User2', role: 'member', startDate: new Date('2026-01-01'), endDate: null });
    await User.create({ email: `u2${Date.now()}@e.com`, password: 'x', username: 'u2', _id: m2.user });
    const meals = [];
    for (let day = 1; day <= 28; day++) {
        for (const userId of [admin._id, m2.user]) {
            meals.push({ groupId, userId, month, date: new Date(Date.UTC(2026, 1, day)), breakfast: { state: 'consumed', portionSubunits: 1000 }, lunch: { state: 'consumed', portionSubunits: 1000 }, snacks: { state: 'consumed', portionSubunits: 0 }, dinner: { state: 'consumed', portionSubunits: 1000 } });
        }
    }
    await Meal.insertMany(meals);
    await Expense.create({ groupId, createdBy: admin._id, date: new Date('2026-02-10'), costPeriod: month, status: 'approved', amount: 3000, payers: [{ memberId: m1._id, amount: 1500 }, { memberId: m2._id, amount: 1500 }], lines: [{ categoryId: cat._id, amount: 3000 }] });
    await MoneyTransaction.create({ groupId, kind: 'contribution', amount: 2000, fromMember: admin._id, toMember: admin._id, submittedBy: admin._id, status: 'confirmed', paidAt: new Date('2026-02-15') });
    await PolicyVersion.create({ groupId, effectiveFrom: '2026-02', version: 1, publishedBy: admin._id, mealWeights: { breakfast: 1000, lunch: 1000, dinner: 1000 } });
    return { admin, m1, m2, cat };
}

describe('Outbox transaction (S1.5)', async () => {
    before(async () => {
        mongod = await MongoMemoryServer.create();
        await mongoose.connect(mongod.getUri());
    });
    after(async () => {
        await mongoose.disconnect();
        await mongod.stop();
    });
    beforeEach(async () => {
        await Statement.deleteMany({});
        await Period.deleteMany({});
        await Expense.deleteMany({});
        await MoneyTransaction.deleteMany({});
        await Meal.deleteMany({});
        await Membership.deleteMany({});
        await ExpenseCategory.deleteMany({});
        await PolicyVersion.deleteMany({});
        await NotificationOutbox.deleteMany({});
        await MessGroup.deleteMany({});
        await User.deleteMany({});
    });

    test('finalizeStatement writes outbox rows inside same transaction', async () => {
        const { admin, m1, m2 } = await seed();
        const statement = await withTransaction(async (session) => {
            return await finalizeStatement({ groupId, month, userId: admin._id, session });
        });
        assert.ok(statement, 'statement created');
        const outbox = await NotificationOutbox.find({ statementId: statement._id });
        assert.strictEqual(outbox.length, 2, 'one outbox row per membership');
        assert.ok(outbox.every(r => r.state === 'pending'), 'all pending');
        assert.ok(outbox.every(r => r.dedupeKey.startsWith(`stmt:${groupId}:${month}:`)), 'dedupeKey format');
    });

    test('dedupeKey unique per statement+member', async () => {
        const { admin } = await seed();
        const statement = await withTransaction(async (session) => {
            return await finalizeStatement({ groupId, month, userId: admin._id, session });
        });
        const outbox = await NotificationOutbox.find({ statementId: statement._id });
        const keys = outbox.map(r => r.dedupeKey);
        assert.strictEqual(new Set(keys).size, keys.length, 'dedupeKeys unique');
    });
});