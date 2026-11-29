import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import Meal from '../models/Meal.js';

describe('Stats query indexes (S4.6)', () => {
    test('Meal declares a (groupId, month) index', () => {
        const indexes = Meal.schema.indexes().map(([keys]) => keys);
        assert.ok(indexes.some(k => k.groupId === 1 && k.month === 1),
            'expected { groupId: 1, month: 1 } in the Meal index set');
    });

    test('statsController no longer uses $regex for the month window', async () => {
        const src = await fs.readFile('controllers/statsController.js', 'utf8');
        assert.ok(!src.includes('$regex:'), 'month window must use a range, not a regex');
        assert.match(src, /match\.month = \{ \$gte: `\$\{q\.year\}-01`, \$lte: `\$\{q\.year\}-12` \}/);
    });

    test('year range covers every month of the year in string order', () => {
        const year = 2026;
        const range = { $gte: `${year}-01`, $lte: `${year}-12` };
        for (const m of ['01', '06', '12']) {
            const v = `${year}-${m}`;
            assert.ok(v >= range.$gte && v <= range.$lte, `${v} inside the range`);
        }
        assert.ok('2027-01' > range.$lte);
        assert.ok('2025-12' < range.$gte);
    });
});
