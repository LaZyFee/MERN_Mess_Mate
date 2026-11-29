import { test, describe } from 'node:test';
import assert from 'node:assert';
import {
    canUserComment, canAdminComment, nextStatusAfterMessage,
    canTransition, isAutoCloseable, slaStage, AUTOCLOSE_HOURS,
} from '../services/supportRules.js';

const NOW = new Date('2026-11-22T12:00:00+06:00');
const base = (status, extra = {}) => ({ status, reopenCount: 0, ...extra });

describe('canUserComment matrix', () => {
    const strictCases = [
        ['open', false, 'TICKET_AWAITING_ADMIN'],
        ['answered', true, null],
        ['awaiting_admin', false, 'TICKET_AWAITING_ADMIN'],
        ['resolved', false, 'TICKET_RESOLVED'],
        ['closed', false, 'TICKET_CLOSED'],
    ];
    for (const [status, allowed, code] of strictCases) {
        test(`strict: ${status} -> ${allowed ? 'allowed' : code}`, () => {
            const r = canUserComment(base(status), { strict: true });
            assert.strictEqual(r.allowed, allowed);
            if (code) assert.strictEqual(r.code, code);
        });
    }

    test('non-strict: awaiting_admin allowed only after first admin reply', () => {
        const noReply = canUserComment(base('awaiting_admin', { firstAdminReplyAt: null }), { strict: false });
        assert.strictEqual(noReply.allowed, false);
        const replied = canUserComment(base('awaiting_admin', { firstAdminReplyAt: NOW }), { strict: false });
        assert.strictEqual(replied.allowed, true);
    });

    test('new ticket (open): user comment denied TICKET_AWAITING_ADMIN', () => {
        assert.strictEqual(canUserComment(base('open')).code, 'TICKET_AWAITING_ADMIN');
    });

    test('after admin reply: user allowed, then strict locks again', () => {
        const t = { status: 'answered', firstAdminReplyAt: NOW };
        assert.strictEqual(nextStatusAfterMessage(t, 'user'), 'awaiting_admin');
        assert.strictEqual(canUserComment({ ...t, status: 'awaiting_admin' }, { strict: true }).allowed, false);
        assert.strictEqual(canUserComment({ ...t, status: 'awaiting_admin' }, { strict: false }).allowed, true);
    });

    test('closed denied for user and admin with TICKET_CLOSED', () => {
        assert.strictEqual(canUserComment(base('closed')).code, 'TICKET_CLOSED');
        assert.strictEqual(canAdminComment(base('closed')).code, 'TICKET_CLOSED');
    });
});

describe('canAdminComment matrix', () => {
    for (const status of ['open', 'answered', 'awaiting_admin', 'resolved']) {
        test(`admin may comment on ${status}`, () => {
            assert.strictEqual(canAdminComment(base(status)).allowed, true);
        });
    }
    test('admin comment always transitions to answered', () => {
        for (const status of ['open', 'awaiting_admin', 'resolved']) {
            assert.strictEqual(nextStatusAfterMessage(base(status), 'admin'), 'answered');
        }
    });
});

