import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'testsecret';
process.env.ADMIN_EMAILS = 'root@example.com';

let mongod;
let SecurityEventModel;

describe('anomalySweep (B3.3)', () => {
    before(async () => {
        mongod = await MongoMemoryServer.create({ instance: { dbName: 'mealmate-b3' } });
        if (mongoose.connection.readyState !== 1) {
            await mongoose.connect(mongod.getUri('mealmate-b3'));
        }
        SecurityEventModel = (await import('../models/SecurityEvent.js')).default;
        // Ensure collection is created and indexes are built
        await SecurityEventModel.create({
            userId: new mongoose.Types.ObjectId(),
            type: 'new_sign_in',
            ip: '1.2.3.4',
            ua: 'init',
        });
        await SecurityEventModel.deleteMany({});
    });
    after(async () => {
        await mongoose.disconnect();
        await mongod.stop();
    });

    test('SecurityEvent model defines TTL index on createdAt', async () => {
        // Verify the schema index definition exists (index is created by Mongoose on init)
        const indexes = SecurityEventModel.schema.indexes();
        const ttlIndex = indexes.find(idx => idx[1] && idx[1].expireAfterSeconds);
        assert.ok(ttlIndex, 'Schema must define a TTL index on createdAt');
    });

    test('anomalySweep raises one alert per condition per hour even if run twice', async () => {
        const { runAnomalySweep } = await import('../services/securityService.js');
        const { recordSecurityEvent } = await import('../models/SecurityEvent.js');

        const userId = new mongoose.Types.ObjectId();
        const now = new Date();

        // Record 6 new_device events for one user within the last hour
        for (let i = 0; i < 6; i++) {
            await recordSecurityEvent({
                userId,
                type: 'new_device',
                ip: '1.2.3.4',
                ua: 'test-agent',
                meta: { test: true },
            });
        }

        // First run should detect the burst
        const result1 = await runAnomalySweep(now);
        const burstAlert1 = result1.details.find(a => a.type === 'device_enrolment_burst');
        assert.ok(burstAlert1, 'Should detect device enrolment burst');

        // All 6 events should exist
        const count = await SecurityEventModel.countDocuments({ userId, type: 'new_device' });
        assert.strictEqual(count, 6);

        // Second run should still produce the same alert (dedupe per user per hour)
        const result2 = await runAnomalySweep(now);
        const burstAlert2 = result2.details.find(a => a.type === 'device_enrolment_burst');
        assert.ok(burstAlert2, 'Second run should also detect burst');

        // The alerts array should have exactly one burst alert per run
        assert.strictEqual(result1.details.filter(a => a.type === 'device_enrolment_burst').length, 1);
        assert.strictEqual(result2.details.filter(a => a.type === 'device_enrolment_burst').length, 1);
    });

    test('refresh_token_reuse events trigger alert', async () => {
        const { runAnomalySweep } = await import('../services/securityService.js');
        const { recordSecurityEvent } = await import('../models/SecurityEvent.js');

        const userId = new mongoose.Types.ObjectId();
        await recordSecurityEvent({
            userId,
            type: 'refresh_token_reuse',
            ip: '5.6.7.8',
            ua: 'test-agent',
            meta: { test: true },
        });

        const result = await runAnomalySweep(new Date());
        const reuseAlert = result.details.find(a => a.type === 'refresh_token_reuse');
        assert.ok(reuseAlert, 'Should detect refresh token reuse');
        assert.strictEqual(reuseAlert.severity, 'high');
    });
});