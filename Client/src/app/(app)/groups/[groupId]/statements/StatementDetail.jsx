"use client";

/**
 * One finalized statement (redesigned).
 *  - Totals read as a ledger: total meals, meal expenses, other expenses, then
 *    the meal rate as the emphasized result line.
 *  - Members: mobile = expandable ledger cards, md+ = compact table.
 *  - Version chips and policy snapshot are unchanged in behaviour.
 */
import { useState } from "react";
import { LuCalendarDays, LuChevronDown, LuReceiptText } from "react-icons/lu";
import Button from "@/components/shared/Button";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { formatDay } from "@/lib/utils/format";
import { useT } from "@/lib/i18n/LangProvider";
import { useMoney } from "@/lib/hooks/useMoney";
import { EmptyState, LedgerRow, SectionCard } from "../GroupUI";
import ExplainBillDrawer from "./ExplainBillDrawer";
import WappComposer from "./WappComposer";

const SHARE_ROLES = ["owner", "manager", "treasurer"];

const COLUMNS = [
  { key: "mealUnits", labelKey: "stmt.colMeals", numeric: true },
  { key: "mealCost", labelKey: "stmt.colMealCost", money: true },
  { key: "otherCost", labelKey: "stmt.colOther", money: true },
  { key: "totalCharge", labelKey: "stmt.colTotal", money: true },
  { key: "contributions", labelKey: "stmt.colPaid", money: true },
  { key: "closingCredit", labelKey: "stmt.colClosing", money: true },
];

const CLOSING_CLASS = { settled: "text-(--success)", owes: "text-(--danger)" };
const CLOSING_RAIL = { settled: "border-l-(--bd3)", owes: "border-l-(--danger)", receives: "border-l-(--success)" };

function cellValue(item, column, fmt, n) {
  const value = item[column.key];
  if (column.key === "mealUnits") return n(Number(value || 0));
  if (column.money) return fmt(value);
  return value ?? "—";
}

