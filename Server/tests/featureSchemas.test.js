import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as feature from '../validation/featureSchemas.js';

describe('Consolidated feature schemas (S3.6)', () => {
    test('poll create requires 2-6 options', () => {
        assert.equal(feature.pollCreateSchema.safeParse({
            question: 'Dinner?', options: ['A'], expiresAt: new Date().toISOString(),
        }).success, false);
        assert.equal(feature.pollCreateSchema.safeParse({
            question: 'Dinner?', options: ['A', 'B'], expiresAt: new Date().toISOString(),
        }).success, true);
    });

    test('poll vote option index is bounded 0..5', () => {
        assert.equal(feature.pollVoteSchema.safeParse({ optionIndex: 6 }).success, false);
        assert.equal(feature.pollVoteSchema.safeParse({ optionIndex: -1 }).success, false);
        assert.equal(feature.pollVoteSchema.safeParse({ optionIndex: 2 }).success, true);
    });

    test('kitchen item defaults are applied', () => {
        const out = feature.kitchenItemCreateSchema.parse({ name: 'Rice' });
        assert.equal(out.currentStock, 0);
        assert.equal(out.unit, '');
    });

    test('kitchen refill requires a positive quantity', () => {
        assert.equal(feature.kitchenRefillSchema.safeParse({ quantity: 0 }).success, false);
        assert.equal(feature.kitchenRefillSchema.safeParse({ quantity: 2 }).success, true);
    });

    test('shopping item prices must be integer poisha', () => {
        assert.equal(feature.shoppingItemSchema.safeParse({ name: 'Onion', estimatedPricePoisha: 10.5 }).success, false);
        assert.equal(feature.shoppingItemSchema.safeParse({ name: 'Onion', estimatedPricePoisha: 1200 }).success, true);
    });

    test('TOTP accept 6 digits or 8-char recovery code', () => {
        assert.equal(feature.totpVerifySchema.safeParse({ code: '123456' }).success, true);
        assert.equal(feature.totpVerifySchema.safeParse({ code: '12' }).success, false);
        assert.equal(feature.totpDisableSchema.safeParse({ password: 'x', code: 'ABCD1234' }).success, true);
        assert.equal(feature.totpLoginSchema.safeParse({ challengeToken: 't', code: '654321' }).success, true);
    });

    test('admin id params reject non-ObjectIds', () => {
        assert.equal(feature.adminUserIdParam.safeParse({ userId: 'nope' }).success, false);
        assert.equal(feature.adminUserIdParam.safeParse({ userId: '507f1f77bcf86cd799439011' }).success, true);
    });

    test('invite join body requires code + groupId', () => {
        assert.equal(feature.inviteJoinBody.safeParse({}).success, false);
        assert.equal(feature.inviteJoinBody.safeParse({ code: 'ABC', groupId: '1' }).success, true);
    });
});
