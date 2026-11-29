import { test, describe } from 'node:test';
import assert from 'node:assert';
import { createExpenseSchema } from '../validation/schemas.js';

describe('createExpenseSchema payers[] required (S2.1)', async () => {
    test('rejects expense without payers[]', async () => {
        const result = createExpenseSchema.safeParse({
            supplierName: 'Test Supplier',
            date: '2026-01-10',
            lines: [{ categoryId: '000000000000000000000001', amount: 1000 }],
        });
        assert.strictEqual(result.success, false);
        assert.ok(result.error.issues.some(i => i.path.includes('payers')), 'payers[] error must be reported');
    });

    test('accepts expense with payers[]', async () => {
        const result = createExpenseSchema.safeParse({
            supplierName: 'Test Supplier',
            date: '2026-01-10',
            payers: [{ memberId: '000000000000000000000001', amount: 1000 }],
            lines: [{ categoryId: '000000000000000000000001', amount: 1000 }],
        });
        assert.strictEqual(result.success, true);
        assert.strictEqual(result.data.payers.length, 1);
        assert.strictEqual(result.data.payers[0].memberId, '000000000000000000000001');
        assert.strictEqual(result.data.payers[0].amount, 1000);
    });

    test('rejects empty payers[]', async () => {
        const result = createExpenseSchema.safeParse({
            supplierName: 'Test Supplier',
            date: '2026-01-10',
            payers: [],
            lines: [{ categoryId: '000000000000000000000001', amount: 1000 }],
        });
        assert.strictEqual(result.success, false);
        assert.ok(result.error.issues.some(i => i.path.includes('payers')), 'empty payers[] error must be reported');
    });

    test('accepts multiple payers', async () => {
        const result = createExpenseSchema.safeParse({
            supplierName: 'Test Supplier',
            date: '2026-01-10',
            payers: [
                { memberId: '000000000000000000000001', amount: 600 },
                { memberId: '000000000000000000000002', amount: 400 },
            ],
            lines: [{ categoryId: '000000000000000000000001', amount: 1000 }],
        });
        assert.strictEqual(result.success, true);
        assert.strictEqual(result.data.payers.length, 2);
    });
});