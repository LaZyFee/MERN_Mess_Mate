"use client";

/**
 * One expense — a ledger entry.
 * Collapsed: status, title, date/period, amount. Expanded: the lines as a
 * ledger (description ····· amount), payers, receipts and workflow actions.
 * The left rail shows state: warning = awaiting approval, danger = rejected,
 * success = approved.
 */
import { useMemo, useState } from "react";
import { LuChevronDown, LuPaperclip, LuWallet } from "react-icons/lu";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { formatDay, formatMonth } from "@/lib/utils/format";
import { useT } from "@/lib/i18n/LangProvider";
import { useMoney } from "@/lib/hooks/useMoney";
import { LedgerRow } from "../GroupUI";
import ExpenseActions from "./ExpenseActions";
import ReceiptsPanel from "./ReceiptsPanel";
import { memberName } from "./expenseHelpers";

const RAIL = {
  submitted: "border-l-(--warning)",
  approved: "border-l-(--success)",
  rejected: "border-l-(--danger)",
  reversed: "border-l-(--bd3)",
  draft: "border-l-(--bd2)",
};

function shortId(value) {
  const text = String(value || "");
  return text.length > 8 ? `${text.slice(0, 4)}…${text.slice(-4)}` : text;
}

export default function ExpenseCard({ groupId, expense, memberships = [], canTreasurer, onChanged }) {
  const t = useT();
  const { lang, fmt, n } = useMoney();
  const [open, setOpen] = useState(false);
  const lines = Array.isArray(expense.lines) ? expense.lines : [];
  const receipts = (expense.attachments || expense.receipts || []).length;
  const title = expense.description || expense.supplierName || lines[0]?.description || t("exp.fallbackTitle");

  // Build a membership lookup by _id so payer IDs resolve to display names
  const membershipById = useMemo(() => new Map(memberships.map((m) => [String(m._id), m])), [memberships]);

  const payerName = (memberId) => {
    const m = membershipById.get(String(memberId));
    return m ? memberName(m) : `Member ${shortId(memberId)}`;
  };

  const meta = [
    expense.date ? formatDay(String(expense.date).slice(0, 10), lang) : "",
    expense.costPeriod ? formatMonth(expense.costPeriod, lang) : "",
    expense.receiptReference || "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <article
      className={`min-w-0 overflow-hidden rounded-2xl border border-(--bd) border-l-4 bg-(--bgs) ${RAIL[expense.status] || RAIL.draft
        }`}
    >
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-start gap-3 px-3.5 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-(--p)/50"
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge type="expense" status={expense.status} />
            {expense.isPayable && (
              <span className="rounded-full bg-(--warning-bg) px-2 py-0.5 text-xs font-semibold text-(--warning)">
                {t("exp.payable")}
              </span>
            )}
            {lines.length > 1 && (
              <span className="text-xs text-(--tm)">{t("exp.lineCount", { count: n(lines.length) })}</span>
            )}
            {receipts > 0 && (
              <span className="inline-flex items-center gap-0.5 text-xs text-(--tm)">
                <LuPaperclip size={11} aria-hidden="true" /> {n(receipts)}
              </span>
            )}
          </span>
          <span className="mt-1.5 block truncate text-[15px] font-bold text-(--tp)">{title}</span>
          {meta && <span className="mt-0.5 block truncate text-xs text-(--tm)">{meta}</span>}
        </span>

        <span className="flex shrink-0 flex-col items-end gap-1">
          <span className="text-base font-extrabold tabular-nums text-(--tp)">{fmt(expense.amount)}</span>
          <LuChevronDown
            size={16}
            className={`text-(--tm) transition-transform ${open ? "rotate-180" : ""}`}
            aria-label={open ? t("exp.hide") : t("exp.details")}
          />
        </span>
      </button>

      {open && (
        <div className="space-y-3 border-t border-(--bd) px-3.5 py-3">
          {expense.rejectionReason && (
            <p className="rounded-xl bg-(--danger-bg) px-3 py-2 text-xs leading-relaxed text-(--danger)">
              {t("exp.rejectedReason", { reason: expense.rejectionReason })}
            </p>
          )}

          {lines.length > 0 && (
            <div className="rounded-xl bg-(--bg) px-3 py-1.5">
              {lines.map((line, index) => (
                <LedgerRow
                  key={line._id || index}
                  label={line.description || line.categoryName || line.category || t("exp.lineFallback")}
                  hint={line.splitMode ? t(`split.${line.splitMode}`) : undefined}
                  value={fmt(line.amount)}
                />
              ))}
              {lines.length > 1 && (
                <LedgerRow
                  label={t("exp.total")}
                  value={fmt(expense.amount)}
                  emphasis
                  className="mt-1 border-t border-(--bd) pt-2"
                />
              )}
            </div>
          )}

          {Array.isArray(expense.payers) && expense.payers.length > 0 && (
            <div className="flex items-start gap-2 text-xs text-(--tm)">
              <LuWallet size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0">
                {t("exp.payers")}:{" "}
                {expense.payers.map((payer) => `${payerName(payer.memberId)} — ${fmt(payer.amount)}`).join(", ")}
              </span>
            </div>
          )}

          <ReceiptsPanel groupId={groupId} expense={expense} onUploaded={() => onChanged?.()} />
          <ExpenseActions groupId={groupId} expense={expense} canTreasurer={canTreasurer} onChanged={onChanged} />
        </div>
      )}
    </article>
  );
}