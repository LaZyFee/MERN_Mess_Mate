import { test, describe } from 'node:test';
import assert from 'node:assert';
import { lockDecision, shouldRunTick } from '../services/jobRunner.rules.js';

const NOW = new Date('2026-11-22T12:00:00+06:00');

describe('job lock decision (pure)', () => {
    test('claims when no lock exists', () => {
        assert.strictEqual(lockDecision(null, 'a', NOW), 'claim');
    });

    test('skips an active lock held by another owner', () => {
        const lock = { owner: 'b', lockedUntil: new Date(NOW.getTime() + 60_000) };
        assert.strictEqual(lockDecision(lock, 'a', NOW), 'skip');
    });

    test('expired lock is reclaimable', () => {
        const lock = { owner: 'b', lockedUntil: new Date(NOW.getTime() - 1000) };
        assert.strictEqual(lockDecision(lock, 'a', NOW), 'claim');
    });

    test('same owner always claims', () => {
        const lock = { owner: 'a', lockedUntil: new Date(NOW.getTime() + 60_000) };
        assert.strictEqual(lockDecision(lock, 'a', NOW), 'claim');
    });

    test('shouldRunTick respects overlap guard', () => {
        assert.strictEqual(shouldRunTick(null, NOW), true);
        assert.strictEqual(shouldRunTick(new Date(NOW.getTime() + 1000), NOW), false);
        assert.strictEqual(shouldRunTick(new Date(NOW.getTime() - 1000), NOW), true);
    });
});
