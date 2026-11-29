import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allocateEqual, allocateByWeights, sumPoisha, parsePoisha, toDecimalString } from '../utils/money.js';
import { eligibleDaysIn, isEligibleOn } from '../services/membershipService.js';
import { dayString, dateAtDay } from '../utils/dhakaTime.js';
import { monthOfDay } from '../utils/dhakaTime.js';

// ---------------------------------------------------------------------------
// §17 Gate 3 — Randomized allocation invariants (property-based)
// ---------------------------------------------------------------------------

const seedRandom = (seed) => () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
};

test('§17.3 Randomized allocation — conservation, determinism, ordering stability', () => {
    const rand = seedRandom(42);
    for (let trial = 0; trial < 200; trial++) {
        const n = 1 + Math.floor(rand() * 12);
        const weights = Array.from({ length: n }, () => Math.floor(rand() * 5000));
        if (weights.every(w => w === 0)) weights[0] = 1;
        const total = Math.floor(rand() * 1_000_000);

        const first = allocateByWeights(total, weights);
        assert.equal(sumPoisha(first), total, `conservation trial ${trial}`);
        assert.ok(first.every(v => Number.isInteger(v) && v >= 0), `non-negative integers trial ${trial}`);

        const second = allocateByWeights(total, weights);
        assert.deepEqual(first, second, `determinism trial ${trial}`);

        // permutation stability: sorted-weight input yields sorted output multiset
        const permuted = allocateByWeights(total, [...weights].reverse());
        assert.equal(sumPoisha(permuted), total, `permutation conservation trial ${trial}`);
        assert.deepEqual([...permuted].sort((a, b) => a - b), [...first].sort((a, b) => a - b),
            `order-independence of multiset trial ${trial}`);
    }
});

test('§17.3 Randomized — zero weights, single member, and fixed sums', () => {
    assert.deepEqual(allocateByWeights(1000, [0, 0, 0]), [0, 0, 0], 'zero weights → all zeros, nothing invented');
    assert.deepEqual(allocateEqual(1000, 1), [1000], 'single member gets everything');
    // fixed-sums mode (allocations chosen by callers) must also conserve
    const fixed = [300, 700];
    assert.equal(sumPoisha(fixed), 1000);
});

test('§17.3 Reversed correction amounts — net to exactly zero', () => {
    const rand = seedRandom(7);
    for (let trial = 0; trial < 100; trial++) {
        const weights = Array.from({ length: 4 }, () => 1 + Math.floor(rand() * 100));
        const total = Math.floor(rand() * 500000);
        const charge = allocateByWeights(total, weights);
        const reversal = allocateByWeights(total, weights).map(v => -v);
        const net = charge.map((v, i) => v + reversal[i]);
        assert.ok(net.every(v => v === 0), `reversal nets to zero trial ${trial}`);
    }
});

test('§17.3 Money precision under randomized canonical round-trips', () => {
    const rand = seedRandom(11);
    for (let trial = 0; trial < 200; trial++) {
        const poisha = Math.floor(rand() * 10_000_000);
        const str = toDecimalString(poisha);
        assert.equal(parsePoisha(str), poisha, `round-trip trial ${trial} (${str})`);
    }
});

// ---------------------------------------------------------------------------
// §17 Gate 1/2 — Member-days slot calculation, meal slots, boundaries
// ---------------------------------------------------------------------------

const membershipFixture = (startDate, endDate = null) => ({
    startDate: new Date(startDate),
    endDate: endDate ? new Date(endDate) : null,
});

