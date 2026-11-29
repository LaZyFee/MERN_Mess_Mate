// Email templates — one branded layout for every MealMate transactional mail.
//
// Visual language mirrors the app's light theme (Client/src/app/globals.css @theme):
//   --p        #045029   primary green (buttons, links, accents)
//   --p5       #ebf5d3   soft lime highlight (table headers, callouts)
//   --pale     #f0f9f4   pale green surface (badges, panels)
//   --brand-bg #03180d   dark brand panel (header bar, footer) — stays dark in both themes
//   --brand-on #9fd32a   lime accent on the dark panel
//   --bg       #f8fafc   page background
//   --bgs      #ffffff   card surface
//   --bd       #e2e8f0   borders
//   --tp       #0f172a   primary text
//   --ts       #334155   secondary text
//   --tm       #64748b   muted text
//   --tl       #94a3b8   faint text
//   --success  #16a34a  | --danger #dc2626 | --warning #d97706 | --info #0284c7
//
// Email clients are stuck on ~2010 CSS: hex values are duplicated inline (no
// CSS variables), layout is table-based, styles are inlined. Do not add
// <style> blocks or flex/grid here. Every template also returns `text` for
// clients that block HTML.
//
// Template types: verify_email, password_reset, group_invite, statement,
// payment_reminder, deadline_reminder, security_notice, generic.

const BRAND = {
    name: 'MealMate',
    primary: '#045029',
    primaryDark: '#033f20',
    pale: '#f0f9f4',
    highlight: '#ebf5d3',
    brandBg: '#03180d',
    brandFg: '#f1f6e8',
    brandMute: '#8fae98',
    brandOn: '#9fd32a',
    bg: '#f8fafc',
    surface: '#ffffff',
    border: '#e2e8f0',
    bgm: '#f1f5f9',
    tp: '#0f172a',
    ts: '#334155',
    tm: '#64748b',
    tl: '#94a3b8',
    success: '#16a34a',
    successBg: '#dcfce7',
    danger: '#dc2626',
    dangerBg: '#fee2e2',
    warning: '#d97706',
    warningBg: '#fef3c7',
    info: '#0284c7',
    infoBg: '#e0f2fe',
};

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";

const ACCENTS = {
    primary: { color: BRAND.primary, bg: BRAND.pale },
    success: { color: BRAND.success, bg: BRAND.successBg },
    warning: { color: BRAND.warning, bg: BRAND.warningBg },
    danger: { color: BRAND.danger, bg: BRAND.dangerBg },
    info: { color: BRAND.info, bg: BRAND.infoBg },
};

const KIND = {
    verify_email: { accent: 'success', badge: 'Account' },
    password_reset: { accent: 'warning', badge: 'Account security' },
    security_notice: { accent: 'info', badge: 'Security' },
    group_invite: { accent: 'primary', badge: 'Invitation' },
    statement: { accent: 'info', badge: 'Statement' },
    payment_reminder: { accent: 'warning', badge: 'Payment reminder' },
    deadline_reminder: { accent: 'warning', badge: 'Review deadline' },
    generic: { accent: 'primary', badge: 'Notification' },
};

const appName = () => process.env.APP_NAME || BRAND.name;
const appUrl = () => String(process.env.FRONTEND_URL || 'http://localhost:5174').replace(/\/+$/, '');

// ── helpers ──────────────────────────────────────────────────────────────────

export const escapeHtml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** poisha (integer) → "৳1,234.50" — the app's money format. */
export const formatTaka = (poisha) => {
    const n = Number(poisha) || 0;
    const abs = (Math.abs(n) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return n < 0 ? `-৳${abs}` : `৳${abs}`;
};

/** "2026-11" → "November 2026" (statement months are YYYY-MM). */
export const formatMonth = (month) => {
    const m = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
    if (!m) return String(month || '');
    const names = ['January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'];
    return `${names[Number(m[2]) - 1] || m[2]} ${m[1]}`;
};

/** Strip tags for the plain-text alternative (text/* is free of user HTML). */
const toText = (html) => String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|h1|h2|h3|li)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n')
    .map((line) => line.replace(/\s*\|\s*$/, '').trim())
    .join('\n')
    .trim();

// ── layout pieces ────────────────────────────────────────────────────────────

