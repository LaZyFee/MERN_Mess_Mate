"use client";

/**
 * Group overview (redesigned) — "where does the month stand?"
 *
 * The memorable element is the meal-rate panel: the rate is shown as the
 * result of a small ledger (meals counted, expenses approved, money in), so
 * members see where the number comes from, not just the number.
 * Everything else stays quiet: the live meal sheet, one attention strip only
 * when something needs action, a balances ledger, then the live board and
 * forecast.
 *
 * Streaming: `headOnly` renders just the month/rate card (it needs one API
 * call), while the extras — the meal sheet, board and cards — render from the
 * slower month data and stream in afterwards. Both share the same file so the
 * layout can never drift between the two passes.
 */
import { useMemo } from "react";
import Link from "next/link";
import {
  LuArrowRight,
  LuCircleAlert,
  LuFileText,
} from "react-icons/lu";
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
import { SLOT_KEYS, summarizeMeal } from "./meals/mealsShared";

const CLOSING_TONE = { owes: "danger", receives: "success", settled: "default" };

/** Month + meal-rate card. Pure view over the dashboard payload. */
function OverviewHead({ dash: initialDash = {}, groupId: _groupId, initialMeals = [], initialBazar = [] }) {
  const t = useT();
  const { lang, fmt, n } = useMoney();
  const dash = initialDash || {};
  const period = dash.period || {};
  const expenses = dash.expenses || {};
  const money = dash.money || {};
  const funds = dash.funds || {};
  const settlement = dash.settlement;
  const pendingMoney = money.pendingTransactions?.count ?? 0;

  // Compute realtime totals from live meal/bazar data (more current than settlement)
  const computedTotalMeals = useMemo(() => {
    return (initialMeals || []).reduce((sum, meal) => {
      const summary = summarizeMeal(meal, SLOT_KEYS);
      return sum + summary.total;
    }, 0);
  }, [initialMeals]);

  const computedTotalBazar = useMemo(() => {
    return (initialBazar || []).reduce((sum, b) => {
      return sum + Number(b?.amountPoisha ?? b?.amount ?? 0);
    }, 0);
  }, [initialBazar]);

  // Prefer computed totals from live data; fall back to settlement/draft figures
  // (settlement.totalMeals is already in portion subunits ×1000)
  const totalMealSubunits = computedTotalMeals > 0 ? computedTotalMeals : Number(settlement?.totalMeals ?? 0);
  const totalBazarPoisha = computedTotalBazar > 0 ? computedTotalBazar : Number(expenses.approved?.totalPoisha ?? 0);
  const mealRatePoisha = totalMealSubunits > 0 ? Math.round((totalBazarPoisha * 1000) / totalMealSubunits) : (settlement?.mealRatePoisha ?? null);

  return (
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

      {/* ── Current month snapshot: total meals + total bazar + meal rate ────────── */}
      <div className="grid grid-cols-3 gap-3 px-4 py-3 sm:px-6 border-b border-(--bd)">
        <div className="rounded-xl border border-(--bd) bg-(--bgm) p-3">
          <p className="text-xs text-(--tm)">{t("stmt.totalMeals")}</p>
          <p className="mt-0.5 text-2xl font-extrabold tabular-nums text-(--tp)">
            {n(totalMealSubunits / 1000)}
          </p>
        </div>
        <div className="rounded-xl border border-(--bd) bg-(--bgm) p-3">
          <p className="text-xs text-(--tm)">{t("overview.approvedExpenses")}</p>
          <p className="mt-0.5 text-2xl font-extrabold tabular-nums text-(--tp)">
            {fmt(totalBazarPoisha)}
          </p>
        </div>
        <div className="rounded-xl border border-(--bd) bg-(--bgm) p-3">
          <p className="text-xs text-(--tm)">{t("overview.mealRate")}</p>
          <p className="mt-0.5 text-2xl font-extrabold tabular-nums text-(--p)">
            {mealRatePoisha != null ? fmt(mealRatePoisha) : "—"}
          </p>
        </div>
      </div>

      <div className="grid gap-0 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex flex-col justify-center bg-(--brand-bg) px-4 py-6 text-(--brand-fg) sm:px-6 md:py-8">
          <p className="text-sm text-(--brand-mute)">{t("overview.mealRate")}</p>
          <p className="mt-1 truncate text-5xl font-black leading-none tracking-tight tabular-nums text-(--brand-on)">
            {mealRatePoisha != null ? fmt(mealRatePoisha) : "—"}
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
            value={n(totalMealSubunits / 1000)}
          />
          <LedgerRow
            label={t("overview.approvedExpenses")}
            hint={t("overview.approvedCount", { count: n(expenses.approved?.count ?? 0) })}
            value={fmt(totalBazarPoisha)}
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
  );
}
/**
 * Everything below the month card. `headOnly` renders the card alone (first
 * stream), otherwise the extras with the head passed in remain untouched.
 */
export default function GroupOverviewClient({
  initialDash,
  groupId,
  initialBoard = null,
  initialMeals = [],
  initialBazar = [],
  profileId,
  headOnly = false,
}) {
  const t = useT();
  const { fmt, n } = useMoney();
  const { group, memberships, myRole } = useGroup() || {};
  const enabledSlots = (group?.mealSlots?.length ? group.mealSlots : SLOT_KEYS).filter((slot) =>
    SLOT_KEYS.includes(slot),
  );

  const dash = initialDash || {};
  const expenses = dash.expenses || {};
  const settlement = dash.settlement;

  if (headOnly) {
    return (
      <div className="min-w-0 space-y-4">
        <OverviewHead
          dash={dash}
          groupId={groupId}
          initialMeals={initialMeals}
          initialBazar={initialBazar}
        />
      </div>
    );
  }

  const submitted = expenses.submitted?.count ?? 0;
  const drafts = expenses.draft?.count ?? 0;
  const awaiting = submitted + drafts;
  const payables = expenses.payablesOutstanding?.totalPoisha ?? 0;
  const items = settlement?.items || [];

  return (
    <div className="min-w-0 space-y-4">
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

      {/* ── Mess daily meal list: days × members, meal + bazar ── */}
      {dash.month && (
        <MessDailyTable
          groupId={groupId}
          month={dash.month}
          meals={initialMeals}
          bazar={initialBazar}
          memberships={memberships}
          enabledSlots={enabledSlots}
          profileId={profileId}
          canEdit={myRole === "owner"}
        />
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
    </div>
  );
}

/** Fallback for the streaming extras block (meal sheet + board + forecast). */
export function OverviewExtrasSkeleton() {
  return (
    <div className="min-w-0 space-y-4" role="status" aria-busy="true">
      <div className="overflow-hidden rounded-2xl border border-(--bd) bg-(--bgs)">
        <div className="flex items-center gap-2.5 border-b border-(--bd) px-4 py-3">
          <Skeleton variant="circle" width="17px" height="17px" />
          <div className="flex-1 space-y-1">
            <Skeleton variant="text" width="42%" height="0.9rem" />
            <Skeleton variant="text" width="60%" height="0.7rem" />
          </div>
        </div>
        <div className="space-y-2 p-3">
          {[1, 2, 3, 4, 5, 6].map((key) => (
            <Skeleton key={key} variant="rect" height={34} borderRadius={8} />
          ))}
        </div>
      </div>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2 lg:items-start">
        <Skeleton variant="rect" height={200} className="rounded-2xl" />
        <Skeleton variant="rect" height={200} className="rounded-2xl" />
      </div>
    </div>
  );
}
