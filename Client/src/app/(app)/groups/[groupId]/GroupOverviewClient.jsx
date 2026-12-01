"use client";

/**
 * Group overview (redesigned) — "where does the month stand?"
 *
 * The memorable element is the meal-rate panel: the rate is shown as the
 * result of a small ledger (meals counted, expenses approved, money in), so
 * members see where the number comes from, not just the number.
 * Everything else stays quiet: one attention strip only when something needs
 * action, a balances ledger, then the live board and forecast.
 */
import Link from "next/link";
import {
  LuArrowRight,
  LuBanknote,
  LuCircleAlert,
  LuFileText,
  LuReceipt,
  LuUtensilsCrossed,
  LuWallet,
} from "react-icons/lu";
import Button from "@/components/shared/Button";
import Skeleton from "@/components/shared/Skeleton";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { formatMonth } from "@/lib/utils/format";
import { useT } from "@/lib/i18n/LangProvider";
import { useMoney } from "@/lib/hooks/useMoney";
import { EmptyState, LedgerRow, SectionCard } from "./GroupUI";
import BoardWidget from "./BoardWidget";
import BazarForecastCard from "./BazarForecastCard";
import MessDailyTable from "./MessDailyTable";
import { useGroup } from "./GroupShell";
import { SLOT_KEYS } from "./meals/mealsShared";

const CLOSING_TONE = { owes: "danger", receives: "success", settled: "default" };

function QuickLink({ href, icon: Icon, label }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-(--bd) bg-(--bgs) px-3 text-[13px] font-semibold text-(--ts) no-underline transition-colors hover:border-(--p)/50 hover:text-(--p) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--p)/50"
    >
      <Icon size={15} aria-hidden="true" />
      {label}
    </Link>
  );
}

