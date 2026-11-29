import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    isQuietHours, selectDebtorTargets, reminderDedupeKey, shouldSendReminder, buildReminderText,
} from '../services/reminderRules.js';

// Pure rules for post-finalize debtor reminders (S5.3)

const user = (id, extra = {}) => ({ _id: id, email: `${id}@x.test`, whatsapp: '', whatsappConsent: true, ...extra });

describe('Debtor reminders (S5.3)', () => {
    test('quiet hours handle wrap-around windows', () => {
        const at = (h, m = 0) => new Date(2026, 0, 1, h, m);
        assert.equal(isQuietHours(at(23), { from: '22:00', to: '07:00' }), true);
        assert.equal(isQuietHours(at(2), { from: '22:00', to: '07:00' }), true);
        assert.equal(isQuietHours(at(12), { from: '22:00', to: '07:00' }), false);
        assert.equal(isQuietHours(at(6, 59), { from: '22:00', to: '07:00' }), true);
        assert.equal(isQuietHours(at(7), { from: '22:00', to: '07:00' }), false);
        assert.equal(isQuietHours(at(13), { from: '12:00', to: '14:00' }), true);
        assert.equal(isQuietHours(at(13), { from: 'bad', to: '14:00' }), false);
    });

    test('only owing members above the threshold are selected', () => {
        const items = [
            { membershipId: 'a', closingCredit: -5000, displayName: 'A' },
            { membershipId: 'b', closingCredit: 3000, displayName: 'B' },
            { membershipId: 'c', closingCredit: 0, displayName: 'C' },
            { membershipId: 'd', closingCredit: -99, displayName: 'D' },
        ];
        const memberships = new Map([
            ['a', { user: user('u1') }],
            ['b', { user: user('u2') }],
            ['c', { user: user('u3') }],
            ['d', { user: user('u4') }],
        ]);
        const targets = selectDebtorTargets({ items, membershipsByItemId: memberships, now: new Date(2026, 0, 1, 12, 0) });
        assert.deepEqual(targets.map(t => t.membershipId), ['a']);
        assert.equal(targets[0].amountPoisha, 5000);
        assert.deepEqual(targets[0].channels, ['email']);
    });

    test('consent, opt-out and quiet hours gate channels', () => {
        const items = [{ membershipId: 'a', closingCredit: -1000 }];
        const afternoon = new Date(2026, 0, 1, 12, 0); // local wall-clock → never quiet hours

        const waNoConsent = new Map([['a', { user: user('u1', { whatsapp: '8801700000000', whatsappConsent: false }) }]]);
        assert.deepEqual(selectDebtorTargets({ items, membershipsByItemId: waNoConsent, now: afternoon })[0].channels, ['email']);

        const waConsent = new Map([['a', { user: user('u1', { whatsapp: '8801700000000' }) }]]);
        assert.deepEqual(selectDebtorTargets({ items, membershipsByItemId: waConsent, now: afternoon })[0].channels, ['whatsapp', 'email']);

        const optedOut = new Map([['a', { user: user('u1') }]]);
        const prefsOff = new Map([['u1', { types: { payment_reminder: false } }]]);
        assert.deepEqual(selectDebtorTargets({ items, membershipsByItemId: optedOut, prefsByUserId: prefsOff, now: afternoon }), []);

        const quiet = new Map([['u1', { quietHours: { from: '11:00', to: '13:00' } }]]);
        assert.deepEqual(selectDebtorTargets({ items, membershipsByItemId: optedOut, prefsByUserId: quiet, now: afternoon }), []);
        const notQuiet = new Map([['u1', { quietHours: { from: '22:00', to: '07:00' } }]]);
        assert.equal(selectDebtorTargets({ items, membershipsByItemId: optedOut, prefsByUserId: notQuiet, now: afternoon }).length, 1);

        const noContact = new Map([['a', { user: { _id: 'u1', email: '', whatsapp: '' } }]]);
        assert.deepEqual(selectDebtorTargets({ items, membershipsByItemId: noContact, now: afternoon }), []);

        const placeholder = new Map([['a', { user: null }]]);
        assert.deepEqual(selectDebtorTargets({ items, membershipsByItemId: placeholder, now: afternoon }), []);
    });

    test('dedupe key is stable per statement revision + member + channel', () => {
        const base = { groupId: 'g1', month: '2026-01', membershipId: 'm1', channel: 'email' };
        assert.equal(reminderDedupeKey({ ...base, version: 1 }), 'reminder:g1:2026-01:1:m1:email');
        assert.notEqual(reminderDedupeKey({ ...base, version: 1 }), reminderDedupeKey({ ...base, version: 2 }));
        assert.notEqual(reminderDedupeKey({ ...base, version: 1 }), reminderDedupeKey({ ...base, version: 1, channel: 'whatsapp' }));
    });

    test('cadence starts after month close and stops at maxReminders', () => {
        const feb20 = new Date('2026-02-20T00:00:00.000Z');
        const feb2 = new Date('2026-02-02T00:00:00.000Z');
        assert.equal(shouldSendReminder({ month: '2026-01', version: 1, now: feb20 }), true, 'day 19 of February is due');
        assert.equal(shouldSendReminder({ month: '2026-02', version: 1, now: feb20 }), false, 'month not closed yet');
        assert.equal(shouldSendReminder({ month: '2026-01', version: 0, now: feb20 }), false, 'only finalized statements');
        assert.equal(shouldSendReminder({ month: '2026-01', version: 1, now: feb20, attemptsSent: 3 }), false, 'cap reached');
        assert.equal(shouldSendReminder({ month: '2026-01', version: 1, now: feb2, attemptsSent: 0, intervalDays: 7 }), true, 'ready 1 day after close');
        assert.equal(shouldSendReminder({ month: '2026-01', version: 1, now: new Date('2026-02-01T00:00:00.000Z'), attemptsSent: 0 }), false, 'not before 1 day');
        assert.equal(shouldSendReminder({ month: '2026-01', version: 1, now: new Date('2026-02-09T00:00:00.000Z'), attemptsSent: 1, intervalDays: 7 }), true, '7 days after close for the 2nd reminder');
    });

    test('reminder text renders taka with two decimals', () => {
        const text = buildReminderText({ groupName: 'Mess A', displayName: 'Rahim', month: '2026-01', amountPoisha: 125050 });
        assert.match(text, /Rahim/);
        assert.match(text, /2026-01/);
        assert.match(text, /৳1250\.50/);
    });
});
