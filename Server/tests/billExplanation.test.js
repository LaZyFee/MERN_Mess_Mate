import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildBillExplanation, formatPoisha, toBengaliDigits } from '../services/billExplanationRules.js';

// Pure "Explain my bill" builder (S5.6)

const item = {
    membershipId: 'm1',
    displayName: 'Rahim',
    mealUnits: 62,
    mealCost: 62000,
    otherCost: 15000,
    totalCharge: 77000,
    contributions: 50000,
    personalPayments: 5000,
    settlementsPaid: 0,
    settlementsReceived: 2000,
    payoutsReceived: 0,
    openingCredit: 8000,
    closingCredit: -16000, // owes 160
    status: 'owes',
};

describe('Explain my bill (S5.6)', () => {
    test('poisha formatting groups taka and keeps two decimals in both languages', () => {
        assert.equal(formatPoisha(125050).en, '1,250.50');
        assert.equal(formatPoisha(125050).bn, '১,২৫০.৫০');
        assert.equal(formatPoisha(-5).en, '-0.05');
        assert.equal(formatPoisha(0).en, '0.00');
        assert.equal(formatPoisha(1234567890).en, '12,345,678.90');
        assert.equal(toBengaliDigits('2026-01'), '২০২৬-০১');
    });

    test('owed bill: headline, sections and closing figure', () => {
        const out = buildBillExplanation({ month: '2026-01', item, mealRate: 1000, groupName: 'Mess A' });
        assert.equal(out.status, 'owes');
        assert.match(out.headline, /You owe ৳160\.00/);
        assert.equal(out.summary.closingCreditPoisha, -16000);
        assert.equal(out.summary.closingDisplay.en, '160.00');

        const keys = out.sections.map(s => s.key);
        assert.deepEqual(keys, ['opening', 'charges', 'credits', 'closing']);

        const charges = out.sections.find(s => s.key === 'charges');
        assert.equal(charges.rows.find(r => r.key === 'totalCharge').amountPoisha, 77000);
        assert.ok(charges.rows.some(r => r.key === 'mealRate'), 'meal rate line explains the unit price');

        const credits = out.sections.find(s => s.key === 'credits');
        const creditKeys = credits.rows.map(r => r.key);
        assert.ok(creditKeys.includes('contributions'));
        assert.ok(creditKeys.includes('settlementsReceived'));
        assert.ok(!creditKeys.includes('settlementsPaid'), 'zero-amount rows are dropped');
        assert.equal(credits.rows.find(r => r.key === 'settlementsReceived').sign, -1, 'received settlements reduce credit');

        // Nothing is recomputed: closing row equals the frozen value.
        assert.equal(out.sections.find(s => s.key === 'closing').rows[0].amountPoisha, -16000);
    });

    test('Bengali language prefers Bengali labels and headline', () => {
        const out = buildBillExplanation({ month: '2026-01', item, mealRate: 1000, lang: 'bn' });
        assert.match(out.headline, /আপনি ৳/);
        const closing = out.sections.find(s => s.key === 'closing').rows[0];
        assert.equal(closing.labelBn, 'চূড়ান্ত ব্যালেন্স');
        assert.match(closing.display.bn, /^[০-৯,\.]+$/);
        assert.equal(closing.display.bn, '১৬০.০০');
    });

    test('receives and settled statuses', () => {
        const receives = buildBillExplanation({ month: '2026-01', item: { ...item, closingCredit: 4500 } });
        assert.equal(receives.status, 'receives');
        assert.match(receives.headline, /owes you ৳45\.00/);

        const settled = buildBillExplanation({ month: '2026-01', item: { ...item, closingCredit: 0 } });
        assert.equal(settled.status, 'settled');
        assert.match(settled.headline, /Settled/);
    });

    test('a statement without a meal rate omits the rate row', () => {
        const out = buildBillExplanation({ month: '2026-01', item: { ...item, mealUnits: 0 }, mealRate: null });
        const charges = out.sections.find(s => s.key === 'charges');
        assert.ok(!charges.rows.some(r => r.key === 'mealRate'));
    });

    test('summary paidThisMonth is the sum of credit sources', () => {
        const out = buildBillExplanation({ month: '2026-01', item });
        assert.equal(out.summary.paidThisMonthPoisha, 55000); // 500_00 + 50_00
    });
});
