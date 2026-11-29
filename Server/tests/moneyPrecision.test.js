import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePoisha, toDecimalString, sumPoisha, allocateByWeights, allocateEqual } from '../utils/money.js';

test('Money Precision — Canonical String Parsing and Formatting', () => {
    assert.equal(parsePoisha('1234.50'), 123450);
    assert.equal(parsePoisha('100'), 10000);
    assert.equal(parsePoisha('0.05'), 5);
    assert.equal(parsePoisha('0'), 0);
    assert.equal(parsePoisha('-50.25'), -5025);

    // Reject non-canonical / invalid strings
    assert.equal(parsePoisha('12.345'), null, 'Reject excessive decimals (>2)');
    assert.equal(parsePoisha('abc'), null);
    assert.equal(parsePoisha('1e5'), null, 'Reject exponential notation');

    // Formatting back
    assert.equal(toDecimalString(123450), '1234.50');
    assert.equal(toDecimalString(5), '0.05');
    assert.equal(toDecimalString(0), '0.00');
    assert.equal(toDecimalString(-5025), '-50.25');
});

test('Money Precision — Conservation of Money & Deterministic Largest Remainder', () => {
    // 1 poisha split equally among 3 members: must allocate exactly 1 poisha, 0 poisha lost
    const onePoishaAcrossThree = allocateEqual(1, 3);
    assert.equal(sumPoisha(onePoishaAcrossThree), 1, 'Sum must equal 1 poisha');
    assert.deepEqual(onePoishaAcrossThree, [1, 0, 0], 'First member gets the fractional remainder by index');

    // 100 poisha split equally among 3 members (33.333... poisha each)
    const hundredAcrossThree = allocateEqual(100, 3);
    assert.equal(sumPoisha(hundredAcrossThree), 100, 'Sum must equal 100 poisha');
    assert.deepEqual(hundredAcrossThree, [34, 33, 33], 'Remainder distributed deterministically');

    // Randomized scale invariant test
    for (const total of [1, 7, 100, 333, 1000, 999999]) {
        for (const count of [2, 3, 5, 7, 11]) {
            const result = allocateEqual(total, count);
            assert.equal(sumPoisha(result), total, `Total must be preserved for ${total} across ${count}`);
        }
    }
});

