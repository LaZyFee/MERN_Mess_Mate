import { test, describe } from 'node:test';
import assert from 'node:assert';
import { generateDuties } from '../services/routineRules.js';

const membership = (_id, role = 'member', leftAt = null) => ({
    _id, role, startDate: new Date('2026-01-01'), endDate: null, leftAt,
});

describe('rosterGeneration', () => {
    const roster = {
        rotation: { mode: 'round_robin', memberOrder: null, weeklyTemplate: null, daysOfWeek: null },
        skipWhenAbsent: true,
        weekStartsOn: 6,
        horizonDays: 30,
    };

    test('round-robin cycles A B C A B C A over 7 days', () => {
        const members = [membership('a'), membership('b'), membership('c')];
        const { assignments } = generateDuties({
            roster, activeMemberships: members, startDateStr: '2026-11-07', endDateStr: '2026-11-13',
        });
        const owners = assignments.map(a => String(a.membershipId));
        assert.deepStrictEqual(owners, ['a', 'b', 'c', 'a', 'b', 'c', 'a']);
    });

    test('idempotent: same inputs produce same assignments', () => {
        const members = [membership('a'), membership('b')];
        const r1 = generateDuties({
            roster, activeMemberships: members, startDateStr: '2026-11-07', endDateStr: '2026-11-08',
        });
        const r2 = generateDuties({
            roster, activeMemberships: members, startDateStr: '2026-11-07', endDateStr: '2026-11-08',
        });
        assert.strictEqual(r1.assignments.length, r2.assignments.length);
        assert.strictEqual(r1.assignments.length, 2); // 2 days x 1 taskKey (bazar)
    });

    test('default taskKeys is bazar only', () => {
        const members = [membership('a')];
        const { assignments } = generateDuties({
            roster, activeMemberships: members, startDateStr: '2026-11-07', endDateStr: '2026-11-07',
        });
        assert.strictEqual(assignments.length, 1);
        assert.strictEqual(assignments[0].taskKey, 'bazar');
    });

    test('skipWhenAbsent skips departed member on and after leftAt', () => {
        const members = [membership('a'), membership('b', 'member', new Date('2026-11-09'))];
        const { assignments, skipped } = generateDuties({
            roster, activeMemberships: members, startDateStr: '2026-11-07', endDateStr: '2026-11-10',
        });
        // b should not be assigned on or after leftAt (2026-11-09)
        const bAfterDeparture = assignments.filter(a => String(a.membershipId) === 'b' && a.localDate >= '2026-11-09');
        assert.strictEqual(bAfterDeparture.length, 0);
        // b should be in skipped for days >= leftAt
        const bSkipped = skipped.filter(s => String(s.membershipId) === 'b');
        assert.ok(bSkipped.length > 0);
    });

    test('weekly_template uses template for weekday', () => {
        const tmplRoster = {
            ...roster,
            rotation: { mode: 'weekly_template', memberOrder: null,
                weeklyTemplate: new Map([['sat', ['a']], ['sun', ['b']]]), daysOfWeek: null },
        };
        const members = [membership('a'), membership('b')];
        const { assignments } = generateDuties({
            roster: tmplRoster, activeMemberships: members,
            startDateStr: '2026-11-07', endDateStr: '2026-11-08', // sat, sun
        });
        const sat = assignments.find(a => a.localDate === '2026-11-07');
        const sun = assignments.find(a => a.localDate === '2026-11-08');
        assert.strictEqual(String(sat.membershipId), 'a');
        assert.strictEqual(String(sun.membershipId), 'b');
    });
});
