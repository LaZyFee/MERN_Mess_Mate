import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sumPoisha } from '../utils/money.js';

test('Journal Balance Invariant — Debits must equal Credits', () => {
    // Balanced journal entry
    const validLines = [
        { accountType: 'fund', direction: 'debit', amount: 50000 },
        { accountType: 'member', direction: 'credit', amount: 50000 },
    ];

    const debits = sumPoisha(validLines.filter(l => l.direction === 'debit').map(l => l.amount));
    const credits = sumPoisha(validLines.filter(l => l.direction === 'credit').map(l => l.amount));

    assert.equal(debits, credits, 'Debits must equal credits');
    assert.equal(debits, 50000);

    // Unbalanced journal entry detection
    const unbalancedLines = [
        { accountType: 'fund', direction: 'debit', amount: 50000 },
        { accountType: 'member', direction: 'credit', amount: 49999 },
    ];

    const unbDebits = sumPoisha(unbalancedLines.filter(l => l.direction === 'debit').map(l => l.amount));
    const unbCredits = sumPoisha(unbalancedLines.filter(l => l.direction === 'credit').map(l => l.amount));

    assert.notEqual(unbDebits, unbCredits, 'Unbalanced lines must be detected');
    assert.equal(Math.abs(unbDebits - unbCredits), 1, '1 poisha imbalance detected');
});

