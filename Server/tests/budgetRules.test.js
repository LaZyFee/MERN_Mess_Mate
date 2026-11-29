import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { computeVariance, actualSpendByCategory } from '../services/budgetRules.js';

describe('Budget variance rules (S5.2)', () => {
    test('on-track, near and over statuses', () => {
        const budgets = [
            { categoryId: 'a', amountPoisha: 10000 },
            { categoryId: 'b', amountPoisha: 10000 },
            { categoryId: 'c', amountPoisha: 10000 },
        ];
        const spent = new Map([['a', 2000], ['b', 8500], ['c', 12000]]);
        const v = computeVariance({ budgets, actualByCategory: spent });
        const byId = Object.fromEntries(v.lines.map(l => [l.categoryId, l]));
        assert.equal(byId.a.status, 'on_track');
        assert.equal(byId.b.status, 'near');
        assert.equal(byId.c.status, 'over');
        assert.equal(byId.c.remainingPoisha, -2000);
        assert.equal(v.overBudget, true);
        assert.equal(v.plannedTotalPoisha, 30000);
        assert.equal(v.actualTotalPoisha, 22500);
        assert.equal(v.usedPctTotal, 75);
    });

    test('a zero budget with any spend is over', () => {
        const v = computeVariance({ budgets: [{ categoryId: null, amountPoisha: 0 }], actualByCategory: new Map([['__total__', 500]]) });
        assert.equal(v.lines[0].status, 'over');
        assert.equal(v.lines[0].usedPct, 100);
    });

    test('no budgets means no variance lines', () => {
        const v = computeVariance({ budgets: [], actualByCategory: new Map([['a', 100]]) });
        assert.deepEqual(v.lines, []);
        assert.equal(v.plannedTotalPoisha, 0);
        assert.equal(v.overBudget, false);
    });

    test('spend is summed per line category and to the grand total', () => {
        const map = actualSpendByCategory([
            { amount: 3000, lines: [{ categoryId: 'x', amount: 1000 }, { categoryId: 'y', amount: 2000 }] },
            { amount: 500, lines: [], categoryId: 'x' },
        ]);
        assert.equal(map.get('x'), 1500);
        assert.equal(map.get('y'), 2000);
        assert.equal(map.get('__total__'), 3500);
    });

    test('uncategorised spend lands in __total__ only', () => {
        const map = actualSpendByCategory([{ amount: 700, lines: [{ categoryId: null, amount: 700 }] }]);
        assert.equal(map.get('__total__'), 700);
        assert.equal(map.has('null'), false);
    });

    test('percentages never divide by zero', () => {
        const v = computeVariance({ budgets: [{ categoryId: 'a', amountPoisha: 0 }], actualByCategory: new Map() });
        assert.equal(v.lines[0].usedPct, 0);
        assert.equal(v.usedPctTotal, 0);
        assert.equal(v.lines[0].status, 'on_track');
    });
});
