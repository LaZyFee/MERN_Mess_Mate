import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    normalizeHeader, parsePoisha, parseDate, mapRows, diffAgainstExisting, previewHash,
} from '../services/expenseImportRules.js';
import { parseCsv } from '../services/expenseImportFile.js';

// Pure Excel/CSV expense-import rules (S5.7)

const categoriesByName = new Map([
    ['bazar', { _id: 'cat-bazar', splitMode: 'meal_units' }],
    ['rent', { _id: 'cat-rent', splitMode: 'equal_all' }],
]);
const memberByLabel = new Map([['rahim', 'mem-rahim'], ['karim', 'mem-karim']]);

describe('Expense import (S5.7)', () => {
    test('headers fold spelling and punctuation', () => {
        assert.equal(normalizeHeader('Supplier Name'), 'suppliername');
        assert.equal(normalizeHeader('Receipt Ref.'), 'receiptref');
        assert.equal(normalizeHeader('  Amount '), 'amount');
    });

    test('poisha parsing is integer-exact and rejects junk', () => {
        assert.equal(parsePoisha('1,250.50'), 125050);
        assert.equal(parsePoisha('৳1250.5'), 125050);
        assert.equal(parsePoisha(125050), 125050);
        assert.equal(parsePoisha(1250.5), 125050);
        assert.equal(parsePoisha(''), null);
        assert.equal(parsePoisha('abc'), null);
        assert.equal(parsePoisha('12.345'), null, 'three decimals is ambiguous → reject');
    });

    test('dates accept ISO, dd/mm/yyyy and Excel serials', () => {
        assert.equal(parseDate('2026-02-09'), '2026-02-09');
        assert.equal(parseDate('09/02/2026'), '2026-02-09');
        assert.equal(parseDate(46062), '2026-02-09'); // Excel serial for 2026-02-09
        assert.equal(parseDate('31/02/2026'), null, 'impossible date');
        assert.equal(parseDate('nope'), null);
    });

    test('mapRows builds draft expense payloads and reports field errors', () => {
        const rows = [
            { date: '2026-02-09', supplier: 'Karwan Bazar', category: 'Bazar', amount: '1,250.50', paidBy: 'Rahim', receiptRef: 'INV-1' },
            { date: 'bad', supplier: 'X', category: 'Bazar', amount: '100' },
            { date: '2026-02-10', supplier: 'Y', category: 'Unknown', amount: '100' },
            { date: '2026-02-10', supplier: 'Z', category: 'Rent', amount: '-5' },
            { date: '2026-02-11', supplier: 'Q', category: 'Rent', amount: '900', paidBy: 'Nobody' },
        ];
        const { drafts, errors, stats } = mapRows({ rows, categoriesByName, memberByLabel });
        assert.equal(drafts.length, 1);
        assert.equal(errors.length, 4);
        assert.deepEqual(errors.map(e => e.field), ['date', 'category', 'amount', 'paidBy']);

        const p = drafts[0].payload;
        assert.equal(p.date, '2026-02-09');
        assert.equal(p.costPeriod, '2026-02');
        assert.equal(p.lines[0].amount, 125050);
        assert.equal(p.lines[0].categoryId, 'cat-bazar');
        assert.equal(p.lines[0].splitMode, 'meal_units');
        assert.equal(p.payers[0].memberId, 'mem-rahim');
        assert.equal(p.payers[0].amount, 125050);
        assert.equal(p.receiptReference, 'INV-1');
        assert.equal(stats.totalPoisha, 125050);
        assert.deepEqual(stats.months, ['2026-02']);
    });

    test('identical rows inside one file are rejected as duplicates', () => {
        const rows = [
            { date: '2026-02-09', supplier: 'Bazar', category: 'Bazar', amount: '500' },
            { date: '2026-02-09', supplier: 'Bazar', category: 'Bazar', amount: '500' },
        ];
        const { drafts, errors } = mapRows({ rows, categoriesByName, memberByLabel });
        assert.equal(drafts.length, 1);
        assert.equal(errors[0].field, 'duplicate');
        assert.match(errors[0].msg, /row 2/);
    });

    test('unknown category falls back to the default only when the cell is blank', () => {
        const blank = mapRows({ rows: [{ date: '2026-02-09', amount: '100', supplier: 'S' }], categoriesByName, defaultCategoryId: 'cat-rent' });
        assert.equal(blank.drafts.length, 1);
        assert.equal(blank.drafts[0].payload.lines[0].categoryId, 'cat-rent');

        const wrong = mapRows({ rows: [{ date: '2026-02-09', amount: '100', category: 'Nope' }], categoriesByName, defaultCategoryId: 'cat-rent' });
        assert.equal(wrong.drafts.length, 0, 'a wrong category is an error, not a silent fallback');
    });

    test('dry-run diff marks already-existing expenses as duplicates', () => {
        const { drafts } = mapRows({
            rows: [
                { date: '2026-02-09', supplier: 'Bazar', category: 'Bazar', amount: '500', receiptRef: 'A1' },
                { date: '2026-02-10', supplier: 'Bazar', category: 'Bazar', amount: '600', receiptRef: 'A2' },
            ],
            categoriesByName, memberByLabel,
        });
        const existing = [{ date: new Date('2026-02-09T00:00:00.000Z'), amount: 50000, supplierName: 'bazar', receiptReference: 'a1' }];
        const diff = diffAgainstExisting(drafts, existing);
        assert.equal(diff.toCreateCount, 1);
        assert.equal(diff.duplicates.length, 1);
        assert.equal(diff.toCreate[0].payload.lines[0].amount, 60000);
    });

    test('preview hash is order-independent but content-sensitive', () => {
        const a = [{ _fingerprint: 'x' }, { _fingerprint: 'y' }];
        assert.equal(previewHash(a), previewHash([{ _fingerprint: 'y' }, { _fingerprint: 'x' }]));
        assert.notEqual(previewHash(a), previewHash([{ _fingerprint: 'x' }, { _fingerprint: 'z' }]));
    });

    test('csv reader handles quotes, embedded commas and CRLF', () => {
        const csv = 'Date,Supplier,Category,Amount\r\n2026-02-09,"Karwan, Bazar",Bazar,"1,250.50"\r\n2026-02-10,"He said ""hi""",Rent,900\r\n';
        const rows = parseCsv(csv);
        assert.equal(rows.length, 2);
        assert.equal(rows[0].supplier, 'Karwan, Bazar');
        assert.equal(rows[0].amount, '1,250.50');
        assert.equal(rows[1].supplier, 'He said "hi"');
    });
});
