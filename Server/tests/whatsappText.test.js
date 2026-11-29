import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildStatementWaText, normalizeWaNumber, buildWaLink } from '../utils/whatsapp.js';

const ITEM = {
    displayName: 'Rafi',
    mealUnits: 42,
    mealCost: 520000,
    otherCost: 10000,
    totalCharge: 530000,
    contributions: 400000,
    personalPayments: 0,
    openingCredit: 0,
    closingCredit: -130000,
    status: 'owes',
};

test('statement WA text renders the frozen snapshot with wa markup', () => {
    const text = buildStatementWaText({ groupName: 'Boys Mess', month: '2026-10', version: 2, item: ITEM });
    assert.match(text, /📋 \*Boys Mess\* — October 2026 bill/);
    assert.match(text, /_\(version 2\)_/, 'superseded version is called out');
    assert.match(text, /Meals: 42 units → ৳5,200.00/);
    assert.match(text, /Total charge: \*৳5,300.00\*/);
    assert.match(text, /🔴 You owe: \*৳1,300.00\*/);
    assert.doesNotMatch(text, /Paid to suppliers/, 'zero personal payments are omitted');
    assert.doesNotMatch(text, /<|>/, 'no HTML in a WhatsApp message');
});

test('credit and settled balances read differently', () => {
    const credit = buildStatementWaText({ groupName: 'G', month: '2026-01', version: 1, item: { ...ITEM, closingCredit: 25050 } });
    assert.match(credit, /🟢 You receive: \*৳250\.50\*/);
    assert.doesNotMatch(credit, /version/, 'first version has no version note');

    const settled = buildStatementWaText({ groupName: 'G', month: '2026-01', version: 1, item: { ...ITEM, closingCredit: 0 } });
    assert.match(settled, /✅ All settled/);
});

test('personal payments appear when non-zero', () => {
    const text = buildStatementWaText({ groupName: 'G', month: '2026-01', version: 1, item: { ...ITEM, personalPayments: 25000 } });
    assert.match(text, /Paid to suppliers: ৳250\.00/);
});

test('local BD numbers are promoted to country code', () => {
    assert.equal(normalizeWaNumber('01712345678'), '8801712345678');
    assert.equal(normalizeWaNumber('+8801712345678'), '8801712345678');
    assert.equal(normalizeWaNumber('880 1712-345678'), '8801712345678');
    assert.equal(normalizeWaNumber('12345'), null);
    assert.equal(normalizeWaNumber(''), null);
});

test('wa.me link pre-fills the message', () => {
    const link = buildWaLink('01712345678', 'Hi *Rafi*\nYou owe ৳1,300.00');
    assert.match(link, /^https:\/\/wa\.me\/8801712345678\?text=/);
    const encoded = link.split('text=')[1];
    assert.equal(decodeURIComponent(encoded), 'Hi *Rafi*\nYou owe ৳1,300.00');
    assert.equal(buildWaLink('bad', 'x'), null);
});
