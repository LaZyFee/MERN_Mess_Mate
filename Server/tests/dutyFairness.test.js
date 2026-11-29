import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_TASK_WEIGHTS, taskWeight, weightedUnits, giniCoefficient, buildFairnessBoard, ratioLevel,
} from '../services/dutyFairnessRules.js';

// Pure weighted duty-fairness rules (S5.4)

describe('Duty fairness (S5.4)', () => {
    test('task weights match exact keys, prefixes and the default', () => {
        assert.equal(taskWeight('bazar'), 3);
        assert.equal(taskWeight('cooking'), 3);
        assert.equal(taskWeight('cooking:lunch'), 3);
        assert.equal(taskWeight('cleaning:kitchen'), 1);
        assert.equal(taskWeight('cleaning:bathroom'), 2);
        assert.equal(taskWeight('cleaning'), 1);
        assert.equal(taskWeight('unknown-task'), DEFAULT_TASK_WEIGHTS.default);
        assert.equal(taskWeight('', DEFAULT_TASK_WEIGHTS), 1);
        assert.equal(taskWeight('Bazar'), 3, 'case-insensitive');
    });

    test('only done duties earn units', () => {
        const units = weightedUnits([
            { taskKey: 'bazar', status: 'done' },          // 3
            { taskKey: 'cleaning:kitchen', status: 'done' }, // 1
            { taskKey: 'cooking', status: 'missed' },       // 0
            { taskKey: 'bazar', status: 'scheduled' },      // 0
            { taskKey: 'cleaning:bathroom', status: 'done' }, // 2
        ]);
        assert.equal(units, 6);
    });

    test('gini is 0 for equal loads and grows as the spread widens', () => {
        assert.equal(giniCoefficient([]), 0);
        assert.equal(giniCoefficient([0, 0, 0]), 0, 'nobody did anything');
        assert.ok(giniCoefficient([5, 5, 5]) < 0.0001, 'identical loads are perfectly equal');
        assert.ok(giniCoefficient([10, 0, 0]) > 0.6, 'one member carries everything');
        assert.ok(giniCoefficient([6, 6, 0]) > giniCoefficient([6, 3, 3]));
        assert.ok(giniCoefficient([1, 2, 3]) <= 1);
    });

    test('board computes weighted share against the equal split', () => {
        const members = [
            { membershipId: 'a', displayName: 'A', role: 'member' },
            { membershipId: 'b', displayName: 'B', role: 'member' },
        ];
        const duties = [
            { membershipId: 'a', taskKey: 'bazar', status: 'done' },        // 3
            { membershipId: 'a', taskKey: 'cleaning:kitchen', status: 'done' }, // 1
            { membershipId: 'b', taskKey: 'cooking', status: 'done' },       // 3
            { membershipId: 'b', taskKey: 'cleaning', status: 'missed' },    // 0
        ];
        const result = buildFairnessBoard({ members, duties });
        assert.equal(result.totalUnits, 7);
        const byId = Object.fromEntries(result.rows.map(r => [String(r.membershipId), r]));
        assert.equal(byId.a.weightedUnits, 4);
        assert.equal(byId.b.weightedUnits, 3);
        assert.equal(byId.a.sharePct, 57.1);
        assert.equal(byId.b.sharePct, 42.9);
        assert.equal(byId.a.fairSharePct, 50);
        assert.equal(byId.a.balance, 7.1);
        assert.equal(byId.b.balance, -7.1);
        assert.equal(result.fairness.mostLoaded, 'A');
        assert.equal(result.fairness.leastLoaded, 'B');
        assert.equal(result.fairness.level, 'balanced');
    });

    test('no completed duties means zero shares and a neutral gini', () => {
        const result = buildFairnessBoard({
            members: [{ membershipId: 'a', displayName: 'A', role: 'member' }],
            duties: [{ membershipId: 'a', taskKey: 'bazar', status: 'scheduled' }],
        });
        assert.equal(result.totalUnits, 0);
        assert.equal(result.rows[0].sharePct, 0);
        assert.equal(result.rows[0].fairSharePct, 100);
        assert.equal(result.rows[0].balance, -100);
        assert.equal(result.fairness.gini, 0);
    });

    test('duties from departed memberships are ignored', () => {
        const result = buildFairnessBoard({
            members: [{ membershipId: 'a', displayName: 'A', role: 'member' }],
            duties: [
                { membershipId: 'a', taskKey: 'bazar', status: 'done' },
                { membershipId: 'gone', taskKey: 'bazar', status: 'done' },
            ],
        });
        assert.equal(result.totalUnits, 3);
        assert.equal(result.rows[0].sharePct, 100);
    });

    test('level thresholds', () => {
        assert.equal(ratioLevel(0.05), 'balanced');
        assert.equal(ratioLevel(0.2), 'slightly_uneven');
        assert.equal(ratioLevel(0.3), 'uneven');
        assert.equal(ratioLevel(0.6), 'very_uneven');
    });
});
