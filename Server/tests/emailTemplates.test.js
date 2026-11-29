import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    renderEmail, escapeHtml, formatTaka, formatMonth,
    verifyEmailTemplate, passwordResetTemplate, groupInviteTemplate,
    statementTemplate, paymentReminderTemplate, deadlineReminderTemplate,
    genericTemplate, securityNoticeTemplate,
} from '../utils/emailTemplates.js';
import { renderMail } from '../utils/mailer.js';

const SAMPLE = [
    verifyEmailTemplate({ name: 'Rafi', verifyUrl: 'https://app.test/verify-email/abc' }),
    passwordResetTemplate({ name: 'Rafi', resetUrl: 'https://app.test/reset-password?token=abc' }),
    groupInviteTemplate({ groupName: 'Boys Mess', inviterName: 'Rabiul', joinUrl: 'https://app.test/join?code=X1', code: 'X1' }),
    statementTemplate({
        name: 'Rafi', groupName: 'Boys Mess', month: '2026-10', version: 2,
        item: { mealUnits: 42, mealCost: 520000, otherCost: 10000, totalCharge: 530000, contributions: 400000, personalPayments: 0, openingCredit: 0, closingCredit: -130000 },
        statementUrl: 'https://app.test/groups/g1/statements',
    }),
    paymentReminderTemplate({ name: 'Rafi', groupName: 'Boys Mess', month: '2026-10', amountPoisha: 130000 }),
    deadlineReminderTemplate({ name: 'Rafi', groupName: 'Boys Mess', month: '2026-10' }),
    genericTemplate({ name: 'Rafi', heading: 'Hello', message: 'Something happened', actionUrl: 'https://app.test' }),
    securityNoticeTemplate({ name: 'Rafi', message: 'Your password was changed.' }),
];

test('every mail has subject, themed html and a derived plain-text body', () => {
    for (const mail of SAMPLE) {
        assert.ok(mail.subject, 'subject');
        assert.match(mail.html, /^<!DOCTYPE html>/, 'full document');
        assert.match(mail.html, /#045029/i, 'brand primary green');
        assert.match(mail.html, /#03180d/i, 'brand dark header');
        assert.match(mail.html, /MealMate/, 'brand name in header');
        assert.ok(mail.text && mail.text.length > 20, 'plain-text alternative');
        assert.doesNotMatch(mail.text, /</, 'no markup in plain text');
        assert.doesNotMatch(mail.html, /style="[^"]*var\(--/, 'no CSS vars (email clients)');
    }
});

test('statement email shows formatted amount and direction', () => {
    const owes = SAMPLE[3];
    assert.match(owes.html, /৳1,300\.00/);
    assert.match(owes.html, /You owe/);
    assert.match(owes.html, /October 2026/);
    assert.match(owes.html, /version 2/);

    const credit = statementTemplate({ name: 'A', groupName: 'G', month: '2026-11', version: 1, item: { closingCredit: 25050 } });
    assert.match(credit.html, /You receive/);
    assert.match(credit.html, /৳250\.50/);
});

test('user content is escaped in every template', () => {
    const evil = '<script>alert(1)</script>';
    const mail = groupInviteTemplate({ groupName: evil, inviterName: evil, joinUrl: 'https://x.test/?a=1&b=2', code: evil });
    assert.doesNotMatch(mail.html, /<script>/);
    assert.match(mail.html, /&lt;script&gt;/);
    assert.match(mail.html, /a=1&amp;b=2/, 'url escaped once');
});

test('format helpers', () => {
    assert.equal(formatTaka(123450), '৳1,234.50');
    assert.equal(formatTaka(-500), '-৳5.00');
    assert.equal(formatMonth('2026-01'), 'January 2026');
    assert.equal(formatMonth('bad'), 'bad');
    assert.equal(escapeHtml(`"'<>&`), '&quot;&#39;&lt;&gt;&amp;');
});

test('outbox renderMail maps kinds and falls back to generic', () => {
    const statement = renderMail('statement', { name: 'A', groupName: 'G', month: '2026-10', version: 1, item: {} });
    assert.match(statement.subject, /October 2026 statement/);
    const fallback = renderMail('unknown_kind', { heading: 'Note', message: 'Hi' });
    assert.match(fallback.html, /Note/);
    const raw = renderEmail({ heading: 'Custom', body: '<p>Body</p>' });
    assert.match(raw, /Custom/);
});
