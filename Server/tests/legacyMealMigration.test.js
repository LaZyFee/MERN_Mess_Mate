import { test, describe } from 'node:test';
import assert from 'node:assert';

// Pure part of the legacy 2-slot float meal migration (no DB).

const migrateSlotValue = (raw) => {
    if (raw && typeof raw === 'object' && raw.state) return raw; // already migrated
    const portions = Number(raw) || 0;
    const subunits = Math.round(portions * 1000);
    return {
        state: subunits > 0 ? 'consumed' : 'confirmed_zero',
        portionSubunits: subunits,
        actorId: null,
        source: 'member',
    };
};

describe('legacy 2-slot float meal migration (pure transform)', () => {
    test('float portions become integer subunits with state consumed', () => {
        assert.deepStrictEqual(migrateSlotValue(1.5), {
            state: 'consumed', portionSubunits: 1500, actorId: null, source: 'member',
        });
        assert.deepStrictEqual(migrateSlotValue(2), {
            state: 'consumed', portionSubunits: 2000, actorId: null, source: 'member',
        });
    });

    test('zero/null/undefined become confirmed_zero', () => {
        for (const raw of [0, null, undefined]) {
            const slot = migrateSlotValue(raw);
            assert.strictEqual(slot.state, 'confirmed_zero');
            assert.strictEqual(slot.portionSubunits, 0);
        }
    });

    test('already-migrated slot objects pass through untouched', () => {
        const existing = { state: 'consumed', portionSubunits: 750, actorId: 'x', source: 'member' };
        assert.strictEqual(migrateSlotValue(existing), existing);
    });

    test('float rounding is exact for common half portions (no drift)', () => {
        assert.strictEqual(migrateSlotValue(0.5).portionSubunits, 500);
        assert.strictEqual(migrateSlotValue(1.25).portionSubunits, 1250);
        assert.strictEqual(migrateSlotValue(0.1).portionSubunits, 100);
    });
});
