import { test, describe } from 'node:test';
import assert from 'node:assert';
import {
    visibleNoteAudience,
    claimHandoverTask,
    doneHandoverTask,
} from '../services/routineRules.js';

const membership = (_id, role = 'member') => ({ _id, role });

describe('noteVisibility', () => {
    const allMembers = [membership('a'), membership('b'), membership('c')];

    test('audience type all returns all memberships', () => {
        const note = { audience: { type: 'all' } };
        assert.deepStrictEqual(visibleNoteAudience(note, allMembers), allMembers);
    });

    test('audience type role filters by role', () => {
        const note = { audience: { type: 'role', roles: ['owner', 'manager'] } };
        const members = [membership('a', 'owner'), membership('b', 'member'), membership('c', 'manager')];
        const visible = visibleNoteAudience(note, members);
        assert.strictEqual(visible.length, 2);
        assert.ok(visible.some(m => String(m._id) === 'a'));
        assert.ok(visible.some(m => String(m._id) === 'c'));
    });

    test('audience type members filters by explicit ids', () => {
        const note = { audience: { type: 'members', membershipIds: ['a', 'c'] } };
        const visible = visibleNoteAudience(note, allMembers);
        assert.strictEqual(visible.length, 2);
    });

    test('default audience (undefined) is all', () => {
        const note = {};
        assert.deepStrictEqual(visibleNoteAudience(note, allMembers), allMembers);
    });
});

describe('handover task claim race', () => {
    const note = {
        _id: 'note1',
        tasks: [
            { _id: 't1', text: 'Buy rice', status: 'open' },
            { _id: 't2', text: 'Clean kitchen', status: 'claimed', claimedBy: 'a' },
        ],
    };

    test('claim open task succeeds', () => {
        const result = claimHandoverTask(note, 't1', 'b');
        assert.strictEqual(result.ok, true);
        assert.strictEqual(result.task.status, 'claimed');
        assert.strictEqual(String(result.task.claimedBy), 'b');
    });

    test('claim already-claimed task is rejected (race safe)', () => {
        const result = claimHandoverTask(note, 't2', 'b');
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.code, 'TASK_ALREADY_CLAIMED');
    });

    test('claim non-existent task is rejected', () => {
        const result = claimHandoverTask(note, 't99', 'b');
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.code, 'TASK_NOT_FOUND');
    });

    test('done open task is rejected (must claim first)', () => {
        const result = doneHandoverTask(note, 't1', 'b');
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.code, 'TASK_NOT_CLAIMED');
    });

    test('done claimed task succeeds', () => {
        const result = doneHandoverTask(note, 't2', 'a');
        assert.strictEqual(result.ok, true);
        assert.strictEqual(result.task.status, 'done');
        assert.strictEqual(String(result.task.doneBy), 'a');
    });
});
