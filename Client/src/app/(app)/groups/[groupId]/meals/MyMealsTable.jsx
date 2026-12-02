"use client";

/**
 * "My meals" — one row per day of the month, one column per slot + Total.
 *   • pill "1½"  → portions eaten        • red ✕  → marked absent
 *   • "–"        → not set (amber dot if the day is already past)
 * Today's row is highlighted and scrolled into view. Rows that are still
 * editable show a pencil; rows past the cutoff show a lock. Tapping an
 * editable row opens the same modal as "Add today's meal". Footer = month totals.
 *
 * `canEdit` (default false) turns the whole edit affordance off: rows are then
 * display-only and the pencil column is replaced by a muted, inert button.
 */
import { useEffect, useMemo, useRef } from "react";
import { LuLockKeyhole, LuPencil, LuTable2, LuX } from "react-icons/lu";
import Button from "@/components/shared/Button";
import { SectionCard } from "../GroupUI";
import { useT } from "@/lib/i18n/LangProvider";
import { useMoney } from "@/lib/hooks/useMoney";
import { SLOT_ICONS, formatPortions, slotState, summarizeMeal, useTx } from "./mealsShared";

function Cell({ state, portions, isPast, n }) {
  if (state === "consumed") {
    return (
      <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-(--pale) px-1.5 text-[12px] font-extrabold tabular-nums text-(--p)">
        {formatPortions(portions, n)}
      </span>
    );
  }
  if (state === "confirmed_zero") {
    return (
      <span className="inline-grid size-5 place-items-center rounded-full bg-(--danger-bg) text-(--danger)">
        <LuX size={11} aria-hidden="true" />
      </span>
    );
  }
  return (
    <span
      className={`text-xs font-semibold ${isPast ? "text-(--warning)" : "text-(--tm)"}`}
      aria-hidden="true"
    >
      –
    </span>
  );
}

