import { test, describe } from 'node:test';
import assert from 'node:assert';
import {
    generateTOTPSecret,
    generateTOTP,
    verifyTOTP,
    buildOTPAuthURL,
    generateRecoveryCodes,
    verifyRecoveryCode,
    encryptSecret,
    decryptSecret,
} from '../utils/totp.js';

describe('TOTP 2FA', () => {
    test('generateTOTPSecret produces valid base32', () => {
        const secret = generateTOTPSecret();
        assert.ok(secret.length >= 20, 'secret must be at least 20 chars');
        assert.ok(/^[A-Z2-7]+$/.test(secret), 'secret must be base32');
    });

    test('matches the six-digit suffix of the RFC 6238 SHA-1 vector', () => {
        assert.strictEqual(generateTOTP('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59000), '287082');
    });

    test('generateTOTP produces 6-digit code', () => {
        const secret = generateTOTPSecret();
        const code = generateTOTP(secret);
        assert.strictEqual(code.length, 6);
        assert.ok(/^\d{6}$/.test(code), 'code must be 6 digits');
    });

    test('verifyTOTP accepts current step code', () => {
        const secret = generateTOTPSecret();
        const code = generateTOTP(secret);
        assert.strictEqual(verifyTOTP(secret, code), true);
    });

    test('verifyTOTP rejects wrong code', () => {
        const secret = generateTOTPSecret();
        assert.strictEqual(verifyTOTP(secret, '000000'), false);
    });

    test('verifyTOTP accepts +/-1 step for clock drift', () => {
        const secret = generateTOTPSecret();
        const now = Date.now();
        const prevCode = generateTOTP(secret, now - 30 * 1000);
        const nextCode = generateTOTP(secret, now + 30 * 1000);
        assert.strictEqual(verifyTOTP(secret, prevCode, now), true);
        assert.strictEqual(verifyTOTP(secret, nextCode, now), true);
    });

    test('buildOTPAuthURL contains issuer and secret', () => {
        const secret = generateTOTPSecret();
        const url = buildOTPAuthURL(secret, 'test@example.com', 'MealMate');
        assert.ok(url.startsWith('otpauth://totp/'));
        assert.ok(url.includes('secret=' + secret));
        assert.ok(url.includes('issuer=MealMate'));
    });

    test('generateRecoveryCodes returns codes and hashes', () => {
        const { codes, hashes } = generateRecoveryCodes(8);
        assert.strictEqual(codes.length, 8);
        assert.strictEqual(hashes.length, 8);
        assert.ok(codes.every(c => /^[0-9A-F]{8}$/.test(c)), 'codes must be 8 hex chars');
        assert.ok(hashes.every(h => /^[0-9a-f]{64}$/.test(h)), 'hashes must be SHA-256');
        assert.notDeepStrictEqual(codes, hashes, 'hashes must differ from codes');
    });

    test('verifyRecoveryCode matches correct hash', () => {
        const { codes, hashes } = generateRecoveryCodes(8);
        assert.strictEqual(verifyRecoveryCode(codes[0], hashes[0]), true);
        assert.strictEqual(verifyRecoveryCode(codes[0], hashes[1]), false);
    });

    test('encryptSecret/decryptSecret round-trip', () => {
        const secret = 'TESTSECRET1234';
        const encrypted = encryptSecret(secret);
        const decrypted = decryptSecret(encrypted);
        assert.strictEqual(decrypted, secret);
        assert.notStrictEqual(encrypted, secret, 'encrypted must differ from plaintext');
    });

    test('decryptSecret rejects tampered ciphertext', () => {
        const encrypted = encryptSecret('TESTSECRET1234');
        const tampered = (encrypted.startsWith('A') ? 'B' : 'A') + encrypted.slice(1);
        assert.throws(() => decryptSecret(tampered));
    });
});
