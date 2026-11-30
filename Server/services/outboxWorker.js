import NotificationOutbox from '../models/NotificationOutbox.js';
import { workersEnabled } from '../config/runtime.js';
import { isMailConfigured, sendMail, renderMail } from '../utils/mailer.js';
import { sendWaDirect, sendWaTemplate } from '../utils/whatsapp.js';

// Outbox worker — drains pending notifications after commit. Runs on an
// interval with a lease (processing + maxAttempts + backoff). Ambiguous
// provider timeouts leave the message pending for retry; dedupe keys prevent
// duplicate batches.

const isWaConfigured = () => Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID);

const LEASE_MS = Number(process.env.OUTBOX_LEASE_MS || 2 * 60 * 1000);

// Reclaim rows whose worker crashed mid-send: the lease expired while the state
// is still `processing`. They return to `pending` and become claimable again.
export const reclaimExpiredLeases = async (now = new Date()) => {
    const res = await NotificationOutbox.updateMany(
        { state: 'processing', leasedUntil: { $ne: null, $lt: now } },
        { $set: { state: 'pending', leasedUntil: null, nextAttemptAt: now } }
    );
    return res.modifiedCount;
};

/** Lease a batch of pending messages (CAS on state, lease expiry enforced). */
const leaseBatch = async (limit = 10) => {
    const now = new Date();
    await reclaimExpiredLeases(now);
    const candidates = await NotificationOutbox.find({
        state: { $in: ['pending', 'failed'] },
        nextAttemptAt: { $lte: now },
        attempts: { $lt: 5 },
    }).sort({ nextAttemptAt: 1 }).limit(limit);

    const leased = [];
    for (const m of candidates) {
        const claimed = await NotificationOutbox.findOneAndUpdate(
            { _id: m._id, state: m.state },
            {
                $set: {
                    state: 'processing',
                    leasedUntil: new Date(now.getTime() + LEASE_MS),
                    lastAttemptAt: now,
                },
                $inc: { attempts: 1 },
            },
            { new: true }
        );
        if (claimed) leased.push(claimed);
    }
    return leased;
};

const PURPOSE_TEMPLATE = {
    statement: 'statement',
    reminder: 'payment_reminder',
    deadline_reminder: 'deadline_reminder',
    group_invite: 'group_invite',
    security_notice: 'security_notice',
};

/**
 * Email body for an outbox row. Rows may either carry the template kind + data
 * (`payload.template` / `payload.templateData`) or legacy pre-rendered HTML.
 */
const renderOutboxEmail = (message) => {
    const p = message.payload || {};
    const kind = p.template || PURPOSE_TEMPLATE[String(message.purpose || '').split('_resend')[0]];
    if (kind && (p.templateData || !p.html)) {
        return renderMail(kind, { name: p.name, ...p.templateData });
    }
    return {
        subject: p.subject || 'MealMate statement',
        html: p.html || renderMail('generic', { message: p.text }).html,
        text: p.text,
    };
};

const deliver = async (message) => {
    if (message.channel === 'email') {
        if (!isMailConfigured()) {
            await NotificationOutbox.findByIdAndUpdate(message._id, { state: 'not_configured', lastError: 'Email provider not configured' });
            return;
        }
        try {
            const { subject, html, text } = renderOutboxEmail(message);
            await sendMail({ to: message.recipientEmail, subject, html, text });
            await NotificationOutbox.findByIdAndUpdate(message._id, {
                state: 'sent', processedAt: new Date(), lastError: '',
            });
        } catch (e) {
            await fail(message, e.message);
        }
    } else if (message.channel === 'whatsapp') {
        if (!isWaConfigured()) {
            await NotificationOutbox.findByIdAndUpdate(message._id, { state: 'not_configured', lastError: 'WhatsApp Cloud API not configured' });
            return;
        }
        try {
            // Check recipient consent if userId exists (Doc §13)
            if (message.userId) {
                const User = (await import('../models/User.js')).default;
                const user = await User.findById(message.userId).select('whatsappConsent').lean();
                if (user && user.whatsappConsent === false) {
                    await NotificationOutbox.findByIdAndUpdate(message._id, {
                        state: 'skipped',
                        lastError: 'Recipient opted out of automated WhatsApp messages',
                        processedAt: new Date(),
                    });
                    return;
                }
            }

            const sendResult = message.payload?.templateName
                ? await sendWaTemplate({
                    waNumber: message.recipientWa,
                    templateName: message.payload.templateName,
                    languageCode: message.payload.languageCode || 'en_US',
                    components: message.payload.components || [],
                })
                : await sendWaDirect(message.recipientWa, message.payload?.text || 'Your MealMate statement is ready.');

            if (sendResult.success) {
                await NotificationOutbox.findByIdAndUpdate(message._id, {
                    state: 'sent',
                    providerMessageId: sendResult.messageId || '',
                    processedAt: new Date(),
                    lastError: '',
                });
            } else {
                await fail(message, sendResult.error || 'Provider returned error');
            }
        } catch (e) {
            await fail(message, e.message);
        }
    } else {
        // in_app — nothing to send externally; mark delivered
        await NotificationOutbox.findByIdAndUpdate(message._id, { state: 'sent', processedAt: new Date() });
    }
};