const button = (label, url, accent = 'primary') => {
    const a = ACCENTS[accent] || ACCENTS.primary;
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px;">
  <tr><td align="center" bgcolor="${a.color}" style="border-radius:10px;mso-padding-alt:14px 28px;">
    <a href="${escapeHtml(url)}" target="_blank" rel="noopener"
       style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:15px;font-weight:700;line-height:20px;color:#ffffff;text-decoration:none;border-radius:10px;">${escapeHtml(label)}</a>
  </td></tr>
</table>`;
};

/** Fallback for clients that strip links: the raw URL, wrapping safely. */
const rawLink = (url) => `<p style="margin:12px 0 0;font-size:12px;line-height:18px;color:${BRAND.tl};">
  If the button doesn't work, copy this link into your browser:<br>
  <a href="${escapeHtml(url)}" target="_blank" rel="noopener" style="color:${BRAND.primary};word-break:break-all;">${escapeHtml(url)}</a>
</p>`;

const callout = ({ title, body = '', tone = 'info' }) => {
    const a = ACCENTS[tone] || ACCENTS.info;
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0;">
  <tr><td style="padding:14px 16px;background:${a.bg};border-left:4px solid ${a.color};border-radius:8px;">
    ${title ? `<p style="margin:0 0 4px;font-family:${FONT};font-size:13px;font-weight:700;color:${a.color};">${escapeHtml(title)}</p>` : ''}
    ${body ? `<p style="margin:0;font-family:${FONT};font-size:13px;line-height:20px;color:${BRAND.ts};">${body}</p>` : ''}
  </td></tr>
</table>`;
};

const amountRow = ({ label, value, tone = 'neutral' }) => {
    const color = tone === 'danger' ? BRAND.danger : tone === 'success' ? BRAND.success : BRAND.tp;
    return `<tr>
    <td style="padding:14px 0 0;font-family:${FONT};font-size:14px;color:${BRAND.tm};">${escapeHtml(label)}</td>
    <td align="right" style="padding:14px 0 0;font-family:${FONT};font-size:20px;font-weight:800;color:${color};font-variant-numeric:tabular-nums;">${escapeHtml(value)}</td>
  </tr>`;
};

/** Key/value summary table used by statement + reminder emails. */
const detailsTable = (rows) => {
    if (!rows?.length) return '';
    const body = rows.map(([label, value]) => `<tr>
      <td style="padding:10px 0;border-bottom:1px solid ${BRAND.bg};font-family:${FONT};font-size:14px;color:${BRAND.tm};vertical-align:top;">${escapeHtml(label)}</td>
      <td align="right" style="padding:10px 0;border-bottom:1px solid ${BRAND.bg};font-family:${FONT};font-size:14px;font-weight:600;color:${BRAND.tp};font-variant-numeric:tabular-nums;">${escapeHtml(value)}</td>
    </tr>`).join('');
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0;border-top:1px solid ${BRAND.border};">${body}</table>`;
};

// ── layout ───────────────────────────────────────────────────────────────────

/**
 * The single MealMate email shell. All templates go through this.
 * @param {object} o
 * @param {string} o.heading   h1 text (plain, escaped here)
 * @param {string} [o.preheader] hidden inbox preview line
 * @param {string} [o.intro]   intro paragraph (plain)
 * @param {string} [o.body]    trusted HTML block (tables, buttons, markup)
 * @param {string} [o.accent]  primary|success|warning|danger|info
 * @param {string} [o.badge]   eyebrow label above the heading
 * @param {string} [o.footerNote] small line above the footer
 * @param {string} [o.unsubscribeUrl] optional unsubscribe link (footer)
 */
