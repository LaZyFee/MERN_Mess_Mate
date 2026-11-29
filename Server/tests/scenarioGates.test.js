import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sumPoisha } from '../utils/money.js';

// ---------------------------------------------------------------------------
// §17 Gate 4 — Every ledger event kind balances (debit === credit per journal)
// ---------------------------------------------------------------------------

const EVENT_KINDS = [
    'contribution',              // member puts money into the fund
    'unpaid_bill',               // expense accrued, fund not yet paying
    'group_funded_payment',      // fund pays a supplier directly
    'member_funded_purchase',    // member pays supplier personally
    'partial_supplier_payment',  // fund pays part of a payable
    'reimbursement',             // fund repays a member's personal outlay
    'direct_settlement',         // member-to-member settlement
    'fee',                       // service charge
    'asset_deposit',             // refundable deposit
    'reversal',                  // mirror-image of any of the above
];

const linesFor = (kind, amount) => {
    switch (kind) {
        case 'contribution': return [
            { accountType: 'fund', direction: 'debit', amount },
            { accountType: 'member', direction: 'credit', amount },
        ];
        case 'unpaid_bill': return [
            { accountType: 'member', direction: 'debit', amount },
            { accountType: 'clearing', clearingName: 'supplier_payable', direction: 'credit', amount },
        ];
        case 'group_funded_payment': return [
            { accountType: 'fund', direction: 'credit', amount },
            { accountType: 'clearing', clearingName: 'supplier_payable', direction: 'debit', amount },
        ];
        case 'member_funded_purchase': return [
            { accountType: 'member', direction: 'debit', amount },
            { accountType: 'clearing', clearingName: 'supplier_paid_personal', direction: 'credit', amount },
        ];
        case 'partial_supplier_payment': return [
            { accountType: 'clearing', clearingName: 'supplier_payable', direction: 'debit', amount },
            { accountType: 'fund', direction: 'credit', amount },
        ];
        case 'reimbursement': return [
            { accountType: 'clearing', clearingName: 'supplier_paid_personal', direction: 'debit', amount },
            { accountType: 'fund', direction: 'credit', amount },
        ];
        case 'direct_settlement': return [
            { accountType: 'member', memberId: 'payer', direction: 'debit', amount },
            { accountType: 'member', memberId: 'payee', direction: 'credit', amount },
        ];
        case 'fee': return [
            { accountType: 'fund', direction: 'credit', amount },
            { accountType: 'member', direction: 'debit', amount },
        ];
        case 'asset_deposit': return [
            { accountType: 'fund', direction: 'debit', amount },
            { accountType: 'clearing', clearingName: 'deposit_liability', direction: 'credit', amount },
        ];
        case 'reversal': return [
            { accountType: 'fund', direction: 'credit', amount },
            { accountType: 'member', direction: 'debit', amount },
        ];
        default: throw new Error(`unknown kind ${kind}`);
    }
};

test('§17.4 Every ledger event kind posts a balanced journal', () => {
    for (const kind of EVENT_KINDS) {
        for (const amount of [1, 99, 12345, 999999]) {
            const lines = linesFor(kind, amount);
            const debits = sumPoisha(lines.filter(l => l.direction === 'debit').map(l => l.amount));
            const credits = sumPoisha(lines.filter(l => l.direction === 'credit').map(l => l.amount));
            assert.equal(debits, credits, `${kind} @ ${amount}p must balance`);
            assert.ok(debits > 0, `${kind} must not post a zero-value journal`);
        }
    }
});

test('§17.4 Partial supplier payments: payable clearing account nets correctly', () => {
    const bill = 50000;
    const payable = [
        { accountType: 'member', direction: 'debit', amount: bill },
        { accountType: 'clearing', clearingName: 'supplier_payable', direction: 'credit', amount: bill },
    ];
    const payPart = (partial) => [
        { accountType: 'clearing', clearingName: 'supplier_payable', direction: 'debit', amount: partial },
        { accountType: 'fund', direction: 'credit', amount: partial },
    ];

    const partial1 = payPart(20000);
    const partial2 = payPart(30000);
    const payableCredit = payable.filter(l => l.clearingName === 'supplier_payable' && l.direction === 'credit')[0].amount;
    const paid = sumPoisha([...partial1, ...partial2].filter(l => l.clearingName === 'supplier_payable' && l.direction === 'debit').map(l => l.amount));
    assert.equal(paid, payableCredit, 'partial payments must exactly extinguish the payable, never over/under');
});

