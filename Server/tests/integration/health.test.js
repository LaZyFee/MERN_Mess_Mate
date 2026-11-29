import './environment.js';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongod;
let app;

before(async () => {
    mongod = await MongoMemoryServer.create({ instance: { dbName: 'mealmate-health' } });
    await mongoose.connect(mongod.getUri('mealmate-health'));
    ({ app } = await import('../../app.js'));
});

after(async () => {
    await mongoose.disconnect();
    await mongod.stop();
});

describe('GET /api/health (S3.1)', () => {
    test('is unauthenticated and reports DB + scheduler heartbeat', async () => {
        const res = await request(app).get('/api/health');
        assert.equal(res.status, 200);
        assert.equal(res.body.status, 'ok');
        assert.equal(res.body.db.ok, true);
        assert.equal(typeof res.body.scheduler.running, 'boolean');
    });

    test('leaks no tenant data', async () => {
        const res = await request(app).get('/api/health');
        const body = JSON.stringify(res.body);
        for (const leaked of ['password', 'token', 'email', 'MONGO_URI', 'secret']) {
            assert.ok(!body.toLowerCase().includes(leaked.toLowerCase()), `health must not expose ${leaked}`);
        }
    });
});