export const renderEmail = ({
    heading, preheader = '', intro = '', body = '',
    accent = 'primary', badge = '', footerNote = '', unsubscribeUrl = '',
}) => {
    const a = ACCENTS[accent] || ACCENTS.primary;
    const home = appUrl();
    const name = appName();
    const year = new Date().getFullYear();

    return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background:${BRAND.bg};-webkit-text-size-adjust:100%;">
<div style="display:none;font-size:1px;color:${BRAND.bg};line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${escapeHtml(preheader || heading)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.bg};padding:32px 12px;">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">

      <!-- Brand bar -->
      <tr><td bgcolor="${BRAND.brandBg}" style="border-radius:16px 16px 0 0;padding:20px 28px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
          <td width="44" valign="middle" align="left" style="width:44px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              <td width="34" height="34" align="center" valign="middle" bgcolor="${BRAND.brandOn}" style="width:34px;height:34px;border-radius:9px;">
                <span style="font-family:${FONT};font-size:17px;line-height:17px;color:${BRAND.brandBg};">🍽️</span>
              </td>
            </tr></table>
          </td>
          <td valign="middle" style="padding-left:12px;font-family:${FONT};font-size:18px;font-weight:800;letter-spacing:-.02em;color:${BRAND.brandFg};white-space:nowrap;">${escapeHtml(name)}</td>
          <td align="right" valign="middle" style="font-family:${FONT};font-size:10px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${BRAND.brandMute};white-space:nowrap;padding-left:12px;">Meal &amp; cost tracker</td>
        </tr></table>
      </td></tr>

      <!-- Card -->
      <tr><td bgcolor="${BRAND.surface}" style="border:1px solid ${BRAND.border};border-top:0;border-radius:0 0 16px 16px;padding:32px 28px;">
        ${badge ? `<p style="margin:0 0 10px;font-family:${FONT};font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${a.color};">${escapeHtml(badge)}</p>` : ''}
        <h1 style="margin:0 0 12px;font-family:${FONT};font-size:23px;line-height:30px;font-weight:800;letter-spacing:-.02em;color:${BRAND.tp};">${escapeHtml(heading)}</h1>
        ${intro ? `<p style="margin:0 0 18px;font-family:${FONT};font-size:15px;line-height:24px;color:${BRAND.ts};">${escapeHtml(intro)}</p>` : ''}
        <div style="font-family:${FONT};font-size:15px;line-height:24px;color:${BRAND.ts};">${body}</div>
      </td></tr>

      <!-- Footer -->
      <tr><td align="center" style="padding:24px 12px 8px;">
        ${footerNote ? `<p style="margin:0 0 10px;font-family:${FONT};font-size:12px;line-height:18px;color:${BRAND.tl};">${escapeHtml(footerNote)}</p>` : ''}
        <p style="margin:0 0 6px;font-family:${FONT};font-size:12px;line-height:18px;color:${BRAND.tl};">
          Sent by <a href="${escapeHtml(home)}" target="_blank" rel="noopener" style="color:${BRAND.primary};font-weight:600;text-decoration:none;">${escapeHtml(name)}</a>
        </p>
        <p style="margin:0;font-family:${FONT};font-size:11px;line-height:16px;color:${BRAND.tl};">
          You received this email because of activity on your ${escapeHtml(name)} account.
          ${unsubscribeUrl ? ` <a href="${escapeHtml(unsubscribeUrl)}" target="_blank" rel="noopener" style="color:${BRAND.tl};text-decoration:underline;">Unsubscribe</a>.` : ''}
        </p>
        <p style="margin:8px 0 0;font-family:${FONT};font-size:11px;color:${BRAND.border};">© ${year} ${escapeHtml(name)}</p>
      </td></tr>

    </table>
  </td></tr>
</table>
</body>
</html>`;
};

/**
 * Wrap content in the brand shell and derive the plain-text alternative.
 * @returns {{ subject: string, html: string, text: string }}
 */
const compose = (kind, { subject, heading, preheader, intro, body, footerNote, unsubscribeUrl }) => {
    const meta = KIND[kind] || KIND.generic;
    const html = renderEmail({
        heading, preheader, intro, body,
        accent: meta.accent, badge: meta.badge, footerNote, unsubscribeUrl,
    });
    return { subject, html, text: toText(html) };
};

const greeting = (name) => `Hi ${name || 'there'},`;
const team = (name) => `— The ${name} team`;

// ── templates ────────────────────────────────────────────────────────────────

export const verifyEmailTemplate = ({ name, verifyUrl, expiresHours = 24 }) => compose('verify_email', {
    subject: `${appName()} — Verify your email`,
    heading: 'Confirm your email address',
    preheader: 'One click and your MealMate account is ready.',
    intro: greeting(name),
    body: `
      <p style="margin:0 0 20px;">Thanks for joining ${escapeHtml(appName())}. Verify this address to unlock statements, reminders and group invites.</p>
      ${button('Verify my email', verifyUrl, 'success')}
      <p style="margin:14px 0 0;font-size:13px;color:${BRAND.tm};">The link is valid for ${escapeHtml(expiresHours)} hours.</p>
      ${rawLink(verifyUrl)}`,
    footerNote: "Didn't create an account? You can safely ignore this email.",
});

export const passwordResetTemplate = ({ name, resetUrl, expiresMinutes = 15 }) => compose('password_reset', {
    subject: `${appName()} — Reset your password`,
    heading: 'Reset your password',
    preheader: `Your reset link expires in ${expiresMinutes} minutes.`,
    intro: greeting(name),
    body: `
      <p style="margin:0 0 20px;">We received a request to reset the password for your ${escapeHtml(appName())} account. Choose a new password below.</p>
      ${button('Reset my password', resetUrl, 'primary')}
      <p style="margin:14px 0 0;font-size:13px;color:${BRAND.tm};">This link expires in ${escapeHtml(expiresMinutes)} minutes and can be used once.</p>
      ${callout({ title: 'Not you?', body: `If you didn't request this, no action is needed — your password stays the same. Consider <a href="${escapeHtml(`${appUrl()}/forgot-password`)}" style="color:${BRAND.primary};">resetting it</a> if you think someone has access to your email.`, tone: 'warning' })}
      ${rawLink(resetUrl)}`,
    footerNote: 'For your security, we never ask for your password by email.',
});

export const groupInviteTemplate = ({ groupName, inviterName, joinUrl, code }) => compose('group_invite', {
    subject: `${appName()} — Invitation to join "${groupName}"`,
    heading: `Join "${groupName}"`,
    preheader: `${inviterName || 'An admin'} invited you to a mess group on MealMate.`,
    intro: `${inviterName ? `${inviterName} invited you` : 'You have been invited'} to join a mess group on ${appName()}.`,
    body: `
      <p style="margin:0 0 20px;">${escapeHtml(appName())} keeps meals, shared expenses and month-end settlement in one place — no more Excel sheets.</p>
      ${code ? callout({ title: 'Invite code', body: `<span style="font-family:${MONO};font-size:16px;font-weight:700;letter-spacing:.12em;color:${BRAND.tp};">${escapeHtml(code)}</span><br>Enter this code on the Join page if the button doesn't pre-fill it.`, tone: 'primary' }) : ''}
      ${button('Join the group', joinUrl, 'primary')}
      ${rawLink(joinUrl)}`,
    footerNote: `If you don't recognise "${groupName}", you can ignore this invitation.`,
});

