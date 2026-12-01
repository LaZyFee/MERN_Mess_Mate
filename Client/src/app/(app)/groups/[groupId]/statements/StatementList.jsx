"use client";

/**
 * Month picker. Phones: horizontal rail of months. Desktop: vertical list.
 * The active month is marked with a left rail and filled surface, not just color.
 */
import { LuFileText, LuRefreshCw } from "react-icons/lu";
import Button from "@/components/shared/Button";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { formatMonth } from "@/lib/utils/format";
import { useT } from "@/lib/i18n/LangProvider";
import { useMoney } from "@/lib/hooks/useMoney";
import { EmptyState, SectionCard } from "../GroupUI";

export default function StatementList({ statements, activeMonth, onSelect, loading, onRefresh }) {
  const t = useT();
  const { lang, fmt, n } = useMoney();

  return (
    <SectionCard
      icon={LuFileText}
      title={t("stmt.tabStatements")}
      actions={
        onRefresh && (
          <Button variant="outline" size="sm" isRound ariaLabel={t("shell.refresh")} isLoading={loading} onClick={onRefresh} rightIcon={<LuRefreshCw size={15} />}
          >
            Refresh
          </Button>
        )
      }
      bodyClassName="px-0 py-2 sm:px-0"
    >
      {statements.length === 0 ? (
        <EmptyState icon={LuFileText} title={t("stmt.noStatements")} body={t("stmt.noStatementsHint")} />
      ) : (
        <>
          <div className="flex snap-x gap-2 overflow-x-auto px-3.5 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:hidden">
            {statements.map((statement) => {
              const active = activeMonth === statement.month;
              return (
                <button
                  key={statement._id || statement.month}
                  type="button"
                  onClick={() => onSelect(statement.month)}
                  aria-pressed={active}
                  className={`flex min-h-16 min-w-36 shrink-0 snap-start flex-col justify-center rounded-xl border border-l-4 px-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--p)/50 ${active ? "border-(--bd) border-l-(--p) bg-(--pale)" : "border-(--bd) border-l-transparent bg-(--bgs)"
                    }`}
                >
                  <span className="truncate text-sm font-bold text-(--tp)">{formatMonth(statement.month, lang)}</span>
                  <span className="mt-0.5 truncate text-xs tabular-nums text-(--tm)">
                    v{n(statement.version)} · {fmt(statement.totalExpenses)}
                  </span>
                </button>
              );
            })}
          </div>

          <ul className="hidden space-y-1.5 px-3.5 lg:block">
            {statements.map((statement) => {
              const active = activeMonth === statement.month;
              return (
                <li key={statement._id || statement.month}>
                  <button
                    type="button"
                    onClick={() => onSelect(statement.month)}
                    aria-pressed={active}
                    className={`flex min-h-14 w-full items-center justify-between gap-2 rounded-xl border border-l-4 px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--p)/50 ${active
                      ? "border-(--bd) border-l-(--p) bg-(--pale)"
                      : "border-(--bd) border-l-transparent bg-(--bgs) hover:bg-(--bgm)"
                      }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-(--tp)">{formatMonth(statement.month, lang)}</p>
                      <p className="truncate text-xs text-(--tm)">
                        {t("stmt.versionChip", {
                          v: n(statement.version),
                          total: fmt(statement.totalExpenses),
                          rate: statement.mealRate != null ? fmt(statement.mealRate) : t("stmt.rateNa"),
                        })}
                      </p>
                    </div>
                    <StatusBadge type="period" status="finalized" />
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </SectionCard>
  );
}