describe('canTransition matrix', () => {
    // resolve
    test('user resolves from open/answered/awaiting_admin', () => {
        for (const s of ['open', 'answered', 'awaiting_admin']) {
            const r = canTransition(base(s), 'resolve', 'user', NOW);
            assert.strictEqual(r.allowed, true, s);
            assert.strictEqual(r.nextStatus, 'resolved');
        }
    });
    test('user cannot resolve from resolved/closed; admin can from any non-closed', () => {
        assert.strictEqual(canTransition(base('resolved'), 'resolve', 'user', NOW).allowed, false);
        assert.strictEqual(canTransition(base('closed'), 'resolve', 'admin', NOW).code, 'TICKET_CLOSED');
        for (const s of ['open', 'answered', 'awaiting_admin', 'resolved']) {
            assert.strictEqual(canTransition(base(s), 'resolve', 'admin', NOW).allowed, true);
        }
    });

    // close
    test('close from resolved allowed for both; user also from answered', () => {
        assert.strictEqual(canTransition(base('resolved'), 'close', 'user', NOW).allowed, true);
        assert.strictEqual(canTransition(base('resolved'), 'close', 'admin', NOW).allowed, true);
        assert.strictEqual(canTransition(base('answered'), 'close', 'user', NOW).allowed, true);
        assert.strictEqual(canTransition(base('answered'), 'close', 'admin', NOW).allowed, false);
        assert.strictEqual(canTransition(base('open'), 'close', 'user', NOW).allowed, false);
    });

    // reopen
    test('user reopen from resolved within 7 days -> awaiting_admin, reopenCount++', () => {
        const t = base('resolved', { resolvedAt: new Date(NOW.getTime() - 6 * 24 * 3600 * 1000) });
        const r = canTransition(t, 'reopen', 'user', NOW);
        assert.strictEqual(r.allowed, true);
        assert.strictEqual(r.nextStatus, 'awaiting_admin');
        assert.strictEqual(r.patch.reopenCount, 1);
    });
    test('user reopen at day 6 allowed, day 8 denied REOPEN_WINDOW_EXPIRED', () => {
        const day6 = base('resolved', { resolvedAt: new Date(NOW.getTime() - 6 * 24 * 3600 * 1000) });
        const day8 = base('resolved', { resolvedAt: new Date(NOW.getTime() - 8 * 24 * 3600 * 1000) });
        assert.strictEqual(canTransition(day6, 'reopen', 'user', NOW).allowed, true);
        assert.strictEqual(canTransition(day8, 'reopen', 'user', NOW).code, 'REOPEN_WINDOW_EXPIRED');
    });
    test('user reopen denied from closed', () => {
        const r = canTransition(base('closed'), 'reopen', 'user', NOW);
        assert.strictEqual(r.allowed, false);
        assert.strictEqual(r.code, 'TICKET_CLOSED');
    });
    test('admin reopen from closed|resolved requires a reason', () => {
        const ok = canTransition(base('closed'), 'reopen', 'admin', NOW, { reason: 'mistake' });
        assert.strictEqual(ok.allowed, true);
        assert.strictEqual(ok.nextStatus, 'answered');
        const noReason = canTransition(base('closed'), 'reopen', 'admin', NOW, {});
        assert.strictEqual(noReason.allowed, false);
    });

    // autoClose
    test('autoClose picks resolved older than 72h only', () => {
        const old = base('resolved', { resolvedAt: new Date(NOW.getTime() - (AUTOCLOSE_HOURS + 1) * 3600 * 1000) });
        const fresh = base('resolved', { resolvedAt: new Date(NOW.getTime() - 2 * 3600 * 1000) });
        assert.strictEqual(canTransition(old, 'autoClose', 'system', NOW).allowed, true);
        assert.strictEqual(canTransition(fresh, 'autoClose', 'system', NOW).allowed, false);
        assert.strictEqual(canTransition(base('open'), 'autoClose', 'system', NOW).allowed, false);
        assert.strictEqual(isAutoCloseable(old, NOW), true);
        assert.strictEqual(isAutoCloseable(fresh, NOW), false);
    });
});

describe('slaStage', () => {
    test('no alert before firstAdminReplyAt exists', () => {
        const t = { status: 'open', createdAt: NOW, firstResponseDueAt: new Date(NOW.getTime() + 24 * 3600 * 1000), firstAdminReplyAt: NOW };
        assert.strictEqual(slaStage(t, NOW), 'none');
    });
    test('75% and 100% stages', () => {
        const createdAt = NOW.getTime();
        const due = createdAt + 24 * 3600 * 1000;
        const t = { status: 'open', createdAt: new Date(createdAt), firstResponseDueAt: new Date(due), firstAdminReplyAt: null };
        assert.strictEqual(slaStage(t, new Date(createdAt + 20 * 3600 * 1000)), '75'); // 83%
        assert.strictEqual(slaStage(t, new Date(due + 1000)), '100');
        assert.strictEqual(slaStage(t, new Date(createdAt + 1000)), 'none');
    });
});
