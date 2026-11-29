import { test, describe } from 'node:test';
import assert from 'node:assert';
import {
    needsAnonymisation,
    anonymisationPatch,
    ticketRetentionCutoff,
    auditRetentionCutoff,
    REMOVED,
    RETENTION_TICKET_MONTHS,
    RETENTION_AUDIT_MONTHS,
} from '../services/retentionRules.js';

const NOW = new Date('2026-11-23T00:00:00Z');
const monthsAgo = (n) => new Date(new Date(NOW).getTime() - n * 30 * 24 * 3600 * 1000);

describe('retention cutoffs', () => {
    test('ticket cutoff is 18 months back', () => {
        assert.strictEqual(ticketRetentionCutoff(NOW).getTime(), monthsAgo(18).getTime());
        assert.strictEqual(RETENTION_TICKET_MONTHS, 18);
    });
    test('audit cutoff is 24 months back', () => {
        assert.strictEqual(auditRetentionCutoff(NOW).getTime(), monthsAgo(24).getTime());
        assert.strictEqual(RETENTION_AUDIT_MONTHS, 24);
    });
});

describe('needsAnonymisation matrix', () => {
    test('closed ticket past 18 months -> yes', () => {
        const t = { status: 'closed', closedAt: monthsAgo(19) };
        assert.strictEqual(needsAnonymisation(t, NOW), true);
    });
    test('closed ticket inside 18 months -> no', () => {
        const t = { status: 'closed', closedAt: monthsAgo(17) };
        assert.strictEqual(needsAnonymisation(t, NOW), false);
    });
    test('resolved (unclosed) ticket uses resolvedAt and past cutoff -> yes', () => {
        const t = { status: 'resolved', resolvedAt: monthsAgo(20) };
        assert.strictEqual(needsAnonymisation(t, NOW), true);
    });
    test('open/answered/awaiting_admin tickets are never anonymised', () => {
        for (const status of ['open', 'answered', 'awaiting_admin']) {
            assert.strictEqual(needsAnonymisation({ status, closedAt: monthsAgo(30) }, NOW), false);
        }
    });
    test('boundary: exactly at cutoff (<=) is eligible', () => {
        const t = { status: 'closed', closedAt: ticketRetentionCutoff(NOW) };
        assert.strictEqual(needsAnonymisation(t, NOW), true);
    });
    test('null/missing ticket -> no', () => {
        assert.strictEqual(needsAnonymisation(null, NOW), false);
        assert.strictEqual(needsAnonymisation({ status: 'closed' }, NOW), false);
    });
});

describe('anonymisationPatch', () => {
    test('strips identity and free text, keeps counters, marks anonymisedAt', () => {
        const patch = anonymisationPatch(NOW);
        assert.strictEqual(patch.userId, null);
        assert.strictEqual(patch.assignedAdminId, null);
        assert.strictEqual(patch.subject, REMOVED);
        assert.strictEqual(patch.resolutionNote, REMOVED);
        assert.strictEqual(patch['rating.comment'], REMOVED);
        assert.strictEqual(patch.contextSnapshot, null);
        assert.strictEqual(patch.anonymisedAt.getTime(), NOW.getTime());
        assert.ok(!('reopenCount' in patch), 'reopenCount must not be reset');
        assert.ok(!('ticketNo' in patch), 'ticketNo must survive');
    });
});
