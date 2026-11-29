import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
    authCacheKey, cacheGet, cacheSet, cacheInvalidateUser, cacheClear, cacheSize,
    AUTH_CACHE_MAX, AUTH_CACHE_TTL_MS,
} from '../services/authCache.js';

describe('Auth suspension cache (S4.1)', () => {
    beforeEach(() => cacheClear());

    test('caches a lookup per (user, iat)', () => {
        const key = authCacheKey('u1', 100);
        assert.equal(cacheGet(key), undefined);
        cacheSet(key, { _id: 'u1', suspended: false });
        assert.deepEqual(cacheGet(key), { _id: 'u1', suspended: false });
    });

    test('entries expire after the TTL', () => {
        const key = authCacheKey('u1', 100);
        const now = Date.now();
        cacheSet(key, { suspended: false }, now);
        assert.ok(cacheGet(key, now + AUTH_CACHE_TTL_MS - 1));
        assert.equal(cacheGet(key, now + AUTH_CACHE_TTL_MS + 1), undefined);
    });

    test('a new token (different iat) never reuses a stale entry', () => {
        cacheSet(authCacheKey('u1', 100), { suspended: false });
        assert.equal(cacheGet(authCacheKey('u1', 200)), undefined);
    });

    test('invalidateUser drops only that user', () => {
        cacheSet(authCacheKey('u1', 1), { suspended: false });
        cacheSet(authCacheKey('u1', 2), { suspended: false });
        cacheSet(authCacheKey('u2', 1), { suspended: false });
        assert.equal(cacheInvalidateUser('u1'), 2);
        assert.equal(cacheGet(authCacheKey('u1', 1)), undefined);
        assert.ok(cacheGet(authCacheKey('u2', 1)));
        assert.equal(cacheSize(), 1);
    });

    test('LRU bound evicts the oldest entries', () => {
        for (let i = 0; i < AUTH_CACHE_MAX + 10; i++) cacheSet(authCacheKey(`u${i}`, i), { suspended: false });
        assert.equal(cacheSize(), AUTH_CACHE_MAX);
        // The earliest keys were evicted
        assert.equal(cacheGet(authCacheKey('u0', 0)), undefined);
        assert.ok(cacheGet(authCacheKey(`u${AUTH_CACHE_MAX + 9}`, AUTH_CACHE_MAX + 9)));
    });

    test('reads refresh recency (true LRU, not FIFO)', () => {
        cacheSet(authCacheKey('a', 1), { v: 'a' });
        cacheSet(authCacheKey('b', 1), { v: 'b' });
        cacheGet(authCacheKey('a', 1)); // touch a → b becomes the least recently used
        for (let i = 0; i < AUTH_CACHE_MAX - 1; i++) cacheSet(authCacheKey(`x${i}`, 1), { v: i });
        assert.equal(cacheSize(), AUTH_CACHE_MAX);
        assert.ok(cacheGet(authCacheKey('a', 1)), 'recently used entry survives');
        assert.equal(cacheGet(authCacheKey('b', 1)), undefined, 'idle entry evicted');
    });
});