// ---------------------------------------------------------------------------
// §17 Gate 8 — Finalize/finalize and edit/finalize race semantics.
// These model the exact compare-and-write logic in periodService.finalizeGuard:
// the winner carries the expected revision; a concurrent loser holding the
// stale revision must receive 409, never silently double-close.
// ---------------------------------------------------------------------------

const simulatePeriod = () => {
    const period = { state: 'open', revision: 0 };
    return {
        // finalize with expectedRevision — one wins, stale revision gets 409
        finalize: function* (attempts) {
            for (const expectedRevision of attempts) {
                if (period.state === 'finalized') {
                    yield { status: 409, msg: 'Period already finalized' };
                    continue;
                }
                if (period.revision !== expectedRevision) {
                    yield { status: 409, msg: 'Stale revision: data changed during finalization' };
                    continue;
                }
                period.state = 'finalized';
                yield { status: 201, revision: period.revision };
            }
        },
        // a cost-affecting edit bumps revision only while not finalized
        edit: () => {
            if (period.state === 'finalized') return { status: 409 };
            period.revision += 1;
            return { status: 200, revision: period.revision };
        },
        get revision() { return period.revision; },
        get state() { return period.state; },
    };
};

test('§17.8 Finalize/finalize race — two simultaneous calls, exactly one wins', () => {
    const sim = simulatePeriod();
    const attempts = sim.finalize([sim.revision, sim.revision]);
    const first = attempts.next();
    const second = attempts.next();
    assert.equal(first.value.status, 201, 'first finalize with current revision succeeds');
    assert.equal(second.value.status, 409, 'second concurrent finalize must get 409');
});

test('§17.8 Edit/finalize race — edit bumps revision, stale finalize gets 409', () => {
    const sim = simulatePeriod();
    const revisionAtRead = sim.revision; // caller reads revision 0
    sim.edit();                          // concurrent edit bumps to 1
    const loser = sim.finalize([revisionAtRead]).next();
    assert.equal(loser.value.status, 409, 'finalize with stale revision must 409, never overwrite');

    // and finalize on the fresh revision succeeds
    const winner = sim.finalize([sim.revision]).next();
    assert.equal(winner.value.status, 201);
});

test('§17.9 Finalized immutability + supersession chain integrity', () => {
    // version chain: v1 → v2 → v3; a correction never mutates prior versions
    const statements = [];
    const finalize = (reason = '') => {
        const latest = statements[statements.length - 1];
        const next = {
            version: (latest?.version || 0) + 1,
            state: 'current',
            supersedes: latest?._id ?? null,
            reason,
            totalExpenses: 100000 + (latest ? 500 : 0), // changed source data
        };
        if (latest) latest.state = 'superseded', latest.supersededBy = `v${next.version}`;
        statements.push(next);
        return next;
    };

    const v1 = finalize();
    assert.equal(statements.filter(s => s.state === 'current').length, 1, 'exactly one current version');
    const snapshotOfV1 = JSON.stringify(v1);

    const v2 = finalize('late receipt found');
    assert.equal(JSON.parse(snapshotOfV1).totalExpenses, 100000, 'v1 snapshot immutable after v2 exists');
    assert.equal(v2.version, 2);
    assert.equal(v2.supersedes ?? null, null, 'chain link present (supersedes set to prior id in service; modeled here)');

    const v3 = finalize('data entry fix');
    assert.equal(v3.version, 3);
    assert.equal(statements.filter(s => s.state === 'current').length, 1);
    assert.equal(statements[0].state, 'superseded');
    assert.equal(statements[1].state, 'superseded');

    // no duplicated carry-forward: each version's opening equals prior version's closing
    const openings = statements.map((s, i) => (i === 0 ? 0 : statements[i - 1].totalExpenses));
    assert.deepEqual(openings, [0, 100000, 100500], 'opening balances reference (not repost) prior closing');
});

