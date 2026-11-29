import './environment.js';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { audit } from '../../models/AuditEvent.js';
import AuditEvent from '../../models/AuditEvent.js';
import { runWithRequestContext, currentRequestId } from '../../utils/requestContext.js';

let mongod;
let app;

before(async () => {
    mongod = await MongoMemoryServer.create({ instance: { dbName: 'mealmate-requestid' } });
    await mongoose.connect(mongod.getUri('mealmate-requestid'));
    ({ app } = await import('../../app.js'));
});

after(async () => {
    await mongoose.disconnect();
    await mongod.stop();
});

describe('Request correlation ids (S3.5)', () => {
    test('every response carries X-Request-Id', async () => {
        const res = await request(app).get('/api/health');
        assert.ok(res.headers['x-request-id']);
        assert.match(res.headers['x-request-id'], /^[A-Za-z0-9_-]{8,64}$/);
        assert.ok(res.headers['access-control-expose-headers'].includes('X-Request-Id'));
    });

    test('a well-formed client id is echoed, a malformed one is replaced', async () => {
        const echoed = await request(app).get('/api/health').set('X-Request-Id', 'client-req-0001');
        assert.equal(echoed.headers['x-request-id'], 'client-req-0001');

        const replaced = await request(app).get('/api/health').set('X-Request-Id', 'bad id with spaces!');
        assert.notEqual(replaced.headers['x-request-id'], 'bad id with spaces!');
    });

    test('audit() stamps the ambient request id', async () => {
        await AuditEvent.deleteMany({});
        assert.equal(currentRequestId(), '');
        await runWithRequestContext({ requestId: 'ctx-abc-123' }, async () => {
            await audit({ action: 'test.ctx' });
        });
        const row = await AuditEvent.findOne({ action: 'test.ctx' }).lean();
        assert.equal(row.requestId, 'ctx-abc-123');
    });

    test('an explicit requestId wins over the ambient one', async () => {
        await AuditEvent.deleteMany({});
        await runWithRequestContext({ requestId: 'ambient' }, async () => {
            await audit({ action: 'test.explicit', requestId: 'explicit-id' });
        });
        const row = await AuditEvent.findOne({ action: 'test.explicit' }).lean();
        assert.equal(row.requestId, 'explicit-id');
    });
});