const fail = async (message, errorText) => {
    const nextDelayMs = Math.min(30 * 60 * 1000, 30 * 1000 * 2 ** message.attempts); // 30s..30min backoff
    await NotificationOutbox.findByIdAndUpdate(message._id, {
        state: 'failed',
        lastError: String(errorText).slice(0, 300),
        nextAttemptAt: new Date(Date.now() + nextDelayMs),
    });
};

let timer = null;

export const startOutboxWorker = (intervalMs = 30 * 1000) => {
    if (timer) return;
    // Serverless / API-only hosts must not run the delivery loop (see config/runtime.js).
    // The worker itself (leaseBatch/deliver/enqueueNotification) stays fully functional
    // and outbox rows are still written by the API — they are just not drained here.
    if (!workersEnabled()) {
        console.log('[outboxWorker] not started (WORKERS_MODE=api or workers disabled)');
        return;
    }
    timer = setInterval(async () => {
        try {
            const batch = await leaseBatch();
            for (const message of batch) await deliver(message);
        } catch (e) {
            console.error('[outboxWorker] tick error:', e.message);
        }
    }, intervalMs);
};

export const stopOutboxWorker = () => {
    if (timer) clearInterval(timer);
    timer = null;
};

/**
 * Run ONE delivery pass (no interval, no timer).
 *
 * This is what a serverless host uses: the request-triggered jobs endpoint
 * (`/__jobs/run`) calls it, so outbox delivery does not require a long-lived
 * process. Why it is safe here and not in startOutboxWorker(): the interval
 * would be frozen mid-send by Vercel and could double-deliver, while a single
 * awaited pass finishes inside the request. Lease + attempts counters still
 * guard against two concurrent passes.
 *
 * Returns { reclaimed, leased, delivered } or the error message per message.
 */
export const runOutboxOnce = async (limit = 25, budgetMs = 40000) => {
    const startedAt = Date.now();
    let reclaimed = 0;
    let leased = 0;
    let delivered = 0;
    let stoppedByBudget = false;
    try {
        reclaimed = await reclaimExpiredLeases();
        // Keep pulling batches while there is work and time left. On a Vercel
        // Hobby plan this may be the ONLY drain of the day, so stopping after
        // one box of 25 would silently strand the rest.
        while (Date.now() - startedAt < budgetMs) {
            const batch = await leaseBatch(limit);
            if (!batch.length) break;
            leased += batch.length;
            for (const message of batch) {
                // Leave headroom for the response instead of being killed by maxDuration.
                if (Date.now() - startedAt > budgetMs) {
                    stoppedByBudget = true;
                    break;
                }
                await deliver(message);
                delivered += 1;
            }
            if (stoppedByBudget) break;
        }
    } catch (e) {
        return { ok: false, error: e.message, reclaimed, leased, delivered, stoppedByBudget };
    }
    return { ok: true, reclaimed, leased, delivered, stoppedByBudget };
};

/** Enqueue a single notification into the outbox. */
export const enqueueNotification = async ({
    groupId, statementId = null, membershipId = null, userId = null,
    channel, purpose = 'statement', templateVersion = 'v1', dedupeKey = null,
    recipientEmail = '', recipientWa = '', payload = {},
}) => {
    return NotificationOutbox.create({
        groupId, statementId, membershipId, userId, channel, purpose,
        templateVersion, dedupeKey, recipientEmail, recipientWa, payload,
        state: 'pending',
    });
};