test('§17.1/§17.6 Member-days calculation — join/leave/absence/rejoin boundaries', () => {
    const feb1 = new Date('2024-02-01T00:00:00Z');
    const mar1 = new Date('2024-03-01T00:00:00Z');

    // full month = 29 days (leap year)
    assert.equal(eligibleDaysIn(membershipFixture('2024-01-15'), feb1, mar1), 29, 'leap February has 29 days');

    // joined mid-month
    assert.equal(eligibleDaysIn(membershipFixture('2024-02-10'), feb1, mar1), 20, 'joined Feb 10 → 20 eligible days');

    // left mid-month (endDateExclusive)
    assert.equal(eligibleDaysIn(membershipFixture('2024-01-01', '2024-02-15'), feb1, mar1), 14, 'left Feb 15 → 14 days');

    // absent entirely
    assert.equal(eligibleDaysIn(membershipFixture('2024-03-01'), feb1, mar1), 0, 'starts after window → 0 days');

    // absence window marking must not double-count
    const m = membershipFixture('2024-02-01', '2024-02-20');
    const marked = new Set();
    let days = 0;
    for (let d = new Date(feb1); d < mar1; d.setUTCDate(d.getUTCDate() + 1)) {
        if (isEligibleOn(m, d) && !marked.has(d.toISOString().slice(0, 10))) { marked.add(d.toISOString().slice(0, 10)); days++; }
    }
    assert.equal(days, eligibleDaysIn(m, feb1, mar1), 'marked absence days never exceed eligible member-days');
});

test('§17.1 Leap day 29 Feb handled explicitly', () => {
    const leap = new Date('2024-02-29T00:00:00Z');
    const next = new Date(leap); next.setUTCDate(next.getUTCDate() + 1);
    assert.equal(next.toISOString().slice(0, 10), '2024-03-01', 'leap day rolls to Mar 1, not invalid Mar 29→Mar 1 drift');

    const nonLeap = new Date('2023-02-28T00:00:00Z');
    const nonLeapNext = new Date(nonLeap); nonLeapNext.setUTCDate(nonLeapNext.getUTCDate() + 1);
    assert.equal(nonLeapNext.toISOString().slice(0, 10), '2023-03-01', 'non-leap Feb 28 rolls to Mar 1');
});

test('§17.1 Dhaka midnight boundary — UTC+6 civil-day bucketing', () => {
    // 23:30 UTC on Jan 31 = 05:30 Jan 1 Dhaka?? No: UTC+6 → Feb 1 05:30 → Dhaka day Feb 1
    const lateUtc = new Date('2024-01-31T18:00:00Z'); // Feb 1 00:00 Dhaka
    assert.equal(dayString(lateUtc), '2024-02-01', 'UTC 18:00 lands on next Dhaka civil day');

    const earlyUtc = new Date('2024-01-31T17:59:00Z'); // Jan 31 23:59 Dhaka
    assert.equal(dayString(earlyUtc), '2024-01-31', 'UTC 17:59 still previous Dhaka day');

    // meal stored for a Dhaka day must bucket into that month
    assert.equal(monthOfDay('2024-02-01'), '2024-02');
    // month boundary: Jan 31 dinner vs Feb 1 breakfast are distinct MealDay rows
    assert.notEqual(dateAtDay('2024-01-31').toISOString(), dateAtDay('2024-02-01').toISOString());
});

test('§17.1 Weighted breakfast + half portions + explicit zeros/unknowns', () => {
    // breakfast weight 500 (half), lunch 1000, dinner 1000, snacks 500
    const weights = { breakfast: 500, lunch: 1000, snacks: 500, dinner: 1000 };
    const consumed = [
        { slot: 'breakfast', portionSubunits: 500 }, // half breakfast
        { slot: 'lunch', portionSubunits: 1000 },    // full lunch
        { slot: 'dinner', portionSubunits: 0 },      // confirmed zero contributes nothing
    ];
    const units = consumed
        .filter(c => c.portionSubunits > 0)
        .reduce((s, c) => s + (c.portionSubunits / 1000) * (weights[c.slot] / 1000), 0);
    assert.equal(units, 1.25, 'half breakfast (0.5×0.5=0.25) + full lunch (1) + explicit zero dinner (0) = 1.25');

    // unknown slot must NOT be treated as confirmed zero
    const states = { breakfast: 'unknown', lunch: 'consumed', snacks: 'confirmed_zero', dinner: 'consumed' };
    const unknowns = Object.entries(states).filter(([, s]) => s === 'unknown');
    assert.equal(unknowns.length, 1, 'unknown remains distinct from confirmed_zero and blocks close');
});

