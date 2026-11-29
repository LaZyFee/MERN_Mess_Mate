import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert';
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
import crypto from 'crypto';

let mongod;
const groupId = new mongoose.Types.ObjectId();
const month = '2026-01';

async function seed() {
    const admin = await User.create({ email: `a${Date.now()}@e.com`, password: 'x', username: 'a' });
    await MessGroup.create({ _id: groupId, name: 'T', admin: admin._id });
    const cat = await ExpenseCategory.create({ groupId, name: 'G', kind: 'meal', createdBy: admin._id });
    const m1 = await Membership.create({ groupId, user: admin._id, displayName: 'Admin', role: 'owner', startDate: new Date('2026-01-01'), endDate: null });
    const m2 = await Membership.create({ groupId, user: new mongoose.Types.ObjectId(), displayName: 'User2', role: 'member', startDate: new Date('2026-01-01'), endDate: null });
    await User.create({ email: `u2${Date.now()}@e.com`, password: 'x', username: 'u2', _id: m2.user });
    // Every day of the month must have a resolved slot for each member, otherwise
    // the draft (correctly) refuses to freeze the month.
    const meals = [];
    for (let day = 1; day <= 31; day++) {
        for (const userId of [admin._id, m2.user]) {
            meals.push({ groupId, userId, month, date: new Date(Date.UTC(2026, 0, day)), breakfast: { state: 'consumed', portionSubunits: 1000 }, lunch: { state: 'consumed', portionSubunits: 1000 }, snacks: { state: 'consumed', portionSubunits: 0 }, dinner: { state: 'consumed', portionSubunits: 1000 } });
        }
    }
    await Meal.insertMany(meals);
    await Expense.create({ groupId, createdBy: admin._id, date: new Date('2026-01-10'), costPeriod: month, status: 'approved', amount: 3000, payers: [{ memberId: m1._id, amount: 1500 }, { memberId: m2._id, amount: 1500 }], lines: [{ categoryId: cat._id, amount: 3000 }] });
    await MoneyTransaction.create({ groupId, kind: 'contribution', amount: 2000, fromMember: admin._id, toMember: admin._id, submittedBy: admin._id, status: 'confirmed', paidAt: new Date('2026-01-15') });
    await PolicyVersion.create({ groupId, effectiveFrom: '2026-01', version: 1, publishedBy: admin._id, mealWeights: { breakfast: 1000, lunch: 1000, dinner: 1000 } });
    return { admin, m1, m2, cat };
}

describe('Statement frozen inputs (S1.4)', async () => {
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
        await MessGroup.deleteMany({});
        await User.deleteMany({});
    });

    test('buildStatementDraft uses session', async () => {
        await seed();
        let result;
        await withTransaction(async (session) => {
            result = await buildStatementDraft({ groupId, month, session });
        });
        assert.ok(result && Array.isArray(result.items) && result.items.length > 0);
    });

    test('finalizeStatement persists deterministic sourceHash', async () => {
        const { admin } = await seed();
        const s1 = await withTransaction(async (session) => finalizeStatement({ groupId, month, userId: admin._id, session }));
        assert.ok(s1.sourceHash && s1.sourceHash.length === 64);
        // Hash matches the frozen input computation from the draft
        const { buildStatementDraft } = await import('../services/statementService.js');
        const draft = await buildStatementDraft({ groupId, month });
        const expected = crypto.createHash('sha256').update(JSON.stringify({ month, items: draft.items, totalExpenses: draft.totalExpenses })).digest('hex');
        assert.strictEqual(s1.sourceHash, expected);
    });

    test('sourceHash changes when inputs change', async () => {
        const { admin, m1, cat } = await seed();
        const s1 = await withTransaction(async (session) => finalizeStatement({ groupId, month, userId: admin._id, session }));
        await Statement.deleteMany({}); await Period.deleteMany({});
        await Expense.deleteMany({});
        await Expense.create({ groupId, createdBy: admin._id, date: new Date('2026-01-10'), costPeriod: month, status: 'approved', amount: 9999, payers: [{ memberId: m1._id, amount: 9999 }], lines: [{ categoryId: cat._id, amount: 9999 }] });
        const s2 = await withTransaction(async (session) => finalizeStatement({ groupId, month, userId: admin._id, session }));
        assert.notStrictEqual(s2.sourceHash, s1.sourceHash);
    });

    test('sourceHash matches frozen input hash', async () => {
        const { admin } = await seed();
        const stmt = await withTransaction(async (session) => finalizeStatement({ groupId, month, userId: admin._id, session }));
        const { buildStatementDraft } = await import('../services/statementService.js');
        const draft = await buildStatementDraft({ groupId, month });
        const expected = crypto.createHash('sha256').update(JSON.stringify({ month, items: draft.items, totalExpenses: draft.totalExpenses })).digest('hex');
        assert.strictEqual(stmt.sourceHash, expected);
    });
});