export default function MyMealsTable({
  dates,
  ownMeals,
  enabledSlots,
  today,
  isLockedDate,
  onEdit,
  fmtDate,
  canEdit = false,
}) {
  const t = useT();
  const tx = useTx();
  const { n } = useMoney();
  const boxRef = useRef(null);

  const rows = useMemo(
    () =>
      dates.map((date) => ({
        date,
        sum: summarizeMeal(ownMeals.get(date), enabledSlots),
        meal: ownMeals.get(date),
      })),
    [dates, ownMeals, enabledSlots],
  );

  const footer = useMemo(() => {
    const perSlot = enabledSlots.map((slot) =>
      rows.reduce((sum, { meal }) => {
        const v = slotState(meal, slot);
        return v.state === "consumed" ? sum + Number(v.portionSubunits || 0) : sum;
      }, 0),
    );
    return { perSlot, total: perSlot.reduce((a, b) => a + b, 0) };
  }, [rows, enabledSlots]);

  // Open with today's row visible (current month only).
  useEffect(() => {
    const box = boxRef.current;
    const row = box?.querySelector("[data-today]");
    if (box && row) box.scrollTop = Math.max(0, row.offsetTop - 96);
  }, [dates]);

  const isWeekend = (date) => {
    const day = new Date(`${date}T12:00:00+06:00`).getDay();
    return day === 5 || day === 6; // Fri, Sat
  };

  const slotCount = enabledSlots.length;

  return (
    <SectionCard
      icon={LuTable2}
      title={tx("meals.myMeals", "My meals")}
      subtitle={tx("meals.dayByDay", "Day by day")}
      bodyClassName="px-0 pb-0 sm:px-0"
    >
      <div
        ref={boxRef}
        className="max-h-[68dvh] overflow-auto overscroll-contain [scrollbar-width:thin]"
        role="region"
        aria-label={tx("meals.myMeals", "My meals")}
        tabIndex={0}
      >
        <table className="w-full min-w-[340px] border-separate border-spacing-0 text-center">
          <thead>
            <tr>
              <th
                scope="col"
                className="sticky left-0 top-0 z-30 border-b border-(--bd) bg-(--bgs) px-3 py-2 text-left text-xs font-bold text-(--tm)"
              >
                {t("exp.date")}
              </th>
              {enabledSlots.map((slot) => {
                const Icon = SLOT_ICONS[slot];
                return (
                  <th
                    key={slot}
                    scope="col"
                    className="sticky top-0 z-20 min-w-[52px] border-b border-(--bd) bg-(--bgs) px-1 py-2 text-[10.5px] font-bold text-(--tm)"
                  >
                    {Icon && <Icon size={14} className="mx-auto mb-0.5" aria-hidden="true" />}
                    <span className="block truncate">{t(`meals.slot.${slot}`)}</span>
                  </th>
                );
              })}
              <th
                scope="col"
                className="sticky top-0 z-20 min-w-[56px] border-b border-(--bd) bg-(--bgs) px-1 py-2 text-[10.5px] font-bold text-(--p)"
              >
                {tx("meals.total", "Total")}
              </th>
              <th
                scope="col"
                className="sticky top-0 z-20 w-11 border-b border-(--bd) bg-(--bgs) px-1 py-2"
              >
                <span className="sr-only">{tx("meals.edit", "Edit")}</span>
              </th>
            </tr>
          </thead>

          <tbody>
            {rows.map(({ date, sum }) => {
              const isToday = date === today;
              const isPast = date < today;
              const locked = isLockedDate(date);
              const editable = canEdit && !locked;
              const tint = isToday
                ? "bg-(--pale)"
                : isWeekend(date)
                  ? "bg-(--bgm)"
                  : "bg-(--bgs)";
              const allAbsent = sum.absent === slotCount;
              return (
                <tr
                  key={date}
                  {...(isToday ? { "data-today": "" } : {})}
                  onClick={editable ? () => onEdit(date) : undefined}
                  className={editable ? "cursor-pointer hover:brightness-[0.98]" : ""}
                >
                  <th
                    scope="row"
                    className={`sticky left-0 z-10 border-b border-(--bd) px-3 py-1.5 text-left ${tint} ${isToday ? "shadow-[inset_3px_0_0_var(--p)]" : ""
                      }`}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-6 text-center text-[15px] font-extrabold tabular-nums leading-none ${isToday ? "text-(--p)" : "text-(--tp)"
                          }`}
                      >
                        {n(Number(date.slice(-2)))}
                      </span>
                      <span className="text-[11px] font-semibold leading-tight text-(--tm)">
                        {fmtDate(date, { weekday: "short" })}
                        {isToday && (
                          <span className="block font-bold text-(--p)">{t("board.today")}</span>
                        )}
                      </span>
                    </div>
                  </th>

                  {sum.detail.map(({ slot, state, portionSubunits }) => (
                    <td key={slot} className={`h-12 border-b border-(--bd) px-1 ${tint}`}>
                      <Cell state={state} portions={portionSubunits} isPast={isPast} n={n} />
                      <span className="sr-only">
                        {`${t(`meals.slot.${slot}`)}: ${state === "consumed"
                            ? formatPortions(portionSubunits, n)
                            : state === "confirmed_zero"
                              ? t("meals.absent")
                              : t("meals.unknown")
                          }`}
                      </span>
                    </td>
                  ))}

                  <td className={`border-b border-l border-(--bd) px-1 ${tint}`}>
                    {allAbsent ? (
                      <span className="text-xs font-bold text-(--danger)">{n(0)}</span>
                    ) : sum.total > 0 ? (
                      <span className="text-[13px] font-extrabold tabular-nums text-(--p)">
                        {formatPortions(sum.total, n)}×
                      </span>
                    ) : (
                      <span className="text-xs text-(--tm)" aria-hidden="true">
                        –
                      </span>
                    )}
                  </td>

                  <td className={`border-b border-(--bd) px-0.5 ${tint}`}>
                    {!canEdit ? (
                      <span
                        className="inline-grid size-9 place-items-center text-(--tm) opacity-40"
                        title={tx("meals.editDisabled", "Editing is turned off")}
                        aria-disabled="true"
                        aria-label={tx("meals.editDisabled", "Editing is turned off")}
                      >
                        <LuPencil size={14} aria-hidden="true" />
                      </span>
                    ) : locked ? (
                      <span
                        className="inline-grid size-9 place-items-center text-(--tm)"
                        title={tx("meals.locked", "Locked")}
                      >
                        <LuLockKeyhole size={14} aria-label={tx("meals.locked", "Locked")} />
                      </span>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        isRound
                        ariaLabel={tx("meals.editDay", "Edit {date}", { date })}
                        onClick={(event) => {
                          event.stopPropagation();
                          onEdit(date);
                        }}
                      >
                        <LuPencil size={14} />
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>

          <tfoot>
            <tr>
              <th
                scope="row"
                className="sticky bottom-0 left-0 z-30 border-t border-(--bd) bg-(--bgm) px-3 py-2.5 text-left text-xs font-bold text-(--ts)"
              >
                {tx("meals.monthTotal", "Month total")}
              </th>
              {footer.perSlot.map((value, i) => (
                <td
                  key={enabledSlots[i]}
                  className="sticky bottom-0 z-20 border-t border-(--bd) bg-(--bgm) px-1 py-2.5 text-xs font-extrabold tabular-nums text-(--ts)"
                >
                  {value ? formatPortions(value, n) : "–"}
                </td>
              ))}
              <td className="sticky bottom-0 z-20 border-l border-t border-(--bd) bg-(--pale) px-1 py-2.5 text-[13px] font-extrabold tabular-nums text-(--p)">
                {formatPortions(footer.total, n)}×
              </td>
              <td className="sticky bottom-0 z-20 border-t border-(--bd) bg-(--bgm)" />
            </tr>
          </tfoot>
        </table>
      </div>
    </SectionCard>
  );
}
