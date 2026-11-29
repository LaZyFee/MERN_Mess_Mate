import { test, describe } from 'node:test';
import assert from 'node:assert';
import { generateDuties, isAbsentOn } from '../services/routineRules.js';

const membership = (_id, leftAt = null) => ({
    _id, role: 'member', startDate: new Date('2026-01-01'), endDate: null, leftAt,
});

describe('departed-member reassignment', () => {
    test('isAbsentOn returns true after leftAt', () => {
        const m = membership('a', new Date('2026-11-05'));
        assert.strictEqual(isAbsentOn(m, '2026-11-04'), false);
        assert.strictEqual(isAbsentOn(m, '2026-11-05'), true);
        assert.strictEqual(isAbsentOn(m, '2026-11-06'), true);
    });

    test('isAbsentOn returns false when leftAt is null', () => {
        const m = membership('a', null);
        assert.strictEqual(isAbsentOn(m, '2026-11-05'), false);
    });

    test('departed member does not get future duties (on/after leftAt)', () => {
        const roster = {
            rotation: { mode: 'round_robin', memberOrder: null, weeklyTemplate: null, daysOfWeek: null },
            skipWhenAbsent: true,
        };
        const members = [membership('a'), membership('b', new Date('2026-11-09'))];
        const { assignments } = generateDuties({
            roster, activeMemberships: members, startDateStr: '2026-11-07', endDateStr: '2026-11-10',
        });
        const bDutiesAfter = assignments.filter(a => String(a.membershipId) === 'b' && a.localDate >= '2026-11-09');
        assert.strictEqual(bDutiesAfter.length, 0, 'Departed member b should have no duties on/after departure');
    });

    test('member who departs after horizon is still assigned', () => {
        const roster = {
            rotation: { mode: 'round_robin', memberOrder: null, weeklyTemplate: null, daysOfWeek: null },
            skipWhenAbsent: true,
        };
        const members = [membership('a'), membership('b', new Date('2026-11-20'))];
        const { assignments } = generateDuties({
            roster, activeMemberships: members, startDateStr: '2026-11-07', endDateStr: '2026-11-08',
        });
        const bDuties = assignments.filter(a => String(a.membershipId) === 'b');
        assert.ok(bDuties.length > 0, 'Member departing after horizon should still get duties');
    });
});
