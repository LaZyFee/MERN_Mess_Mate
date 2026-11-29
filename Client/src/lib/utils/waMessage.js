/**
 * WhatsApp bill text — client mirror of Server/utils/whatsapp.js
 * `buildStatementWaText`. Used when the owner edits a message in the composer,
 * so the text he sends is regenerated locally instead of round-tripping.
 *
 * Both sides must render the same fields in the same order; if you change the
 * layout here, change it there too.
 *
 * WhatsApp markup is *bold* and _italic_ (no HTML). Numbers stay in Latin digits
 * on purpose: Bengali digits make amounts hard to copy into bKash/Nagad.
 */

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "2026-10" → "October 2026" */
export function waMonthName(month) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(month || ""));
  if (!match) return String(month || "");
  return `${MONTHS[Number(match[2]) - 1] || match[2]} ${match[1]}`;
}

/** integer poisha → "৳1,234.50" */
export function waTaka(poisha) {
  const value = Math.round(Number(poisha) || 0) / 100;
  return `৳${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * @param {object} o
 * @param {string} o.groupName
 * @param {string} o.month        "YYYY-MM"
 * @param {number} [o.version]
 * @param {object} o.item         frozen statement item
 * @param {string} [o.closingLabel] override the trailing "Please settle…" line
 */
export function buildStatementWaText({ groupName = "your mess group", month, version, item = {}, closingLabel } = {}) {
  const closing = Number(item.closingCredit) || 0;
  const lines = [
    `📋 *${groupName}* — ${waMonthName(month)} bill`,
    `Hi ${item.displayName || "there"}, your final statement is ready.${version > 1 ? ` _(version ${version})_` : ""}`,
    "",
    `🍽 Meals: ${Number(item.mealUnits) || 0} units → ${waTaka(item.mealCost)}`,
    `🧾 Other charges: ${waTaka(item.otherCost)}`,
    `📊 Total charge: *${waTaka(item.totalCharge)}*`,
    `💳 Paid / contributed: ${waTaka(item.contributions)}`,
  ];
  if (Number(item.personalPayments)) lines.push(`🤝 Paid to suppliers: ${waTaka(item.personalPayments)}`);
  lines.push("");
  if (closing < 0) lines.push(`🔴 You owe: *${waTaka(-closing)}*`);
  else if (closing > 0) lines.push(`🟢 You receive: *${waTaka(closing)}*`);
  else lines.push("✅ All settled — nothing due");
  lines.push("", closingLabel || "Please settle with the treasurer. — sent via MealMate");
  return lines.join("\n");
}

/** wa.me link for a number already normalized to country-code digits. */
export function waLink(number, text) {
  const digits = String(number || "").replace(/\D/g, "");
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text || "")}`;
}

/**
 * Best-effort clipboard copy. `navigator.clipboard` needs a secure context
 * (https or localhost); fall back to a hidden textarea so the button still works
 * when the app is opened over plain http on a LAN IP.
 */
export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}