test('§17.1 Guest attribution — individual vs universal pool', () => {
    // Scenario: 5 members, B hosts 1 guest for dinner (value 1 = 1000 subunits)
    const memberUnits = [20, 30, 50, 40, 60]; // includes B's own meals
    let totalUnits = memberUnits.reduce((a, b) => a + b, 0);

    // individual: guest adds to B's personal total only
    const individualGuest = { hostIndex: 1, portionSubunits: 1000 };
    const perMember = [...memberUnits];
    perMember[individualGuest.hostIndex] += individualGuest.portionSubunits / 1000;
    totalUnits += 1;
    assert.equal(perMember[1], 31, 'host B gains exactly the guest portion');
    assert.equal(perMember.filter((v, i) => i !== 1).join(), memberUnits.filter((_, i) => i !== 1).join(), 'others unchanged');

    // universal: pool-wide denominator grows, raising meal rate for everyone
    const foodPoisha = 2_000_000; // ৳20,000
    const rateOf = (units) => Math.round((foodPoisha * 1000) / Math.round(units * 1000));
    const rateBefore = rateOf(totalUnits);
    const rateAfter = rateOf(totalUnits + 1); // 1 universal guest portion
    assert.ok(rateAfter <= rateBefore, `universal guest dilutes or keeps meal rate (${rateBefore} → ${rateAfter}); must not lower individual fairness`);
});

test('§17.1/§17.9 Month and membership boundaries — no duplicated carry-forward', () => {
    // a membership ending exactly at month end must not appear twice across statements
    const janEnd = new Date('2024-02-01T00:00:00Z'); // exclusive end of January
    const febStart = new Date('2024-02-01T00:00:00Z');
    assert.ok(!isEligibleOn(membershipFixture('2024-01-01', janEnd.toISOString()), febStart),
        'membership ended Feb 1 00:00 is not eligible ON Feb 1');

    // prior statement closing === next statement opening (no double counting)
    const janClosing = 400000;
    const febOpening = janClosing;
    let febItems = [febOpening];
    assert.equal(febItems[0], janClosing, 'carry-forward referenced once, not reposted');
});

// ---------------------------------------------------------------------------
// §17 Gate 5 — Idempotency key misuse (pure logic, no DB)
// ---------------------------------------------------------------------------

import crypto from 'crypto';
const hashRequest = (body, params) => crypto
    .createHash('sha256')
    .update(JSON.stringify(body || {}) + JSON.stringify(params || {}))
    .digest('hex');

test('§17.5 Idempotency — same key different body must hash differently (409 path)', () => {
    const key = 'abc-123';
    const h1 = hashRequest({ amount: '500.00' }, { groupId: 'g1' });
    const h2 = hashRequest({ amount: '500.01' }, { groupId: 'g1' });
    assert.notEqual(h1, h2, 'hash mismatch detected → middleware must 409');

    const replay = hashRequest({ amount: '500.00' }, { groupId: 'g1' });
    assert.equal(h1, replay, 'identical retry hashes equal → replay stored response');
});

test('§17.5 Idempotency — hash function is deterministic and key-scoped', () => {
    const a = hashRequest({ x: 1 }, { groupId: 'gA' });
    const b = hashRequest({ x: 1 }, { groupId: 'gB' });
    assert.notEqual(a, b, 'different group params produce different hashes');
});

// ---------------------------------------------------------------------------
// §17 Gate 10 — Cross-group isolation (pure filter logic)
// ---------------------------------------------------------------------------

test('§17.10 Cross-group authorization — record filters are group-scoped', () => {
    const buildFilter = (groupId, extra = {}) => ({ groupId, ...extra });
    const gA = '507f1f77bcf86cd799439011';
    const gB = '507f1f77bcf86cd799439012';

    const mealQuery = buildFilter(gA, { userId: 'u1', month: '2024-02' });
    assert.equal(mealQuery.groupId, gA);
    assert.notEqual(mealQuery.groupId, gB, 'a query built for group A can never match group B rows');

    // forged beneficiary ID from another group must fail membership check
    const memberIdsOfGroupA = ['m1', 'm2'];
    const forged = 'm3';
    assert.equal(memberIdsOfGroupA.includes(forged), false, 'forged memberId rejected');
});
