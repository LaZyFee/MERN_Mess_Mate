import './environment.js';
import bcrypt from 'bcrypt';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'testsecret';

let mongod;
let app;
let user;

describe('cookies (integration)', () => {
    before(async () => {
        mongod = await MongoMemoryServer.create({ instance: { dbName: 'mealmate-b4' } });
        if (mongoose.connection.readyState !== 1) {
            await mongoose.connect(mongod.getUri('mealmate-b4'));
        }
        // Import the app assembly, NOT the local entry point (index.js): the
        // entry point binds a port and starts workers/Socket.IO.
        ({ app } = await import('../../app.js'));
        const User = (await import('../../models/User.js')).default;
        user = await User.create({
            username: 'cookietest',
            email: 'cookie@example.com',
            password: await bcrypt.hash('Passw0rd1', 4),
        });
    });
    after(async () => {
        await mongoose.disconnect();
        await mongod.stop();
    });

    test('login with X-Client: web sets 3 cookies, no tokens in body', async () => {
        const res = await request(app)
            .post('/api/users/login')
            .set('X-Client', 'web')
            .send({ email: 'cookie@example.com', password: 'Passw0rd1' });
        assert.strictEqual(res.status, 200);
        assert.ok(!res.body.accessToken, 'accessToken must not be in body');
        assert.ok(!res.body.refreshToken, 'refreshToken must not be in body');
        assert.ok(res.body.user, 'user must be in body');

        const setCookie = res.headers['set-cookie'] || [];
        const cookieStr = Array.isArray(setCookie) ? setCookie.join(';') : setCookie;
        assert.ok(cookieStr.includes('mm_at='), 'mm_at cookie must be set');
        assert.ok(cookieStr.includes('HttpOnly'), 'mm_at must be HttpOnly');
        assert.ok(cookieStr.includes('mm_csrf='), 'mm_csrf cookie must be set');
        assert.ok(cookieStr.includes('refreshToken='), 'refreshToken cookie must be set');
    });

    test('login without X-Client: web returns tokens in body (back-compat)', async () => {
        const res = await request(app)
            .post('/api/users/login')
            .send({ email: 'cookie@example.com', password: 'Passw0rd1' });
        assert.strictEqual(res.status, 200);
        assert.ok(res.body.accessToken, 'accessToken must be in body');
        assert.ok(res.body.refreshToken, 'refreshToken must be in body');
    });

    test('request with only mm_at cookie is authenticated', async () => {
        // First get cookies from a web login
        const loginRes = await request(app)
            .post('/api/users/login')
            .set('X-Client', 'web')
            .send({ email: 'cookie@example.com', password: 'Passw0rd1' });

        const cookies = loginRes.headers['set-cookie'] || [];
        const cookieStr = cookies.map(c => c.split(';')[0]).join('; ');

        const res = await request(app)
            .get('/api/users/profile')
            .set('Cookie', cookieStr);
        assert.strictEqual(res.status, 200);
        assert.ok(res.body.username);
    });

    test('OTP challenge completes a web session carrying admin authentication methods', async () => {
        const { encryptSecret, generateTOTP, generateTOTPSecret } = await import('../../utils/totp.js');
        const { default: User } = await import('../../models/User.js');
        const { default: jwt } = await import('jsonwebtoken');
        const secret = generateTOTPSecret();
        const account = await User.create({
            username: 'otpuser', email: 'otp@example.com',
            password: await bcrypt.hash('ExamplePass71', 4),
            twoFactor: { enabled: true, secretEnc: encryptSecret(secret) },
        });
        const challenge = await request(app).post('/api/users/login/2fa-challenge')
            .set('X-Client', 'web').send({ email: account.email, password: 'ExamplePass71' });
        assert.equal(challenge.status, 200);
        assert.equal(challenge.body.twoFactorRequired, true);
        const login = await request(app).post('/api/users/login/2fa').set('X-Client', 'web')
            .send({ challengeToken: challenge.body.challengeToken, code: generateTOTP(secret) });
        assert.equal(login.status, 200);
        assert.equal(login.body.accessToken, undefined);
        const cookie = login.headers['set-cookie'].find(value => value.startsWith('mm_at='));
        const claims = jwt.verify(cookie.split(';')[0].slice(6), process.env.JWT_SECRET);
        assert.equal(claims.user.id, String(account._id));
        assert.deepEqual(claims.user.amr, ['pwd', 'otp']);
    });

    test('tampered cookie -> 401', async () => {
        const res = await request(app)
            .get('/api/users/profile')
            .set('Cookie', 'mm_at=tamperedtoken123');
        assert.strictEqual(res.status, 401);
    });

    test('POST without x-csrf-token while using cookies -> 403', async () => {
        const loginRes = await request(app)
            .post('/api/users/login')
            .set('X-Client', 'web')
            .send({ email: 'cookie@example.com', password: 'Passw0rd1' });
        const cookies = loginRes.headers['set-cookie'] || [];
        const cookieStr = cookies.map(c => c.split(';')[0]).join('; ');

        const res = await request(app)
            .post('/api/users/change-password')
            .set('Cookie', cookieStr)
            .set('Content-Type', 'application/json')
            .send({ currentPassword: 'Passw0rd1', newPassword: 'NewPass123' });
        assert.strictEqual(res.status, 403);
    });

    test('logout clears cookies', async () => {
        const loginRes = await request(app)
            .post('/api/users/login')
            .set('X-Client', 'web')
            .send({ email: 'cookie@example.com', password: 'Passw0rd1' });
        const cookies = loginRes.headers['set-cookie'] || [];
        const cookieStr = cookies.map(c => c.split(';')[0]).join('; ');

        const res = await request(app)
            .post('/api/users/logout')
            .set('x-csrf-token', cookies.find(c => c.startsWith('mm_csrf=')).split(';')[0].slice(8))
            .set('Cookie', cookieStr);
        assert.strictEqual(res.status, 200);

        const logoutCookies = res.headers['set-cookie'] || [];
        const logoutCookieStr = Array.isArray(logoutCookies) ? logoutCookies.join(';') : logoutCookies;
        assert.ok(logoutCookieStr.includes('mm_at='), 'mm_at cookie must be cleared');
        assert.ok(logoutCookieStr.includes('Max-Age=0'), 'mm_at must have Max-Age=0');
    });

    test('old refresh cookie after logout -> 401', async () => {
        const loginRes = await request(app)
            .post('/api/users/login')
            .set('X-Client', 'web')
            .send({ email: 'cookie@example.com', password: 'Passw0rd1' });
        const cookies = loginRes.headers['set-cookie'] || [];
        const cookieStr = cookies.map(c => c.split(';')[0]).join('; ');

        await request(app)
            .post('/api/users/logout')
            .set('x-csrf-token', cookies.find(c => c.startsWith('mm_csrf=')).split(';')[0].slice(8))
            .set('Cookie', cookieStr);

        const res = await request(app)
            .post('/api/users/refresh')
            .set('x-csrf-token', cookies.find(c => c.startsWith('mm_csrf=')).split(';')[0].slice(8))
            .set('Cookie', cookieStr);
        assert.strictEqual(res.status, 401);
    });
});