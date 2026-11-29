import nodemailer from 'nodemailer';
import {
    renderEmail,
    verifyEmailTemplate,
    passwordResetTemplate,
    groupInviteTemplate,
    statementTemplate,
    paymentReminderTemplate,
    deadlineReminderTemplate,
    genericTemplate,
    securityNoticeTemplate,
} from './emailTemplates.js';

const createSmtpTransport = () => nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        : undefined,
});

let transporter;
export const isMailConfigured = () => Boolean(process.env.BREVO_API_KEY || process.env.SMTP_HOST);

const FROM_NAME = () => process.env.BREVO_SENDER_NAME || 'MealMate';
const REPLY_TO = () => process.env.MAIL_REPLY_TO || process.env.BREVO_SENDER_EMAIL || '';

// Brevo API key may be stored as base64-encoded JSON {"api_key":"..."}; decode it
// so a mis-encoded value still works instead of producing HTTP 401s.
const resolveBrevoApiKey = () => {
    const raw = process.env.BREVO_API_KEY || '';
    if (!raw) return '';
    // Already a raw key (Brevo keys start with xkeysib-)
    if (/^xkeysib-/.test(raw)) return raw;
    // Try base64 → JSON { api_key }
    try {
        const decoded = Buffer.from(raw, 'base64').toString('utf8');
        const parsed = JSON.parse(decoded);
        if (parsed.api_key) return parsed.api_key;
    } catch { /* fall through — return raw as-is */ }
    return raw;
};

/**
 * Send one transactional email.
 * `html` should come from emailTemplates.js; pass the matching `text` too so
 * clients that block HTML still get a readable message.
 */
export const sendMail = async ({ to, subject, html, text }) => {
    const plain = text || String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const apiKey = resolveBrevoApiKey();
    if (apiKey) {
        const email = process.env.BREVO_SENDER_EMAIL;
        if (!email || !/^[^\s<>@]+@[^\s<>@]+$/.test(email)) {
            throw new Error('Set BREVO_SENDER_EMAIL to the verified sender address.');
        }
        const response = await fetch('https://api.brevo.com/v3/smtp/email', {
            method: 'POST',
            headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                sender: { email, name: FROM_NAME() },
                to: [{ email: to }],
                subject,
                htmlContent: html,
                textContent: plain,
                ...(REPLY_TO() ? { replyTo: { email: REPLY_TO() } } : {}),
            }),
            signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) {
            let bodyText = '';
            try { bodyText = await response.text(); } catch { bodyText = '<unreadable>'; }
            console.error('[mailer] Brevo rejected email:', {
                status: response.status,
                statusText: response.statusText,
                body: bodyText,
                sender: email,
                to,
            });
            throw new Error(`Brevo rejected the email (HTTP ${response.status}): ${bodyText}`);
        }
        return true;
    }
    if (!process.env.SMTP_HOST) {
        console.warn('[mailer] SMTP not configured — skipping email:', subject);
        return false;
    }
    transporter ??= createSmtpTransport();
    const from = process.env.MAIL_FROM || 'MealMate <no-reply@mealmate.app>';
    await transporter.sendMail({
        from, to, subject, html, text: plain,
        ...(REPLY_TO() ? { replyTo: REPLY_TO() } : {}),
    });
    return true;
};

/**
 * Build the { subject, html, text } payload for an outbox row (no send).
 * Outbox delivery calls sendMail with these fields.
 */
export const renderMail = (kind, data = {}) => {
    const builders = {
        statement: statementTemplate,
        payment_reminder: paymentReminderTemplate,
        deadline_reminder: deadlineReminderTemplate,
        group_invite: groupInviteTemplate,
        verify_email: verifyEmailTemplate,
        password_reset: passwordResetTemplate,
        security_notice: securityNoticeTemplate,
        generic: genericTemplate,
    };
    const build = builders[kind] || genericTemplate;
    return build(data);
};

export { renderEmail };

export const sendPasswordResetEmail = (user, token) => {
    const { subject, html, text } = passwordResetTemplate({
        name: user.username,
        resetUrl: `${process.env.FRONTEND_URL}/reset-password?token=${token}`,
        expiresMinutes: 15,
    });
    return sendMail({ to: user.email, subject, html, text });
};

export const sendVerificationEmail = (user, token) => {
    const { subject, html, text } = verifyEmailTemplate({
        name: user.username,
        verifyUrl: `${process.env.FRONTEND_URL}/verify-email/${encodeURIComponent(token)}`,
    });
    return sendMail({ to: user.email, subject, html, text });
};

export const sendGroupInviteEmail = (email, groupName, inviterName, code) => {
    const { subject, html, text } = groupInviteTemplate({
        groupName,
        inviterName,
        code,
        joinUrl: `${process.env.FRONTEND_URL}/join?code=${code}`,
    });
    return sendMail({ to: email, subject, html, text });
};
