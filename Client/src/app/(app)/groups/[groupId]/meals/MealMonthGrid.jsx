"use client";

/**
 * Month grid — every member × every day.
 *
 * Each cell shows ONE number (that member's portions for the day) instead of a
 * stack of four slot badges, so a whole month stays scannable on a phone:
 *   • pill "1½"   → portions eaten; a small amber pip means a slot is still unset
 *   • red ✕       → absent for every slot
 *   • amber dot   → nothing set on a past day (grey dot for upcoming days)
 * Hover/long-press (title) and screen readers get the full slot breakdown.
 * Member column is pinned and carries the member's month total; the footer row
 * carries the day total (what the kitchen actually needs to cook for).
 */
import { useEffect, useMemo, useRef } from "react";
import { LuLayoutGrid, LuX } from "react-icons/lu";
import Avatar from "@/components/shared/Avatar";
import { dhakaToday, monthRange } from "@/lib/utils/format";
import { useMoney } from "@/lib/hooks/useMoney";
import { useT } from "@/lib/i18n/LangProvider";
import { SectionCard } from "../GroupUI";
import {
  civilDate,
  formatPortions,
  mealUserId,
  summarizeMeal,
  useTx,
} from "./mealsShared";

const MEMBER_COL = 132;

function Mark({ sum, slotCount, isPast, n, label }) {
  if (sum.unknown === slotCount) {
    return (
      <span
        title={label}
        className={`block size-1.5 rounded-full ${isPast ? "bg-(--warning)" : "bg-(--bd2)"}`}
      />
    );
  }
  if (sum.absent === slotCount) {
    return (
      <span
        title={label}
        className="grid size-5 place-items-center rounded-full bg-(--danger-bg) text-(--danger)"
      >
        <LuX size={11} aria-hidden="true" />
      </span>
    );
  }
  return (
    <span
      title={label}
      className="relative inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-(--pale) px-1.5 text-[11px] font-extrabold tabular-nums text-(--p)"
    >
      {formatPortions(sum.total, n)}
      {sum.unknown > 0 && (
        <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-(--warning) ring-2 ring-(--bgs)" />
      )}
    </span>
  );
}

