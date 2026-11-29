import { test, describe } from 'node:test';
import assert from 'node:assert';

// Pure-rule tests for inbox logic that does not need a DB.

const FIXED_NOW = new Date('2026-11-22T10:00:00+06:00');

describe('inbox TTL computation', () => {
    test('expiry is 90 days after now', async () => {
        const { computeExpiry } = await import('../services/inboxService.rules.js');
        const exp = computeExpiry(FIXED_NOW);
        const diffDays = (exp - FIXED_NOW) / (24 * 3600 * 1000);
        assert.strictEqual(Math.round(diffDays), 90);
    });
});

describe('dedupe key scoping', () => {
    test('includes scope and type', async () => {
        const { buildDedupeKey } = await import('../services/inboxService.rules.js');
        assert.strictEqual(
            buildDedupeKey('admin', 'support.ticket_created', 'abc'),
            'admin:support.ticket_created:abc'
        );
        assert.strictEqual(buildDedupeKey('user', 'x', 'abc'), 'user:x:abc');
    });
});
