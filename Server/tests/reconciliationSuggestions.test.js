import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    expenseSuggestions, transactionSuggestions, rankSuggestions, summarizeSuggestions,
} from '../services/reconciliationSuggestionRules.js';

// Pure reconciliation suggestion rules (S5.5)

const NOW = new Date('2026-03-10T12:00:00.000Z');

describe('Reconciliation suggestions (S5.5)', () => {
    test('a fully paid expense with a receipt produces nothing', () => {
        const out = expenseSuggestions(
            { _id: 'e1', amount: 5000, paidTotal: 5000, isPayable: true, receiptUrl: '/api/attachments/groups/g/a1' },
            { hasReceiptAttachment: false, today: NOW }
        );
        assert.deepEqual(out, []);
    });

    test('underpaid payable expenses are flagged by severity', () => {
        const none = expenseSuggestions({ _id: 'e2', amount: 5000, paidTotal: 0, isPayable: true }, { hasReceiptAttachment: true, today: NOW });
        assert.equal(none.length, 1);
        assert.equal(none[0].kind, 'underpaid_expense');
        assert.equal(none[0].severity, 'high');
        assert.equal(none[0].amountPoisha, 5000);

        const partial = expenseSuggestions({ _id: 'e3', amount: 5000, paidTotal: 2000, isPayable: true }, { hasReceiptAttachment: true, today: NOW });
        assert.equal(partial[0].severity, 'medium');
        assert.equal(partial[0].amountPoisha, 3000);
    });

    test('missing receipt fires for an expense with neither URL nor attachment', () => {
        const out = expenseSuggestions({ _id: 'e4', amount: 1200, paidTotal: 1200, isPayable: false, receiptUrl: '' }, { hasReceiptAttachment: false, today: NOW });
        assert.equal(out.length, 1);
        assert.equal(out[0].kind, 'missing_receipt');
        assert.equal(out[0].severity, 'low');

        const withRow = expenseSuggestions({ _id: 'e5', amount: 1200, receiptUrl: '' }, { hasReceiptAttachment: true, today: NOW });
        assert.deepEqual(withRow, []);
    });

    test('an expense can trigger both underpaid and missing receipt', () => {
        const out = expenseSuggestions({ _id: 'e6', amount: 9000, paidTotal: 1000, isPayable: true, receiptUrl: '' }, { hasReceiptAttachment: false, today: NOW });
        assert.deepEqual(out.map(s => s.kind).sort(), ['missing_receipt', 'underpaid_expense']);
    });

    test('unconfirmed transactions only after the stale window', () => {
        const fresh = transactionSuggestions({ _id: 't1', kind: 'contribution', status: 'submitted', amount: 1000, createdAt: new Date(NOW.getTime() - 2 * 3_600_000) }, { now: NOW });
        assert.deepEqual(fresh, []);

        const stale = transactionSuggestions({ _id: 't2', kind: 'member_settlement', status: 'submitted', amount: 3000, createdAt: new Date(NOW.getTime() - 72 * 3_600_000) }, { now: NOW });
        assert.equal(stale.length, 1);
        assert.equal(stale[0].kind, 'unconfirmed_transaction');
        assert.equal(stale[0].severity, 'medium');
        assert.match(stale[0].title, /member settlement/);

        const week = transactionSuggestions({ _id: 't3', kind: 'payout', status: 'submitted', amount: 8000, createdAt: new Date(NOW.getTime() - 9 * 24 * 3_600_000) }, { now: NOW });
        assert.equal(week[0].severity, 'high');

        const confirmed = transactionSuggestions({ _id: 't4', status: 'confirmed', amount: 1, createdAt: new Date(0) }, { now: NOW });
        assert.deepEqual(confirmed, []);
    });

    test('ranking puts severity first, then amount', () => {
        const ranked = rankSuggestions([
            { kind: 'missing_receipt', severity: 'low', amountPoisha: 9999 },
            { kind: 'underpaid_expense', severity: 'medium', amountPoisha: 100 },
            { kind: 'underpaid_expense', severity: 'medium', amountPoisha: 500 },
            { kind: 'unconfirmed_transaction', severity: 'high', amountPoisha: 50 },
        ]);
        assert.deepEqual(ranked.map(s => s.amountPoisha), [50, 500, 100, 9999]);
    });

    test('summary counts kinds, severities and at-risk money', () => {
        const summary = summarizeSuggestions([
            { kind: 'unconfirmed_transaction', severity: 'high', amountPoisha: 1000 },
            { kind: 'underpaid_expense', severity: 'medium', amountPoisha: 2000 },
            { kind: 'missing_receipt', severity: 'low', amountPoisha: 3000 },
        ]);
        assert.equal(summary.total, 3);
        assert.equal(summary.byKind.unconfirmed_transaction, 1);
        assert.equal(summary.byKind.underpaid_expense, 1);
        assert.equal(summary.byKind.missing_receipt, 1);
        assert.equal(summary.bySeverity.high, 1);
        assert.equal(summary.atRiskPoisha, 3000, 'missing receipts are not money at risk');
    });
});
