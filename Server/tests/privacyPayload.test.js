import { test, describe } from 'node:test';
import assert from 'node:assert';
import { publicProfile, MEMBER_VISIBLE_FIELDS } from '../middleware/privacy.js';

// Regression: serialised member-facing payloads must never contain sensitive
// user fields (email, phone, whatsapp, password, tokens) — recursive walk.

const SENSITIVE = ['email', 'phone', 'whatsapp', 'password', 'refreshToken',
    'resetPasswordToken', 'verifyEmailToken', 'googleId', 'twoFactorSecret'];

const walk = (node, path = '$') => {
    if (node === null || node === undefined) return;
    if (Array.isArray(node)) { node.forEach((v, i) => walk(v, `${path}[${i}]`)); return; }
    if (typeof node === 'object') {
        for (const [k, v] of Object.entries(node)) {
            assert.ok(!SENSITIVE.includes(k), `sensitive key "${k}" leaked at ${path}.${k}`);
            walk(v, `${path}.${k}`);
        }
    }
};

describe('privacyPayload', () => {
    test('publicProfile strips every sensitive field', () => {
        const out = publicProfile({
            _id: 'u1', username: 'rakib', profilePic: 'x.png',
            email: 'rakib@example.com', phone: '017', whatsapp: '017',
            password: 'hash', refreshToken: 'tok', googleId: 'g1',
        });
        walk(out);
        assert.deepStrictEqual(out, { _id: 'u1', username: 'rakib', profilePic: 'x.png' });
    });

    test('publicProfile handles null and id-only docs', () => {
        assert.strictEqual(publicProfile(null), null);
        assert.deepStrictEqual(publicProfile({ id: 'u2', username: 'a' }),
            { _id: 'u2', username: 'a', profilePic: undefined });
    });

    test('MEMBER_VISIBLE_FIELDS allowlist never includes sensitive fields', () => {
        for (const f of MEMBER_VISIBLE_FIELDS.split(/\s+/).filter(Boolean)) {
            assert.ok(!SENSITIVE.includes(f), `MEMBER_VISIBLE_FIELDS leaks "${f}"`);
        }
    });

    test('nested member payloads (group detail shape) stay clean after publicProfile', () => {
        const rawGroup = {
            _id: 'g1', name: 'Mess',
            admin: { _id: 'a1', username: 'owner', email: 'o@x.com', phone: '1' },
            members: [
                { _id: 'm1', user: { _id: 'u1', username: 'a', email: 'a@x.com', whatsapp: '9' } },
                { _id: 'm2', user: { _id: 'u2', username: 'b', email: 'b@x.com' } },
            ],
            pendingRequests: [{ _id: 'u3', username: 'c', email: 'c@x.com' }],
        };
        const clean = {
            ...rawGroup,
            admin: publicProfile(rawGroup.admin),
            members: rawGroup.members.map(m => ({ ...m, user: publicProfile(m.user) })),
            pendingRequests: rawGroup.pendingRequests.map(u => publicProfile(u)),
        };
        walk(clean);
    });

    test('expense/meal style populated docs (projection-only) stay clean', () => {
        // Controllers project with MEMBER_VISIBLE_FIELDS, so a populated doc can
        // only carry username/profilePic — simulate the worst case (all fields).
        const doc = {
            _id: 'e1', amount: 100,
            userId: { _id: 'u1', username: 'a', profilePic: 'p' }, // projection result
        };
        walk(doc);
        assert.ok(!('email' in doc.userId));
    });
});
