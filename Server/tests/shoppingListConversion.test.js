import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import ShoppingList from '../models/ShoppingList.js';
import Expense from '../models/Expense.js';
import ExpenseCategory from '../models/ExpenseCategory.js';
import IdempotencyRecord from '../models/IdempotencyRecord.js';
import User from '../models/User.js';
import MessGroup from '../models/MessGroup.js';


let mongod;
let groupId;
let actorId;

describe('Shopping list → expense conversion (S1.8)', async () => {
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
        await ShoppingList.deleteMany({});
        await Expense.deleteMany({});
        await ExpenseCategory.deleteMany({});
        await IdempotencyRecord.deleteMany({});
        await User.deleteMany({});
        await MessGroup.deleteMany({});
    });

    async function seed() {
        await User.create({ _id: actorId, email: `a${Date.now()}@e.com`, password: 'x', username: 'a' });
        await MessGroup.create({ _id: groupId, name: 'T', admin: actorId });
        const cat = await ExpenseCategory.create({ groupId, name: 'Bazar', kind: 'meal', createdBy: actorId, isFoodPool: true });
        const list = await ShoppingList.create({
            groupId, title: 'Bazar List', createdBy: actorId, status: 'open',
            items: [
                { name: 'Rice', estimatedPricePoisha: 1000, addedBy: actorId, addedByName: 'Admin', checked: true, checkedBy: actorId, checkedAt: new Date() },
                { name: 'Dal', estimatedPricePoisha: 500, addedBy: actorId, addedByName: 'Admin', checked: true, checkedBy: actorId, checkedAt: new Date() },
                { name: 'Oil', estimatedPricePoisha: 0, addedBy: actorId, addedByName: 'Admin', checked: false },
            ],
        });
        return { list, cat };
    }

    function makeMockReq(headerVal) {
        return {
            params: { groupId },
            user: { id: actorId },
            body: {},
            header: (name) => headerVal !== undefined && name === 'Idempotency-Key' ? headerVal : undefined,
            app: { get: () => null },
        };
    }

    function makeMockRes() {
        let statusCode;
        let jsonBody;
        const res = {
            status: (code) => { statusCode = code; return res; },
            json: (body) => { jsonBody = body; return res; },
            get statusCode() { return statusCode; },
            get body() { return jsonBody; },
        };
        return res;
    }

    test('toExpense converts checked items, closes list', async () => {
        const { list } = await seed();
        const { toExpense } = await import('../controllers/shoppingListController.js');
        const req = makeMockReq(null);
        const res = makeMockRes();
        await toExpense(req, res, () => { });

        const closedList = await ShoppingList.findById(list._id);
        assert.strictEqual(closedList.status, 'closed');
        assert.ok(closedList.expenseDraftId, 'expenseDraftId set');
        assert.ok(closedList.closedAt, 'closedAt set');
        assert.strictEqual(String(closedList.closedBy), String(actorId));

        const expense = await Expense.findById(closedList.expenseDraftId);
        assert.ok(expense, 'expense created');
        assert.strictEqual(expense.amount, 1500, 'total = 1000 + 500');
        assert.strictEqual(expense.lines.length, 2, 'only checked items');

        const idem = await IdempotencyRecord.findOne({ groupId, actorId, operation: 'shoppingList.toExpense' });
        assert.ok(!idem, 'no idempotency record without key');
    });

    test('idempotency key creates record and caches result', async () => {
        const { list } = await seed();
        const key = 'idem-key-1';
        const { toExpense } = await import('../controllers/shoppingListController.js');

        const req1 = makeMockReq(key);
        const res1 = makeMockRes();
        await toExpense(req1, res1, () => { });

        const idem = await IdempotencyRecord.findOne({ groupId, actorId, operation: 'shoppingList.toExpense', sourceId: key });
        assert.ok(idem, 'idempotency record with sourceId exists');
        assert.ok(idem.resultBody, 'resultBody cached');
        assert.strictEqual(idem.resultType, 201, 'resultType is 201');
        assert.ok(idem.resultBody, 'resultBody cached');
        assert.strictEqual(idem.resultType, 201, 'resultType is 201');
    });

    test('no idempotency key still works', async () => {
        const { list } = await seed();
        const { toExpense } = await import('../controllers/shoppingListController.js');
        const req = makeMockReq(null);
        const res = makeMockRes();
        await toExpense(req, res, () => { });

        const closedList = await ShoppingList.findById(list._id);
        assert.strictEqual(closedList.status, 'closed');
        const idemCount = await IdempotencyRecord.countDocuments({ groupId, actorId, operation: 'shoppingList.toExpense' });
        assert.strictEqual(idemCount, 0, 'no idempotency record without key');
    });

    test('no checked items returns 422', async () => {
        await User.create({ _id: actorId, email: `a${Date.now()}@e.com`, password: 'x', username: 'a' });
        await MessGroup.create({ _id: groupId, name: 'T', admin: actorId });
        await ExpenseCategory.create({ groupId, name: 'Bazar', kind: 'meal', createdBy: actorId, isFoodPool: true });
        const list = await ShoppingList.create({
            groupId, title: 'Bazar List', createdBy: actorId, status: 'open',
            items: [
                { name: 'Rice', estimatedPricePoisha: 1000, addedBy: actorId, addedByName: 'Admin', checked: false },
            ],
        });
        const { toExpense } = await import('../controllers/shoppingListController.js');
        const req = makeMockReq(null);
        const res = makeMockRes();
        await toExpense(req, res, () => { });

        assert.strictEqual(res.statusCode, 422);
        assert.strictEqual(res.body.msg, 'No checked items to convert');

        const unchangedList = await ShoppingList.findById(list._id);
        assert.strictEqual(unchangedList.status, 'open', 'list still open on validation failure');
    });
});