/**
 * Month-end statement for one member.
 * item: Statement item ({ mealUnits, mealCost, otherCost, totalCharge,
 * contributions, personalPayments, openingCredit, closingCredit, status })
 */
export const statementTemplate = ({ name, groupName, month, version, item = {}, statementUrl }) => {
    const owes = Number(item.closingCredit) < 0;
    const settled = Number(item.closingCredit) === 0;
    const closing = formatTaka(Math.abs(Number(item.closingCredit) || 0));
    const closingLabel = settled ? 'Settled' : owes ? 'You owe' : 'You receive';
    const tone = settled ? 'success' : owes ? 'danger' : 'success';
    const heading = settled ? 'All settled for this month' : owes ? 'Settlement due' : 'You have a credit';

    const rows = [
        ['Meals', `${Number(item.mealUnits) || 0} units · ${formatTaka(item.mealCost)}`],
        ['Other charges', formatTaka(item.otherCost)],
        ['Total charge', formatTaka(item.totalCharge)],
        ['Contributions', formatTaka(item.contributions)],
        ['Personal payments', formatTaka(item.personalPayments)],
        ['Opening balance', formatTaka(item.openingCredit)],
    ];

    return compose('statement', {
        subject: `${appName()} — ${formatMonth(month)} statement for ${groupName}${version > 1 ? ` (v${version})` : ''}`,
        heading,
        preheader: `${formatMonth(month)} · ${groupName} · ${closingLabel} ${closing}`,
        intro: `${name ? `${name},` : ''} your ${formatMonth(month)} statement for ${groupName} is finalized${version > 1 ? ` (version ${version} — it replaces the earlier one)` : ''}.`,
        body: `
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 4px;background:${BRAND.pale};border:1px solid ${BRAND.highlight};border-radius:12px;">
            <tr><td style="padding:18px 20px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="font-family:${FONT};font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${BRAND.tm};">${escapeHtml(formatMonth(month))}</td>
                  <td align="right" style="font-family:${FONT};font-size:12px;font-weight:700;color:${BRAND.primary};">${escapeHtml(groupName || 'Mess group')}</td>
                </tr>
                ${amountRow({ label: closingLabel, value: closing, tone })}
              </table>
            </td></tr>
          </table>
          ${detailsTable(rows)}
          ${!settled && owes ? `<p style="margin:0 0 20px;">Please settle with the group treasurer. Your outstanding balance carries forward to the next statement.</p>` : ''}
          ${!settled && !owes ? `<p style="margin:0 0 20px;">The group owes you ${closing}. The treasurer will arrange payment.</p>` : ''}
          ${statementUrl ? button('View full statement', statementUrl, 'primary') : ''}`,
        footerNote: 'Statements are immutable snapshots — a correction opens a new version.',
    });
};

