import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deprecate } from '../middleware/deprecate.js';

const response = () => {
    const headers = {};
    return {
        headers,
        set(name, value) { headers[name] = value; },
        statusCode: 200,
        body: null,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
    };
};

test('deprecate sets legacy headers before sunset', () => {
    const old = process.env.LEGACY_SUNSET_DATE;
    process.env.LEGACY_SUNSET_DATE = '2099-03-31';
    const res = response();
    let nextCalled = false;
    deprecate({ successor: '/api/v2' })({}, res, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
    assert.equal(res.headers.Deprecation, 'true');
    assert.equal(res.headers.Sunset, '2099-03-31');
    assert.equal(res.headers.Link, '</api/v2>; rel="successor-version"');
    if (old === undefined) delete process.env.LEGACY_SUNSET_DATE;
    else process.env.LEGACY_SUNSET_DATE = old;
});

test('deprecate returns 410 after sunset', () => {
    const old = process.env.LEGACY_SUNSET_DATE;
    process.env.LEGACY_SUNSET_DATE = '2020-01-01';
    const res = response();
    let nextCalled = false;
    deprecate({ successor: '/api/v2' })({}, res, () => { nextCalled = true; });
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 410);
    assert.equal(res.body.msg, 'Legacy API is retired; use the successor endpoint');
    if (old === undefined) delete process.env.LEGACY_SUNSET_DATE;
    else process.env.LEGACY_SUNSET_DATE = old;
});
