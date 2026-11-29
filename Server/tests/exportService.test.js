import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { computeLegacyTotals, formatRate } from '../services/exportService.js';

const u1 = 'u1';
const u2 = 'u2';
const members = [{ id: u1, user: 'Rahim' }, { id: u2, user: 'Karim' }];

describe('Export service totals (S3.7)', () => {
    test('aggregates per-member meals and costs as integers', () => {
        const sheet = computeLegacyTotals(members, {
            entries: [
                { date: '2026-01-01', meals: [{ userId: u1, count: 3 }, { userId: u2, count: 2 }], costs: [{ userId: u1, amount: 5000 }] },
                { date: '2026-01-02', meals: [{ userId: u1, count: 1 }], costs: [{ userId: u2, amount: 3000 }] },
            ],
            extras: [{ amount: 1000 }],
        });
        assert.equal(sheet.totalMeals, 6);
        assert.equal(sheet.totalBazar, 9000);
        assert.equal(sheet.summaries.find(s => s.user === 'Rahim').meals, 4);
        assert.equal(sheet.summaries.find(s => s.user === 'Karim').costs, 3000);
    });

    test('meal cost and balance are exact integer poisha, summing to zero', () => {
        const sheet = computeLegacyTotals(members, {
            entries: [
                { meals: [{ userId: u1, count: 1 }, { userId: u2, count: 2 }], costs: [{ userId: u1, amount: 1001 }] },
            ],
        });
        assert.equal(sheet.mealRate, 1001 / 3);
        for (const s of sheet.summaries) {
            assert.ok(Number.isInteger(s.mealCost), `${s.user} mealCost integer`);
            assert.ok(Number.isInteger(s.balance), `${s.user} balance integer`);
            assert.equal(s.balance, s.costs - s.mealCost);
        }
        assert.equal(sheet.summaries.reduce((a, s) => a + s.mealCost, 0), 1001);
        assert.equal(sheet.summaries.reduce((a, s) => a + s.balance, 0), 0);
    });

    test('empty sheet yields zero rate and no NaN', () => {
        const sheet = computeLegacyTotals(members, { entries: [], extras: [] });
        assert.equal(sheet.totalMeals, 0);
        assert.equal(sheet.mealRate, 0);
        assert.equal(sheet.summaries.every(s => s.mealCost === 0 && s.balance === 0), true);
    });

    test('unknown member ids are ignored, never crash', () => {
        const sheet = computeLegacyTotals(members, {
            entries: [{ meals: [{ userId: 'ghost', count: 5 }], costs: [{ userId: 'ghost', amount: 999 }] }],
        });
        assert.equal(sheet.totalMeals, 0);
        assert.equal(sheet.totalBazar, 0);
    });

    test('formatRate renders a two-decimal taka string', () => {
        // mealRate is takas per portion (legacy sheet), so it is rounded to poisha first
        assert.equal(formatRate(1001 / 3), '3.34');
        assert.equal(formatRate(0), '0.00');
    });
});
