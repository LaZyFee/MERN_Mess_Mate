import './environment.js';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import jwt from 'jsonwebtoken';

process.env.ADMIN_EMAILS = 'root@example.com';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'testsecret';

let mongod;
let app;
let owner;
let memberA;
let memberB;
let outsider;
let auditor;
const tokens = {};

const groupId = new mongoose.Types.ObjectId();
const ownerId = new mongoose.Types.ObjectId();
const memberAId = new mongoose.Types.ObjectId();
const memberBId = new mongoose.Types.ObjectId();
const outsiderId = new mongoose.Types.ObjectId();
const auditorId = new mongoose.Types.ObjectId();

const mk = (u) => jwt.sign({ user: { id: String(u._id) } }, process.env.JWT_SECRET, { expiresIn: '1h' });

const authed = (t) => request.agent(app).set('x-auth-token', t);
const H = { 'Content-Type': 'application/json' };

describe('routines (integration)', () => {
    before(async () => {
        mongod = await MongoMemoryServer.create({ instance: { dbName: 'mealmate-b2' } });
        if (mongoose.connection.readyState !== 1) {
            await mongoose.connect(mongod.getUri('mealmate-b2'));
        }
        ({ app } = await import('../../app.js'));

        const Membership = (await import('../../models/Membership.js')).default;
        const MessGroup = (await import('../../models/MessGroup.js')).default;
        const User = (await import('../../models/User.js')).default;

        owner = await User.create({
            _id: ownerId, username: 'owner', email: 'owner@example.com', password: 'Passw0rd1',
        });
        memberA = await User.create({
            _id: memberAId, username: 'memberA', email: 'a@example.com', password: 'Passw0rd1',
        });
        memberB = await User.create({
            _id: memberBId, username: 'memberB', email: 'b@example.com', password: 'Passw0rd1',
        });
        outsider = await User.create({
            _id: outsiderId, username: 'outsider', email: 'out@example.com', password: 'Passw0rd1',
        });
        auditor = await User.create({
            _id: auditorId, username: 'auditor', email: 'aud@example.com', password: 'Passw0rd1',
        });

        const group = await MessGroup.create({
            _id: groupId, name: 'Test Mess', admin: ownerId,
            members: [{ user: ownerId, role: 'admin' }],
        });

        await Membership.create({
            _id: new mongoose.Types.ObjectId(), groupId, user: ownerId, role: 'owner',
            displayName: 'Resident', startDate: new Date('2020-01-01'), endDate: null,
        });
        await Membership.create({
            _id: new mongoose.Types.ObjectId(), groupId, user: memberAId, role: 'member',
            displayName: 'Resident', startDate: new Date('2020-01-01'), endDate: null,
        });
        await Membership.create({
            _id: new mongoose.Types.ObjectId(), groupId, user: memberBId, role: 'member',
            displayName: 'Resident', startDate: new Date('2020-01-01'), endDate: null,
        });
        await Membership.create({
            _id: new mongoose.Types.ObjectId(), groupId, user: auditorId, role: 'auditor',
            displayName: 'Resident', startDate: new Date('2020-01-01'), endDate: null,
        });

        tokens.owner = mk(owner);
        tokens.memberA = mk(memberA);
        tokens.memberB = mk(memberB);
        tokens.outsider = mk(outsider);
        tokens.auditor = mk(auditor);
    });
    after(async () => {
        await mongoose.disconnect();
        await mongod?.stop();
    });
    describe('rosters', () => {
        let rosterId;

        test('owner creates a draft roster', async () => {
            const res = await authed(tokens.owner)
                .post(`/api/routines/groups/${groupId}/rosters`)
                .send({ title: 'Bazar Roster', type: 'bazar', rotation: { mode: 'round_robin' } });
            assert.strictEqual(res.status, 201, JSON.stringify(res.body));
            rosterId = res.body.roster._id;
        });

        test('plain member cannot create a roster', async () => {
            const res = await authed(tokens.memberA)
                .post(`/api/routines/groups/${groupId}/rosters`)
                .send({ title: 'B', type: 'bazar', rotation: { mode: 'round_robin' } });
            assert.strictEqual(res.status, 403);
        });

        test('outsider cannot read rosters', async () => {
            const res = await authed(tokens.outsider)
                .get(`/api/routines/groups/${groupId}/rosters`);
            assert.strictEqual(res.status, 403);
        });

        test('owner publishes roster (generates assignments)', async () => {
            const res = await authed(tokens.owner)
                .post(`/api/routines/groups/${groupId}/rosters/${rosterId}/publish`)
                .send({ horizonDays: 7, taskKeys: ['bazar'] });
            assert.strictEqual(res.status, 200, JSON.stringify(res.body));
            assert.ok(res.body.state === 'published');
        });

        test('re-publish is a no-op', async () => {
            const res = await authed(tokens.owner)
                .post(`/api/routines/groups/${groupId}/rosters/${rosterId}/publish`)
                .send({ horizonDays: 7 });
            assert.strictEqual(res.status, 409, JSON.stringify(res.body));
        });

        test('listing duties shows generated assignments', async () => {
            const res = await authed(tokens.owner)
                .get(`/api/routines/groups/${groupId}/duties`);
            assert.strictEqual(res.status, 200);
            assert.ok(Array.isArray(res.body.duties));
            assert.ok(res.body.duties.length > 0);
        });

        test('board/today returns today\'s duties and notes', async () => {
            const res = await authed(tokens.owner)
                .get(`/api/routines/groups/${groupId}/board/today`);
            assert.strictEqual(res.status, 200);
            assert.ok('duties' in res.body);
            assert.ok('pinnedNotes' in res.body);
            assert.ok('activeHandovers' in res.body);
        });
    });

    describe('notes and tasks', () => {
        let noteId;
        let taskId;

        test('member creates a note with tasks', async () => {
            const res = await authed(tokens.memberA)
                .post(`/api/routines/groups/${groupId}/notes`)
                .send({
                    title: 'Handover note',
                    body: 'Please clean the kitchen',
                    kind: 'handover',
                    audience: { type: 'all' },
                    tasks: [
                        { text: 'Wash dishes', status: 'open' },
                        { text: 'Mop floor', status: 'open' },
                    ],
                });
            assert.strictEqual(res.status, 201, JSON.stringify(res.body));
            noteId = res.body.note._id;
            taskId = res.body.note.tasks[0]._id;
        });

        test('member claims a task', async () => {
            const res = await authed(tokens.memberA)
                .post(`/api/routines/groups/${groupId}/notes/${noteId}/tasks/${taskId}/claim`);
            assert.ok([200, 409].includes(res.status), JSON.stringify(res.body));
        });

        test('second member claiming same task gets 409', async () => {
            const res = await authed(tokens.memberB)
                .post(`/api/routines/groups/${groupId}/notes/${noteId}/tasks/${taskId}/claim`);
            assert.strictEqual(res.status, 409, JSON.stringify(res.body));
            assert.strictEqual(res.body.code, 'TASK_ALREADY_CLAIMED');
        });

        test('4th pinned note -> PIN_LIMIT', async () => {
            const res1 = await authed(tokens.memberA)
                .post(`/api/routines/groups/${groupId}/notes`)
                .send({ title: 'Pinned 1', body: 'x', pinned: true });
            assert.strictEqual(res1.status, 201);
            const res2 = await authed(tokens.memberA)
                .post(`/api/routines/groups/${groupId}/notes`)
                .send({ title: 'Pinned 2', body: 'x', pinned: true });
            assert.strictEqual(res2.status, 201);
            const res3 = await authed(tokens.memberA)
                .post(`/api/routines/groups/${groupId}/notes`)
                .send({ title: 'Pinned 3', body: 'x', pinned: true });
            assert.strictEqual(res3.status, 201);
            const res4 = await authed(tokens.memberA)
                .post(`/api/routines/groups/${groupId}/notes`)
                .send({ title: 'Pinned 4', body: 'x', pinned: true });
            assert.strictEqual(res4.status, 409, JSON.stringify(res4.body));
            assert.strictEqual(res4.body.code, 'PIN_LIMIT');
        });
    });

    describe('auditor read-only', () => {
        test('auditor gets 403 on note creation', async () => {
            const res = await authed(tokens.auditor)
                .post(`/api/routines/groups/${groupId}/notes`)
                .send({ title: 'x', body: 'y' });
            assert.strictEqual(res.status, 403);
        });

        test('auditor can read duties', async () => {
            const res = await authed(tokens.auditor)
                .get(`/api/routines/groups/${groupId}/duties`);
            assert.strictEqual(res.status, 200);
        });
    });
});