/** Debtor reminder after a statement is finalized. */
export const paymentReminderTemplate = ({ name, groupName, month, amountPoisha, statementUrl }) => {
    const amount = formatTaka(amountPoisha);
    return compose('payment_reminder', {
        subject: `${appName()}: ${formatMonth(month)} payment reminder — ${groupName}`,
        heading: 'Payment reminder',
        preheader: `${amount} pending for ${formatMonth(month)} · ${groupName}`,
        intro: `${greeting(name)} your ${formatMonth(month)} statement for ${groupName} is finalized.`,
        body: `
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;background:${BRAND.warningBg};border-left:4px solid ${BRAND.warning};border-radius:8px;">
            <tr><td style="padding:16px 18px;">
              <p style="margin:0 0 4px;font-family:${FONT};font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:${BRAND.warning};">Amount due</p>
              <p style="margin:0;font-family:${FONT};font-size:26px;font-weight:800;color:${BRAND.tp};font-variant-numeric:tabular-nums;">${escapeHtml(amount)}</p>
            </td></tr>
          </table>
          <p style="margin:0 0 20px;">Please settle with the treasurer — it only takes a moment and keeps the mess fund healthy.</p>
          ${statementUrl ? button('View statement', statementUrl, 'primary') : ''}
          ${callout({ title: 'Already paid?', body: 'If you have already settled, you can ignore this reminder — your treasurer will update the record.', tone: 'info' })}`,
        footerNote: `You're receiving this because payment reminders are enabled in your ${appName()} notification settings.`,
        unsubscribeUrl: `${appUrl()}/profile`,
    });
};

/** Admin reminder: an open period is past its month end and needs closing. */
export const deadlineReminderTemplate = ({ name, groupName, month, periodUrl }) => compose('deadline_reminder', {
    subject: `${appName()}: Review deadline for ${formatMonth(month)} — ${groupName}`,
    heading: 'Month-end review is due',
    preheader: `${formatMonth(month)} for ${groupName} is still open.`,
    intro: `${greeting(name)} the ${formatMonth(month)} period for ${groupName} is open and past its month end.`,
    body: `
      <p style="margin:0 0 20px;">Review members' meal and expense submissions, then finalize the statement so everyone gets their balances.</p>
      ${periodUrl ? button('Review and close', periodUrl, 'warning') : ''}
      ${callout({ title: 'Checklist', body: 'Meals confirmed · Expenses approved · Payments verified · Then finalize the statement.', tone: 'info' })}`,
    footerNote: 'You receive this because you are an owner, manager or treasurer of this group.',
});

/** Generic notification for one-off / admin messages. */
export const genericTemplate = ({ name, heading = 'Notification', message, actionUrl, actionLabel = 'Open MealMate' }) => compose('generic', {
    subject: `${appName()} — ${heading}`,
    heading,
    intro: name ? greeting(name) : '',
    body: `
      <p style="margin:0 0 20px;">${escapeHtml(message || '')}</p>
      ${actionUrl ? button(actionLabel, actionUrl, 'primary') : ''}`,
});

/** Security notice (password changed, new sign-in, etc.). */
export const securityNoticeTemplate = ({ name, heading = 'Security update', message, actionUrl }) => compose('security_notice', {
    subject: `${appName()} — ${heading}`,
    heading,
    intro: greeting(name),
    body: `
      <p style="margin:0 0 20px;">${escapeHtml(message || '')}</p>
      ${actionUrl ? button('Review account security', actionUrl, 'info') : ''}
      ${callout({ title: "Wasn't you?", body: 'Reset your password immediately and contact support.', tone: 'danger' })}`,
    footerNote: 'Security notices are always sent for sensitive account changes.',
});