export default function GroupOverviewClient({
  initialDash,
  groupId,
  initialBoard = null,
  initialMeals = [],
  initialBazar = [],
  profileId,
}) {
  const t = useT();
  const { group, memberships } = useGroup() || {};
  const enabledSlots = (group?.mealSlots?.length ? group.mealSlots : SLOT_KEYS).filter((slot) =>
    SLOT_KEYS.includes(slot),
  );
  const { lang, fmt, n } = useMoney();
  const dash = initialDash || {};
  const period = dash.period || {};
  const expenses = dash.expenses || {};
  const money = dash.money || {};
  const funds = dash.funds || {};
  const settlement = dash.settlement;

  const submitted = expenses.submitted?.count ?? 0;
  const drafts = expenses.draft?.count ?? 0;
  const awaiting = submitted + drafts;
  const payables = expenses.payablesOutstanding?.totalPoisha ?? 0;
  const pendingMoney = money.pendingTransactions?.count ?? 0;
  const items = settlement?.items || [];

  return (
    <div className="min-w-0 space-y-4">
      {/* ── Month + meal rate ledger ─────────────────────────── */}
      <section className="overflow-hidden rounded-3xl border border-(--bd) bg-(--bgs)">
        <div className="flex items-center justify-between gap-3 border-b border-(--bd) px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-extrabold tracking-tight text-(--tp)">
              {dash.month ? formatMonth(dash.month, lang) : t("overview.currentMonth")}
            </h2>
            <p className="truncate text-xs text-(--tm)">
              {t("overview.activeMembers", { count: n(dash.activeMembersCount ?? 0) })} ·{" "}
              {t("overview.revision", { n: n(period.revision ?? 0) })}
            </p>
          </div>
          <StatusBadge type="period" status={period.state || "open"} />
        </div>

        <div className="grid gap-0 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div className="flex flex-col justify-center bg-(--brand-bg) px-4 py-6 text-(--brand-fg) sm:px-6 md:py-8">
            <p className="text-sm text-(--brand-mute)">{t("overview.mealRate")}</p>
            <p className="mt-1 truncate text-5xl font-black leading-none tracking-tight tabular-nums text-(--brand-on)">
              {settlement?.mealRatePoisha != null ? fmt(settlement.mealRatePoisha) : "—"}
            </p>
            <p className="mt-3 max-w-xs text-xs leading-relaxed text-(--brand-mute)">
              {settlement?.isFinalized
                ? t("overview.statementVersion", { n: n(settlement.version) })
                : t("overview.draftSettlement")}
            </p>
          </div>

          <div className="px-4 py-3 sm:px-6 md:py-5">
            <LedgerRow
              label={t("stmt.totalMeals")}
              value={n(settlement?.totalMeals ?? 0)}
            />
            <LedgerRow
              label={t("overview.approvedExpenses")}
              hint={t("overview.approvedCount", { count: n(expenses.approved?.count ?? 0) })}
              value={fmt(expenses.approved?.totalPoisha)}
            />
            <LedgerRow
              label={t("overview.contributions")}
              hint={pendingMoney ? t("overview.pendingCount", { count: n(pendingMoney) }) : t("overview.allConfirmed")}
              value={fmt(money.totalContributionsPoisha)}
            />
            <LedgerRow
              label={t("overview.fundAssets")}
              hint={t("overview.fundAccounts", { count: n(funds.accounts?.length ?? 0) })}
              value={fmt(funds.totalAssetsPoisha)}
              emphasis
              className="mt-1 border-t border-(--bd) pt-2.5"
            />
          </div>
        </div>
      </section>

      {/* ── Mess daily meal list: days × members, meal + bazar ── */}
      {dash.month && (
        <MessDailyTable
          month={dash.month}
          meals={initialMeals}
          bazar={initialBazar}
          memberships={memberships}
          enabledSlots={enabledSlots}
          profileId={profileId}
        />
      )}

      {/* ── Needs attention (only when something does) ───────── */}
      {(awaiting > 0 || payables > 0) && (
        <SectionCard icon={LuCircleAlert} tone="warning" title={t("overview.awaitingApproval")}>
          {awaiting > 0 && (
            <LedgerRow
              label={t("overview.awaitingApproval")}
              hint={t("overview.awaitingDetail", { submitted: n(submitted), draft: n(drafts) })}
              value={n(awaiting)}
              tone="warning"
              trailing={
                <Link
                  href={`/groups/${groupId}/expenses`}
                  className="inline-flex min-h-9 items-center gap-1 text-xs font-bold text-(--p) no-underline hover:underline"
                >
                  {t("overview.expenses")} <LuArrowRight size={12} aria-hidden="true" />
                </Link>
              }
            />
          )}
          {payables > 0 && (
            <LedgerRow
              label={t("overview.payables")}
              hint={t("overview.payablesCount", { count: n(expenses.payablesOutstanding?.count ?? 0) })}
              value={fmt(payables)}
              tone="warning"
            />
          )}
        </SectionCard>
      )}

      {/* ── Balances ─────────────────────────────────────────── */}
      <SectionCard
        icon={LuFileText}
        title={t("overview.ledger")}
        subtitle={
          settlement?.isFinalized
            ? t("overview.statementVersion", { n: n(settlement.version) })
            : t("overview.draftSettlement")
        }
        actions={
          <Link
            href={`/groups/${groupId}/statements`}
            className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-(--p) no-underline hover:bg-(--pale) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--p)/50"
          >
            {t("overview.statementsLink")} <LuArrowRight size={13} aria-hidden="true" />
          </Link>
        }
      >
        {items.length === 0 ? (
          <EmptyState
            icon={LuFileText}
            title={t("overview.nothingDue")}
            body={t("overview.noCharges")}
            className="py-6"
          />
        ) : (
          <ul className="divide-y divide-(--bd)">
            {items.slice(0, 8).map((item) => (
              <li key={item.membershipId}>
                <LedgerRow
                  label={item.displayName}
                  value={fmt(item.closingCreditPoisha)}
                  tone={CLOSING_TONE[item.status] || "default"}
                  trailing={<StatusBadge type="statement_item" status={item.status || "settled"} />}
                  className="min-h-11 items-center"
                />
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      {/* ── Today + forecast ─────────────────────────────────── */}
      <div className="grid min-w-0 gap-4 lg:grid-cols-2 lg:items-start">
        <BoardWidget groupId={groupId} initialBoard={initialBoard} />
        <BazarForecastCard groupId={groupId} />
      </div>
      {/* 
      <div className="flex flex-wrap gap-2">
        <QuickLink href={`/groups/${groupId}/meals`} icon={LuUtensilsCrossed} label={t("shell.meals")} />
        <QuickLink href={`/groups/${groupId}/expenses`} icon={LuReceipt} label={t("overview.expenses")} />
        <QuickLink href={`/groups/${groupId}/money`} icon={LuBanknote} label={t("overview.money")} />
        <QuickLink href={`/groups/${groupId}/statements`} icon={LuWallet} label={t("overview.statementsLink")} />
      </div> */}
    </div>
  );
}

/** Loading placeholder used by `app/(app)/groups/[groupId]/loading.jsx`. */
export function GroupOverviewSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton variant="rect" height={220} className="rounded-3xl" />
      <Skeleton variant="rect" height={180} className="rounded-2xl" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton variant="rect" height={200} className="rounded-2xl" />
        <Skeleton variant="rect" height={200} className="rounded-2xl" />
      </div>
    </div>
  );
}