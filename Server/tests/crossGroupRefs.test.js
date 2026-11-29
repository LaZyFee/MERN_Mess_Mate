import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Membership from '../models/Membership.js';
import ExpenseCategory from '../models/ExpenseCategory.js';
import FundAccount from '../models/FundAccount.js';
import { resolveGroupRefs } from '../services/crossGroupRefs.js';

let mongod;
const groupA = new mongoose.Types.ObjectId();
const groupB = new mongoose.Types.ObjectId();
const owner = new mongoose.Types.ObjectId();
let membershipA;
let membershipB;
let categoryA;
let categoryB;
let accountA;
let accountB;

describe('cross-group refs (S2.2)', () => {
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
            Membership.deleteMany({}),
            ExpenseCategory.deleteMany({}),
            FundAccount.deleteMany({}),
        ]);
        membershipA = await Membership.create({
            groupId: groupA, user: owner, displayName: 'A',
            startDate: new Date('2026-01-01'), endDate: null,
        });
        membershipB = await Membership.create({
            groupId: groupB, displayName: 'B',
            startDate: new Date('2026-01-01'), endDate: null,
        });
        categoryA = await ExpenseCategory.create({
            groupId: groupA, name: 'A category', createdBy: owner,
        });
        categoryB = await ExpenseCategory.create({
            groupId: groupB, name: 'B category', createdBy: owner,
        });
        accountA = await FundAccount.create({
            groupId: groupA, name: 'A cash', kind: 'cash', createdBy: owner,
        });
        accountB = await FundAccount.create({
            groupId: groupB, name: 'B cash', kind: 'cash', createdBy: owner,
        });
    });

    test('accepts same-group memberships, categories and accounts', async () => {
        const resolved = await resolveGroupRefs({
            groupId: groupA,
            membershipIds: [membershipA._id],
            categoryIds: [categoryA._id],
            accountIds: [accountA._id],
            effectiveDate: new Date('2026-02-01'),
        });
        assert.equal(resolved.memberships.length, 1);
        assert.equal(resolved.categories.length, 1);
        assert.equal(resolved.accounts.length, 1);
    });

    test('rejects cross-group membership', async () => {
        await assert.rejects(
            resolveGroupRefs({ groupId: groupA, membershipIds: [membershipB._id], effectiveDate: '2026-02-01' }),
            err => err.status === 422 && err.message.includes('membershipId')
        );
    });

    test('rejects cross-group category', async () => {
        await assert.rejects(
            resolveGroupRefs({ groupId: groupA, categoryIds: [categoryB._id], effectiveDate: '2026-02-01' }),
            err => err.status === 422 && err.message.includes('categoryId')
        );
    });

    test('rejects cross-group account', async () => {
        await assert.rejects(
            resolveGroupRefs({ groupId: groupA, accountIds: [accountB._id], effectiveDate: '2026-02-01' }),
            err => err.status === 422 && err.message.includes('accountId')
        );
    });

    test('accepts a membership that overlaps the effective range (mid-month join)', async () => {
        membershipA.startDate = new Date('2026-02-15');
        await membershipA.save();
        const resolved = await resolveGroupRefs({
            groupId: groupA,
            membershipIds: [membershipA._id],
            effectiveDate: new Date('2026-02-01'),
            effectiveRange: { from: new Date('2026-02-01'), to: new Date('2026-03-01') },
        });
        assert.equal(resolved.memberships.length, 1);
    });

    test('rejects membership outside its effective interval', async () => {
        membershipA.startDate = new Date('2026-03-01');
        await membershipA.save();
        await assert.rejects(
            resolveGroupRefs({ groupId: groupA, membershipIds: [membershipA._id], effectiveDate: '2026-02-01' }),
            err => err.status === 422 && err.message.includes('membershipId')
        );
    });
});
