import { test, describe } from 'node:test';
import assert from 'node:assert';
import {
    hashInviteCode, inviteCodePrefix, generateInviteCode,
} from '../models/InviteCode.js';

describe('InviteCode (B3.1)', () => {
    test('hashInviteCode produces deterministic SHA-256', () => {
        const h1 = hashInviteCode('ABCD1234');
        const h2 = hashInviteCode('ABCD1234');
        assert.strictEqual(h1, h2);
        assert.strictEqual(h1.length, 64);
        assert.ok(/^[0-9a-f]+$/.test(h1));
    });

    test('hashInviteCode differs for different codes', () => {
        assert.notStrictEqual(hashInviteCode('CODE1'), hashInviteCode('CODE2'));
    });

    test('inviteCodePrefix returns first 4 chars uppercase', () => {
        assert.strictEqual(inviteCodePrefix('abcd1234'), 'ABCD');
        assert.strictEqual(inviteCodePrefix('XY-99'), 'XY-9');
    });

    test('generateInviteCode produces correct length', () => {
        const code = generateInviteCode(8);
        assert.strictEqual(code.length, 8);
        const code12 = generateInviteCode(12);
        assert.strictEqual(code12.length, 12);
    });

    test('generateInviteCode is random (not deterministic)', () => {
        const c1 = generateInviteCode(8);
        const c2 = generateInviteCode(8);
        // Extremely unlikely to collide
        assert.notStrictEqual(c1, c2);
    });
});