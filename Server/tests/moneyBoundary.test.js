import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { toDecimalString, legacyTakaToDecimalString } from '../utils/money.js';

describe('Money response boundary (S3.8)', () => {
    test('legacy taka floats round to canonical poisha strings', () => {
        assert.equal(legacyTakaToDecimalString(0.1 + 0.2), '0.30');
        assert.equal(legacyTakaToDecimalString(650), '650.00');
        assert.equal(legacyTakaToDecimalString(-12.346), '-12.35');
        assert.equal(legacyTakaToDecimalString('99.9'), '99.90');
    });

    test('non-numeric input yields null instead of NaN', () => {
        assert.equal(legacyTakaToDecimalString(null), null);
        assert.equal(legacyTakaToDecimalString(undefined), null);
        assert.equal(legacyTakaToDecimalString('abc'), null);
        assert.equal(legacyTakaToDecimalString(NaN), null);
    });

    test('legacy bridge agrees with toDecimalString for whole poisha', () => {
        for (const poisha of [0, 1, 99, 100, 12345, -777]) {
            assert.equal(legacyTakaToDecimalString(poisha / 100), toDecimalString(poisha));
        }
    });

    test('toDecimalString still rejects non-integers', () => {
        assert.throws(() => toDecimalString(12.5));
    });
});
