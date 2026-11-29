import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    median, quantile, clampDays, costPerPortion, buildBazarForecast, historyWindow,
} from '../services/bazarForecastRules.js';

describe('Bazar forecast rules (S5.1)', () => {
    test('median handles odd, even and empty samples', () => {
        assert.equal(median([]), null);
        assert.equal(median([5]), 5);
        assert.equal(median([3, 1, 2]), 2);
        assert.equal(median([1, 2, 3, 4]), 3, 'even sample → rounded mean of the middle pair');
        assert.equal(median([1, null, 3, undefined]), 2, 'non-numeric ignored');
    });

    test('quantile interpolates linearly', () => {
        assert.equal(quantile([10, 20, 30, 40, 50], 0.25), 20);
        assert.equal(quantile([10, 20, 30, 40, 50], 0.75), 40);
        assert.equal(quantile([7], 0.9), 7);
        assert.equal(quantile([], 0.5), null);
        assert.equal(quantile([0, 100], 0.5), 50);
    });

    test('clampDays bounds the horizon', () => {
        assert.equal(clampDays(undefined), 7);
        assert.equal(clampDays('abc'), 7);
        assert.equal(clampDays(0), 1);
        assert.equal(clampDays(999), 60);
        assert.equal(clampDays('14'), 14);
    });

    test('cost per portion ignores zero-unit samples', () => {
        assert.equal(costPerPortion([{ units: 1000, amount: 5000 }, { units: 0, amount: 999 }]), 5000);
        assert.equal(costPerPortion([]), null);
    });

    test('forecast scales the median price by the forecast portions', () => {
        const headcount = { breakfast: 1000, lunch: 1000, snacks: 0, dinner: 1000 }; // 3 portions/day
        const history = [
            { categoryId: 'rice', name: 'Rice', units: 1000, amount: 6000 },  // 6.00 taka per portion
            { categoryId: 'rice', name: 'Rice', units: 1000, amount: 7000 },  // 7.00
            { categoryId: 'rice', name: 'Rice', units: 1000, amount: 8000 },  // 8.00
            { categoryId: 'veg', name: 'Veg', units: 1000, amount: 3000 },    // 3.00
        ];
        const f = buildBazarForecast({ headcount, history, days: 7 });
        assert.equal(f.days, 7);
        assert.equal(f.dailyUnits, 3000);
        assert.equal(f.totalUnits, 21000);
        const rice = f.categories.find(c => c.categoryId === 'rice');
        assert.equal(rice.pricePerPortionPoisha, 7000);
        assert.equal(rice.expectedPoisha, Math.round(7000 * 21)); // 21 portions
        assert.ok(rice.lowPoisha <= rice.expectedPoisha);
        assert.ok(rice.highPoisha >= rice.expectedPoisha);
        const veg = f.categories.find(c => c.categoryId === 'veg');
        assert.equal(veg.expectedPoisha, Math.round(3000 * 21));
        assert.equal(f.expectedPoisha, rice.expectedPoisha + veg.expectedPoisha);
        assert.equal(f.band.lowPoisha, rice.lowPoisha + veg.lowPoisha);
    });

    test('no history reports insufficient data instead of zero-cost guesses', () => {
        const f = buildBazarForecast({ headcount: { lunch: 1000 }, history: [], days: 7 });
        assert.equal(f.insufficientData, true);
        assert.equal(f.confidence, 'none');
        assert.equal(f.expectedPoisha, 0);
        assert.deepEqual(f.categories, []);
    });

    test('confidence reflects the number of observations', () => {
        const hc = { lunch: 1000 };
        const one = buildBazarForecast({ headcount: hc, history: [{ categoryId: 'a', units: 1000, amount: 1000 }], days: 7 });
        assert.equal(one.confidence, 'low');
        const three = buildBazarForecast({ headcount: hc, history: Array.from({ length: 3 }, () => ({ categoryId: 'a', units: 1000, amount: 1000 })), days: 7 });
        assert.equal(three.confidence, 'medium');
        const seven = buildBazarForecast({ headcount: hc, history: Array.from({ length: 7 }, () => ({ categoryId: 'a', units: 1000, amount: 1000 })), days: 7 });
        assert.equal(seven.confidence, 'high');
    });

    test('zero headcount yields zero expectation without NaN', () => {
        const f = buildBazarForecast({
            headcount: { breakfast: 0, lunch: 0, snacks: 0, dinner: 0 },
            history: [{ categoryId: 'a', units: 1000, amount: 5000 }], days: 7,
        });
        assert.equal(f.expectedPoisha, 0);
        assert.ok(Number.isFinite(f.expectedPoisha));
        assert.equal(f.dailyUnits, 0);
    });

    test('history window is a trailing N days', () => {
        const now = new Date('2026-05-01T00:00:00Z');
        const { from, to, days } = historyWindow({ now, days: 30 });
        assert.equal(days, 30);
        assert.equal(to.toISOString(), now.toISOString());
        assert.equal(from.getTime(), now.getTime() - 30 * 86400_000);
    });
});