export default function StatementDetail({
  statement,
  versions = [],
  activeVersionId,
  onSelectVersion,
  groupId,
  groupName,
  myRole = "member",
  shareRows = null,
}) {
  const t = useT();
  const { lang, fmt, n } = useMoney();
  const [explain, setExplain] = useState(null);

  if (!statement) {
    return (
      <div className="rounded-2xl border border-(--bd) bg-(--bgs)">
        <EmptyState icon={LuReceiptText} title={t("stmt.selectMonth")} body={t("stmt.noStatementsHint")} />
      </div>
    );
  }

  const items = Array.isArray(statement.items) ? statement.items : [];
  const currentVersionId = activeVersionId || statement._id;

  return (
    <div className="min-w-0 space-y-4">
      <SectionCard
        icon={LuReceiptText}
        title={t("stmt.tabStatements")}
        subtitle={t("stmt.finalizedOn", {
          date: statement.finalizedAt ? formatDay(String(statement.finalizedAt).slice(0, 10), lang) : "—",
          v: n(statement.version),
        })}
      >
        <LedgerRow label={t("stmt.totalMeals")} value={n(Number(statement.totalMeals || 0))} />
        <LedgerRow label={t("stmt.mealExpenses")} value={fmt(statement.mealExpenses)} />
        <LedgerRow label={t("stmt.otherExpenses")} value={fmt(statement.otherExpenses)} />
        <LedgerRow
          label={t("stmt.mealRate")}
          value={statement.mealRate != null ? fmt(statement.mealRate) : "—"}
          emphasis
          className="mt-1 border-t border-(--bd) pt-2.5"
        />
      </SectionCard>

      {versions.length > 1 && (
        <div className="min-w-0">
          <p className="mb-1.5 text-xs font-semibold text-(--tm)">{t("stmt.versions")}</p>
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {versions.map((version) => {
              const active = String(version._id) === String(currentVersionId);
              return (
                <button
                  key={version._id}
                  type="button"
                  onClick={() => onSelectVersion?.(version)}
                  aria-pressed={active}
                  className={`flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--p)/50 ${active ? "border-(--p) bg-(--pale) text-(--p)" : "border-(--bd) bg-(--bgs) text-(--ts)"
                    }`}
                >
                  <span className="text-sm font-bold">v{n(version.version)}</span>
                  <span className="text-xs opacity-80">
                    {version.state === "superseded" ? t("stmt.superseded") : t("stmt.current")}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Mobile: expandable ledger cards */}
      <div className="space-y-2 md:hidden">
        {items.length === 0 ? (
          <p className="rounded-2xl bg-(--bgm) px-3 py-3 text-sm text-(--tm)">{t("overview.noCharges")}</p>
        ) : (
          items.map((item) => (
            <details
              key={item.membershipId}
              className={`group overflow-hidden rounded-2xl border border-(--bd) border-l-4 bg-(--bgs) ${CLOSING_RAIL[item.status] || CLOSING_RAIL.settled
                }`}
            >
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-2 px-3.5">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold text-(--tp)">{item.displayName}</span>
                  <span className="mt-0.5 block text-xs text-(--tm)">
                    {t("stmt.colMeals")}: {cellValue(item, COLUMNS[0], fmt, n)}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className={`text-base font-extrabold tabular-nums ${CLOSING_CLASS[item.status] || "text-(--p)"}`}>
                    {fmt(item.closingCredit)}
                  </span>
                  <LuChevronDown size={15} className="text-(--tm) transition-transform group-open:rotate-180" aria-hidden="true" />
                </span>
              </summary>
              <div className="border-t border-(--bd) px-3.5 py-2.5">
                {COLUMNS.slice(0, 5).map((column) => (
                  <LedgerRow key={column.key} label={t(column.labelKey)} value={cellValue(item, column, fmt, n)} />
                ))}
                <LedgerRow
                  label={t("stmt.colClosing")}
                  value={fmt(item.closingCredit)}
                  emphasis
                  trailing={<StatusBadge type="statement_item" status={item.status} />}
                  className="mt-1 border-t border-(--bd) pt-2"
                />
                <Button
                  size="md"
                  variant="outline"
                  className="mt-2 rounded-xl"
                  isFullWidth
                  leftIcon={<LuReceiptText size={14} />}
                  onClick={() => setExplain(item)}
                >
                  {t("stmt.explainMyBill")}
                </Button>
              </div>
            </details>
          ))
        )}
      </div>

      {/* Desktop: compact table */}
      <div className="hidden overflow-x-auto rounded-2xl border border-(--bd) bg-(--bgs) md:block">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-(--bd) bg-(--bgm) text-left text-xs text-(--tm)">
              <th scope="col" className="sticky left-0 z-10 bg-(--bgm) px-3 py-2.5 font-semibold">
                {t("stmt.member")}
              </th>
              {COLUMNS.map((column) => (
                <th key={column.key} scope="col" className="px-3 py-2.5 text-right font-semibold">
                  {t(column.labelKey)}
                </th>
              ))}
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">{t("stmt.status")}</th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                <span className="sr-only">{t("stmt.bill")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.membershipId} className="border-b border-(--bd) last:border-0 hover:bg-(--bg)">
                <th scope="row" className="sticky left-0 z-10 truncate bg-(--bgs) px-3 py-2.5 text-left font-semibold text-(--tp)">
                  {item.displayName}
                </th>
                {COLUMNS.map((column) => (
                  <td
                    key={column.key}
                    className={`px-3 py-2.5 text-right tabular-nums ${column.key === "closingCredit"
                        ? `font-bold ${CLOSING_CLASS[item.status] || "text-(--p)"}`
                        : "text-(--ts)"
                      }`}
                  >
                    {cellValue(item, column, fmt, n)}
                  </td>
                ))}
                <td className="px-3 py-2.5 text-right">
                  <StatusBadge type="statement_item" status={item.status} />
                </td>
                <td className="px-3 py-2.5 text-right">
                  <Button size="sm" variant="ghost" leftIcon={<LuReceiptText size={13} />} onClick={() => setExplain(item)}>
                    {t("stmt.explain")}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {statement.policySnapshot && (
        <details className="group rounded-2xl border border-(--bd) bg-(--bgs) p-3.5">
          <summary className="flex min-h-9 cursor-pointer items-center gap-1.5 text-sm font-semibold text-(--ts)">
            {t("stmt.policySnapshot")}
            <LuChevronDown size={14} className="transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <pre className="mt-2 max-h-56 overflow-auto rounded-xl bg-(--bg) p-3 text-xs text-(--ts)">
            {JSON.stringify(statement.policySnapshot, null, 2)}
          </pre>
        </details>
      )}

      <p className="flex items-center gap-1.5 text-xs text-(--tm)">
        <LuCalendarDays size={12} aria-hidden="true" />
        {t("stmt.finalizedOn", {
          date: statement.finalizedAt ? formatDay(String(statement.finalizedAt).slice(0, 10), lang) : "—",
          v: n(statement.version),
        })}
      </p>

      {SHARE_ROLES.includes(myRole) && (
        <WappComposer groupId={groupId} statement={statement} groupName={groupName} initialMembers={shareRows} />
      )}

      {explain && (
        <ExplainBillDrawer
          groupId={groupId}
          month={statement.month}
          membershipId={explain.membershipId}
          displayName={explain.displayName}
          onClose={() => setExplain(null)}
        />
      )}
    </div>
  );
}