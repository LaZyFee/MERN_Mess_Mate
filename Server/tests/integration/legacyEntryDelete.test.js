import './environment.js';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';

// Disposable integration credentials; never touch real provider secrets.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'testsecret';

const TODAY = '2026-11-15';
const MONTH = '2026-11';

let mongod;
let app;
let owner;      // legacy group admin
let member;     // ordinary group member
let outsider;   // not a member of the group
let groupId;

const tokenFor = (userId) =>
    jwt.sign({ user: { id: String(userId) } }, process.env.JWT_SECRET);

const authHeader = (userId) => ({ 'x-auth-token': tokenFor(userId) });

describe('DELETE /api/meals/entry/:id and /api/expenses/entry/:id (integration)', () => {
    before(async () => {
        mongod = await MongoMemoryServer.create({ instance: { dbName: 'mealmate-entry-delete' } });
        if (mongoose.connection.readyState !== 1) {
            await mongoose.connect(mongod.getUri('mealmate-entry-delete'));
        }
        // Import the app assembly, NOT the local entry point (index.js).
        ({ app } = await import('../../app.js'));
        const User = (await import('../../models/User.js')).default;
        const MessGroup = (await import('../../models/MessGroup.js')).default;

        const hash = (pw) => bcrypt.hash(pw, 4);
        [owner, member, outsider] = await Promise.all([
            User.create({ username: 'owner', email: 'owner@example.com', password: await hash('Passw0rd1') }),
            User.create({ username: 'member', email: 'member@example.com', password: await hash('Passw0rd1') }),
            User.create({ username: 'outsider', email: 'outsider@example.com', password: await hash('Passw0rd1') }),
        ]);

        const group = await MessGroup.create({
            name: 'Test Mess',
            admin: owner._id,
            members: [
                { user: owner._id },
                { user: member._id },
            ],
        });
        groupId = group._id;
    });

    after(async () => {
        await mongoose.disconnect();
        await mongod.stop();
    });

    test('member deletes own meal entry → 200, entry removed', async () => {
        const Meal = (await import('../../models/Meal.js')).default;
        const meal = await Meal.create({
            groupId, userId: member._id,
            date: new Date(`${TODAY}T00:00:00Z`),
            month: MONTH,
            breakfast: { state: 'consumed', portionSubunits: 1000, actorId: member._id, source: 'member' },
        });

        const res = await request(app)
            .delete(`/api/meals/entry/${meal._id}`)
            .set(authHeader(member._id));
        assert.strictEqual(res.status, 200, JSON.stringify(res.body));
        assert.strictEqual(res.body.msg, 'Meal entry deleted');

        const remaining = await Meal.countDocuments({ _id: meal._id });
        assert.strictEqual(remaining, 0, 'meal entry must be deleted');
    });

    test('group admin deletes other member meal entry → 200', async () => {
        const Meal = (await import('../../models/Meal.js')).default;
        const meal = await Meal.create({
            groupId, userId: member._id,
            date: new Date(`${TODAY}T00:00:00Z`),
            month: MONTH,
        });

        const res = await request(app)
            .delete(`/api/meals/entry/${meal._id}`)
            .set(authHeader(owner._id));
        assert.strictEqual(res.status, 200, JSON.stringify(res.body));
        assert.strictEqual(res.body.msg, 'Meal entry deleted');

        const remaining = await Meal.countDocuments({ _id: meal._id });
        assert.strictEqual(remaining, 0);
    });

    test('non-member cannot delete a meal entry → 403', async () => {
        const Meal = (await import('../../models/Meal.js')).default;
        const meal = await Meal.create({
            groupId, userId: member._id,
            date: new Date(`${TODAY}T00:00:00Z`),
            month: MONTH,
        });

        const res = await request(app)
            .delete(`/api/meals/entry/${meal._id}`)
            .set(authHeader(outsider._id));
        assert.strictEqual(res.status, 403, JSON.stringify(res.body));

        const remaining = await Meal.countDocuments({ _id: meal._id });
        assert.strictEqual(remaining, 1, 'entry must survive');
    });

    test('unknown meal entry → 404 Meal entry not found', async () => {
        const res = await request(app)
            .delete(`/api/meals/entry/${new mongoose.Types.ObjectId()}`)
            .set(authHeader(member._id));
        assert.strictEqual(res.status, 404, JSON.stringify(res.body));
        assert.strictEqual(res.body.msg, 'Meal entry not found');
    });

    test('member deletes own expense entry → 200, entry removed', async () => {
        const Expense = (await import('../../models/Expense.js')).default;
        const expense = await Expense.create({
            groupId, createdBy: member._id, userId: member._id,
            date: new Date(`${TODAY}T00:00:00Z`),
            amount: 500,
            costPeriod: MONTH,
            month: MONTH,
            description: 'test expense',
        });

        const res = await request(app)
            .delete(`/api/expenses/entry/${expense._id}`)
            .set(authHeader(member._id));
        assert.strictEqual(res.status, 200, JSON.stringify(res.body));
        assert.strictEqual(res.body.msg, 'Expense deleted');

        const remaining = await Expense.countDocuments({ _id: expense._id });
        assert.strictEqual(remaining, 0, 'expense entry must be deleted');
    });
});