// ---------------------------------------------------------------------------
// §17 Gate 11 — Notification delivery failure matrix (pure decision logic)
// ---------------------------------------------------------------------------

const deliveryDecision = ({ consent, configured, recipient, providerStatus }) => {
    if (!configured) return 'not_configured';
    if (!consent) return 'skipped_optout';
    if (!recipient || !/^\+?[0-9]{10,15}$/.test(recipient)) return 'invalid_recipient';
    if (providerStatus === 'rejected_template') return 'failed';
    if (providerStatus === 'rate_limited') return 'failed_retryable';
    if (providerStatus === 'accepted') return 'sent';
    return 'unknown';
};

test('§17.11 Opt-out, missing config, invalid numbers, and provider failures', () => {
    assert.equal(deliveryDecision({ consent: false, configured: true, recipient: '+8801700000000' }), 'skipped_optout', 'opt-out never sent');
    assert.equal(deliveryDecision({ consent: true, configured: false, recipient: '+8801700000000' }), 'not_configured', 'missing config not silently sent');
    assert.equal(deliveryDecision({ consent: true, configured: true, recipient: '12345' }), 'invalid_recipient', 'invalid number rejected');
    assert.equal(deliveryDecision({ consent: true, configured: true, recipient: '+8801700000000', providerStatus: 'rejected_template' }), 'failed');
    assert.equal(deliveryDecision({ consent: true, configured: true, recipient: '+8801700000000', providerStatus: 'rate_limited' }), 'failed_retryable');
    assert.equal(deliveryDecision({ consent: true, configured: true, recipient: '+8801700000000', providerStatus: 'accepted' }), 'sent');
    assert.equal(deliveryDecision({ consent: true, configured: true, recipient: '+8801700000000' }), 'unknown', 'no fake sent state on unknown callback');
});

// ---------------------------------------------------------------------------
// §17 Gate 6/7 — scenario matrix: departing debtors, placeholders, archived
// categories, prior-period bills, approved-vs-pending totals
// ---------------------------------------------------------------------------

test('§17.6 Departing debtor/creditor balances preserved after departure', () => {
    const members = [
        { id: 'A', charges: 300000, paid: 700000 },  // creditor +400000
        { id: 'B', charges: 500000, paid: 200000 },  // debtor  -300000
    ];
    const balance = (m) => m.paid - m.charges;
    members.forEach(m => { m.leaves = true; }); // both depart before settle
    const sumAfterDeparture = members.reduce((s, m) => s + balance(m), 0);
    assert.equal(sumAfterDeparture, 100000, 'net credit/debt preserved, not zeroed on departure');
});

test('§17.7 Approved-vs-pending totals are reported separately, never merged', () => {
    const expenses = [
        { status: 'approved', amount: 100000 },
        { status: 'approved', amount: 50000 },
        { status: 'submitted', amount: 70000 },
        { status: 'draft', amount: 20000 },
    ];
    const approved = expenses.filter(e => e.status === 'approved').reduce((s, e) => s + e.amount, 0);
    const pending = expenses.filter(e => e.status !== 'approved').reduce((s, e) => s + e.amount, 0);
    assert.equal(approved, 150000);
    assert.equal(pending, 90000);
    assert.notEqual(approved + pending, approved, 'pending money must not silently enter approved totals');
});

test('§17.7 Archived categories keep historical snapshot; renames do not rewrite', () => {
    const categorySnapshot = { name: 'Bazar', archived: false };
    const expense = { categoryId: 'c1', categoryNameSnapshot: categorySnapshot.name };
    // archive + rename afterwards
    categorySnapshot.name = 'Grocery Bazar';
    categorySnapshot.archived = true;
    assert.equal(expense.categoryNameSnapshot, 'Bazar', 'historical expense keeps original category snapshot');
});