export default function MealMonthGrid({
  month,
  meals,
  memberships,
  enabledSlots,
  profileId,
}) {
  const t = useT();
  const tx = useTx();
  const { n } = useMoney();
  const scrollRef = useRef(null);
  const today = dhakaToday();
  const { days } = monthRange(month);

  const dateList = useMemo(
    () =>
      Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`),
    [month, days],
  );

  const members = useMemo(
    () => (memberships ?? []).filter((m) => m?.userId && !m?.endDate),
    [memberships],
  );

  // `${userId}|${date}` → meal
  const index = useMemo(() => {
    const map = new Map();
    (meals ?? []).forEach((meal) => {
      const id = mealUserId(meal);
      const date = civilDate(meal.date);
      if (id && date) map.set(`${id}|${date}`, meal);
    });
    return map;
  }, [meals]);

  const rows = useMemo(
    () =>
      members.map((membership) => {
        const user = membership.userId;
        const id = user?._id || user?.id || user;
        let total = 0;
        const cells = dateList.map((date) => {
          const sum = summarizeMeal(index.get(`${id}|${date}`), enabledSlots);
          total += sum.total;
          return sum;
        });
        return {
          key: membership._id || id,
          id,
          user,
          name:
            membership.displayName ||
            user?.username ||
            user?.name ||
            t("members.memberFallback"),
          isOwn: String(id) === String(profileId),
          cells,
          total,
        };
      }),
    [members, dateList, index, enabledSlots, profileId, t],
  );

  const dayTotals = useMemo(
    () => dateList.map((_, i) => rows.reduce((sum, row) => sum + row.cells[i].total, 0)),
    [dateList, rows],
  );

  // Open scrolled to today's column (current month only).
  useEffect(() => {
    const box = scrollRef.current;
    const el = box?.querySelector("[data-today]");
    if (box && el) box.scrollLeft = Math.max(0, el.offsetLeft - MEMBER_COL - 40);
  }, [month, rows.length]);

  const isWeekend = (date) => {
    const day = new Date(`${date}T12:00:00+06:00`).getDay();
    return day === 5 || day === 6;
  };

  const cellLabel = (sum) =>
    sum.detail
      .map(({ slot, state, portionSubunits }) => {
        const value =
          state === "consumed"
            ? formatPortions(portionSubunits, n)
            : state === "confirmed_zero"
              ? t("meals.absent")
              : t("meals.unknown");
        return `${t(`meals.slot.${slot}`)}: ${value}`;
      })
      .join(", ");

  const dayTint = (date) =>
    date === today ? "bg-(--pale)/60" : isWeekend(date) ? "bg-(--bgm)/40" : "";

  return (
    <SectionCard
      icon={LuLayoutGrid}
      title={t("meals.monthlyMeals")}
      subtitle={t("members.title")}
      bodyClassName="px-0 pb-2 sm:px-0"
    >
      {rows.length === 0 ? (
        <p className="px-3.5 text-sm text-(--tm)">{t("members.empty")}</p>
      ) : (
        <div
          ref={scrollRef}
          className="overflow-x-auto overscroll-x-contain pb-1 [scrollbar-width:thin]"
          role="region"
          aria-label={t("meals.daysAria")}
          tabIndex={0}
        >
          <table className="w-max border-separate border-spacing-0 text-center">
            <caption className="sr-only">{t("meals.monthlyMeals")}</caption>
            <thead>
              <tr>
                <th
                  scope="col"
                  style={{ minWidth: MEMBER_COL }}
                  className="sticky left-0 z-20 border-b border-(--bd) bg-(--bgs) px-3 py-2 text-left text-xs font-bold text-(--tm)"
                >
                  {t("stmt.member")}
                </th>
                {dateList.map((date) => (
                  <th
                    key={date}
                    scope="col"
                    {...(date === today ? { "data-today": "" } : {})}
                    className={`min-w-[38px] border-b px-0.5 py-2 text-[11px] tabular-nums ${dayTint(date)} ${date === today
                        ? "border-(--p) font-extrabold text-(--p)"
                        : "border-(--bd) font-semibold text-(--tm)"
                      }`}
                  >
                    {n(Number(date.slice(-2)))}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <th
                    scope="row"
                    style={{ minWidth: MEMBER_COL }}
                    className={`sticky left-0 z-10 border-b border-(--bd) bg-(--bgs) px-2 py-1.5 text-left ${row.isOwn ? "shadow-[inset_3px_0_0_var(--p)]" : ""
                      }`}
                  >
                    <div className="flex min-h-11 items-center gap-2">
                      <Avatar name={row.name} size="xs" src={row.user?.avatar} />
                      <div className="min-w-0">
                        <p
                          className={`max-w-[84px] truncate text-[12.5px] leading-tight ${row.isOwn ? "font-bold text-(--p)" : "font-semibold text-(--tp)"
                            }`}
                        >
                          {row.name}
                        </p>
                        <p className="text-[11px] font-semibold tabular-nums text-(--tm)">
                          {formatPortions(row.total, n)}×
                        </p>
                      </div>
                    </div>
                  </th>
                  {dateList.map((date, i) => {
                    const sum = row.cells[i];
                    const label = cellLabel(sum);
                    return (
                      <td
                        key={date}
                        className={`h-11 border-b border-l border-(--bd) px-0.5 ${dayTint(date)}`}
                      >
                        <div className="flex items-center justify-center">
                          <Mark
                            sum={sum}
                            slotCount={enabledSlots.length}
                            isPast={date < today}
                            n={n}
                            label={label}
                          />
                          <span className="sr-only">{label}</span>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>

            <tfoot>
              <tr>
                <th
                  scope="row"
                  style={{ minWidth: MEMBER_COL }}
                  className="sticky left-0 z-10 bg-(--bgm) px-3 py-2 text-left text-xs font-bold text-(--ts)"
                >
                  {tx("meals.total", "Total")}
                </th>
                {dayTotals.map((total, i) => (
                  <td
                    key={dateList[i]}
                    className="border-l border-(--bd) bg-(--bgm) px-0.5 py-2 text-[11px] font-extrabold tabular-nums text-(--ts)"
                  >
                    {total ? formatPortions(total, n) : "–"}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 px-3.5 text-[11px] text-(--tm)">
        <li className="inline-flex items-center gap-1">
          <span className="size-2 rounded-full bg-(--pale) ring-1 ring-(--p)/40" />
          {t("meals.totalPortions")}
        </li>
        <li className="inline-flex items-center gap-1">
          <span className="size-2 rounded-full bg-(--warning)" />
          {t("meals.unknown")}
        </li>
        <li className="inline-flex items-center gap-1">
          <span className="size-2 rounded-full bg-(--danger-bg) ring-1 ring-(--danger)/40" />
          {t("meals.absent")}
        </li>
      </ul>
    </SectionCard>
  );
}