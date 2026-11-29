"use client";

/**
 * Meals tab — pick a day, set each slot, save.
 *
 * Layout (mobile-first):
 *   1. Day card   — month stepper, day rail (dots show what you've already set),
 *                   selected-day summary + cutoff status.
 *   2. View tabs  — Today / Members grid / Guests / Admin.
 *   3. Slot cards — one joined control per slot: [Absent ¼ ½ ¾ 1]; nothing
 *                   selected means "not set yet".
 *   4. Sticky bar — delete + save.
 *
 * All colours are theme variables; all strings go through i18n; all feedback
 * goes through the shared toast provider.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LuCalendarDays,
  LuChevronLeft,
  LuChevronRight,
  LuClock,
  LuLockKeyhole,
  LuRefreshCw,
  LuRotateCcw,
  LuTrash2,
  LuUtensilsCrossed,
} from "react-icons/lu";
import Button from "@/components/shared/Button";
import { useToast } from "@/components/shared/ToastProvider";
import { SegmentedControl, StickyActions } from "../GroupUI";
import GuestMealPanel from "./GuestMealPanel";
import MealMonthGrid from "./MealMonthGrid";
import AdminMealTools from "./AdminMealTools";
import PortionSegments from "./PortionSegments";
import {
  SLOT_ICONS,
  SLOT_KEYS,
  civilDate,
  formatPortions,
  mealUserId,
  slotState,
  useTx,
} from "./mealsShared";
import { mealsApi } from "@/lib/api/meals";
import { onRealtime } from "@/components/realtime/RealtimeProvider";
import { addMonths, dhakaToday, formatMonth, monthRange } from "@/lib/utils/format";
import { useT } from "@/lib/i18n/LangProvider";
import { useMoney } from "@/lib/hooks/useMoney";

const TONES = {
  unknown: { tile: "bg-(--warning-bg) text-(--warning)", text: "text-(--warning)" },
  absent: { tile: "bg-(--danger-bg) text-(--danger)", text: "text-(--danger)" },
  consumed: { tile: "bg-(--pale) text-(--p)", text: "text-(--p)" },
};

function SlotCard({ slot, value, isDisabled, onChange, n }) {
  const t = useT();
  const tx = useTx();
  const Icon = SLOT_ICONS[slot] || LuUtensilsCrossed;
  const absent = value.state === "confirmed_zero";
  const consumed = value.state === "consumed";
  const tone = TONES[absent ? "absent" : consumed ? "consumed" : "unknown"];
  const label = t(`meals.slot.${slot}`);
  const status = absent
    ? t("meals.absent")
    : consumed
      ? `${formatPortions(value.portionSubunits, n)}×`
      : tx("meals.notSet", "Not set");

  return (
    <div className="min-w-0 rounded-2xl border border-(--bd) bg-(--bgs) p-3">
      <div className="flex items-center gap-2.5">
        <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${tone.tile}`}>
          <Icon size={17} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-bold text-(--tp)">{label}</h3>
          <p className={`truncate text-xs font-semibold ${tone.text}`}>{status}</p>
        </div>
        {value.state !== "unknown" && !isDisabled && (
          <Button
            variant="ghost"
            size="sm"
            isRound
            ariaLabel={tx("meals.clearSlot", "Clear {slot}", { slot: label })}
            onClick={() => onChange({ state: "unknown" })}
          >
            <LuRotateCcw size={15} />
          </Button>
        )}
      </div>

      <div className="mt-3">
        <PortionSegments
          ariaLabel={t("meals.portionsAria", { slot: label })}
          value={consumed ? value.portionSubunits : null}
          absent={absent}
          isDisabled={isDisabled}
          onAbsent={() => onChange({ state: "confirmed_zero", portionSubunits: 0 })}
          onPick={(portion) => onChange({ state: "consumed", portionSubunits: portion })}
        />
      </div>
    </div>
  );
}

export default function MealsClient({
  groupId,
  initialGroup,
  initialProfile,
  initialMonth,
  initialMeals,
  initialGuests,
  initialMemberships,
  initialPolicies,
}) {
  const t = useT();
  const tx = useTx();
  const { lang, n } = useMoney();
  const { showToast } = useToast();
  const railRef = useRef(null);
  const today = dhakaToday();

  const [month, setMonth] = useState(initialMonth);
  const [selectedDate, setSelectedDate] = useState(today);
  const [meals, setMeals] = useState(initialMeals ?? []);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [view, setView] = useState("today");
  const [dirty, setDirty] = useState(false);

  const enabledSlots = useMemo(
    () =>
      (initialGroup?.mealSlots?.length ? initialGroup.mealSlots : SLOT_KEYS).filter(
        (slot) => SLOT_KEYS.includes(slot),
      ),
    [initialGroup],
  );

  const profileId = initialProfile?._id || initialProfile?.id;
  const policy = Array.isArray(initialPolicies)
    ? [...initialPolicies].reverse().find(Boolean)
    : initialPolicies;
  const cutoffHour = Number(policy?.entryCutoffHour ?? 23);
  const currentHour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Dhaka",
      hour: "2-digit",
      hour12: false,
    }).format(new Date()),
  );
  const isPastCutoff =
    selectedDate < today || (selectedDate === today && currentHour >= cutoffHour);

  const myMembership = (initialMemberships ?? []).find(
    (membership) => String(mealUserId(membership)) === String(profileId),
  );
  const myRole = myMembership?.role || initialGroup?.myRole;
  const canAdminMeals = myRole === "owner";

  // My entries for the month, keyed by date.
  const ownMeals = useMemo(() => {
    const map = new Map();
    meals.forEach((meal) => {
      if (String(mealUserId(meal)) === String(profileId)) {
        map.set(civilDate(meal.date), meal);
      }
    });
    return map;
  }, [meals, profileId]);
  const ownMeal = ownMeals.get(selectedDate);

  // What each rail day looks like: none / partial / full.
  const dayStatus = (date) => {
    const meal = ownMeals.get(date);
    if (!meal) return "none";
    const set = enabledSlots.filter((slot) => slotState(meal, slot).state !== "unknown").length;
    return set === 0 ? "none" : set === enabledSlots.length ? "full" : "partial";
  };

  const [draft, setDraft] = useState(() => {
    const states = {};
    enabledSlots.forEach((slot) => {
      states[slot] = slotState(ownMeals.get(today), slot);
    });
    return states;
  });

  // Keep the draft in step with saved data — but never clobber unsaved edits
  // (e.g. when another member's realtime update refreshes `meals`).
  useEffect(() => {
    if (dirty) return;
    const next = {};
    enabledSlots.forEach((slot) => {
      next[slot] = slotState(ownMeal, slot);
    });
    setDraft(next);
  }, [ownMeal, selectedDate, enabledSlots, dirty]);

  const refresh = useCallback(
    async (nextMonth = month) => {
      const data = await mealsApi.getMonth(groupId, nextMonth);
      setMeals(Array.from(data ?? []));
    },
    [groupId, month],
  );

  // Live updates: another member saved a meal entry for this group.
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    return onRealtime((event) => {
      if (event === "meal-updated") refreshRef.current();
    });
  }, []);

  const manualRefresh = async () => {
    setRefreshing(true);
    try {
      await refresh();
    } catch (ex) {
      showToast({ status: "error", title: t("meals.refresh"), description: ex?.message });
    } finally {
      setRefreshing(false);
    }
  };

  const changeMonth = async (nextMonth) => {
    if (!nextMonth) return;
    const { first } = monthRange(nextMonth);
    setMonth(nextMonth);
    setDirty(false);
    setSelectedDate(`${nextMonth}-${String(first.getDate()).padStart(2, "0")}`);
    try {
      await refresh(nextMonth);
    } catch (ex) {
      showToast({ status: "error", title: t("meals.refresh"), description: ex?.message });
    }
  };

  const selectDate = (date) => {
    setDirty(false);
    setSelectedDate(date);
  };

  const setSlot = (slot, value) => {
    setDirty(true);
    setDraft((current) => ({ ...current, [slot]: value }));
  };

  const save = async () => {
    if (isPastCutoff) {
      showToast({ status: "warning", title: t("meals.lockedToast", { hour: cutoffHour }) });
      return;
    }
    setSaving(true);
    try {
      await mealsApi.upsert(groupId, { date: selectedDate, slots: draft });
      await refresh(month);
      setDirty(false);
      showToast({ status: "success", title: t("meals.saved") });
    } catch (error) {
      showToast({
        status: "error",
        title: t("meals.couldNotSave"),
        description: error?.response?.data?.msg || error?.message,
      });
    } finally {
      setSaving(false);
    }
  };

  const deleteOwnEntry = async () => {
    if (!ownMeal?._id || isPastCutoff) {
      showToast({
        status: ownMeal?._id ? "warning" : "info",
        title: ownMeal?._id ? t("meals.lockedToast", { hour: cutoffHour }) : t("meals.noEntry"),
      });
      return;
    }
    setDeleting(true);
    try {
      await mealsApi.deleteEntry(ownMeal._id);
      await refresh(month);
      setDirty(false);
      showToast({ status: "success", title: t("meals.deleted") });
    } catch (error) {
      showToast({
        status: error?.status === 410 ? "warning" : "error",
        title: error?.status === 410 ? t("meals.gone") : t("meals.couldNotDelete"),
        description: error?.message,
      });
    } finally {
      setDeleting(false);
    }
  };

  const { days } = monthRange(month);
  const dateOptions = Array.from(
    { length: days },
    (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`,
  );

  // Centre the selected day in the rail whenever it changes.
  useEffect(() => {
    const rail = railRef.current;
    const el = rail?.querySelector(`[data-date="${selectedDate}"]`);
    if (!rail || !el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    rail.scrollTo({
      left: el.offsetLeft - (rail.clientWidth - el.offsetWidth) / 2,
      behavior: reduce ? "auto" : "smooth",
    });
  }, [selectedDate, month]);

  const selectedCount = enabledSlots.filter((slot) => {
    const value = draft[slot];
    return value?.state === "consumed" || value?.state === "confirmed_zero";
  }).length;
  const totalPortions = enabledSlots.reduce((sum, slot) => {
    const value = draft[slot];
    return value?.state === "consumed" ? sum + Number(value.portionSubunits || 0) : sum;
  }, 0);

  const locale = lang === "bn" ? "bn-BD" : "en-GB";
  const fmtDate = (date, options) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: "Asia/Dhaka" }).format(
      new Date(`${date}T12:00:00+06:00`),
    );

  return (
    <div className="min-w-0 space-y-3">
      {/* ── Day card ─────────────────────────────────────────── */}
      <section className="min-w-0 overflow-hidden rounded-2xl border border-(--bd) bg-(--bgs)">
        <div className="flex items-center justify-between gap-2 px-3 pt-2.5 sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-(--pale) text-(--p)">
              <LuCalendarDays size={15} aria-hidden="true" />
            </span>
            <h2 className="truncate text-[15px] font-extrabold text-(--tp)">
              {formatMonth(month, lang)}
            </h2>
          </div>
          <div className="flex shrink-0 items-center">
            <Button
              variant="ghost"
              size="sm"
              isRound
              ariaLabel={t("meals.prevMonth")}
              onClick={() => changeMonth(addMonths(month, -1))}
            >
              <LuChevronLeft size={17} />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              isRound
              ariaLabel={t("meals.nextMonth")}
              onClick={() => changeMonth(addMonths(month, 1))}
            >
              <LuChevronRight size={17} />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              isRound
              ariaLabel={t("meals.refresh")}
              isLoading={refreshing}
              onClick={manualRefresh}
            >
              <LuRefreshCw size={15} />
            </Button>
          </div>
        </div>

        <div
          ref={railRef}
          role="group"
          aria-label={t("meals.daysAria")}
          className="relative flex gap-1.5 overflow-x-auto px-3 py-3 [scrollbar-width:none] sm:px-4 [&::-webkit-scrollbar]:hidden"
        >
          {dateOptions.map((date) => {
            const active = selectedDate === date;
            const isToday = date === today;
            const status = dayStatus(date);
            return (
              <button
                key={date}
                type="button"
                data-date={date}
                aria-pressed={active}
                aria-current={isToday ? "date" : undefined}
                onClick={() => selectDate(date)}
                className={`flex min-h-[58px] w-[50px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl border text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--p) ${active
                    ? "border-(--p) bg-(--p) text-(--bgs)"
                    : isToday
                      ? "border-(--p)/45 bg-(--pale) text-(--p)"
                      : "border-(--bd) bg-(--bgs) text-(--tm) hover:border-(--bd2)"
                  }`}
              >
                <span className="text-[10px] font-semibold leading-none opacity-80">
                  {fmtDate(date, { weekday: "short" })}
                </span>
                <span className="text-[16px] font-extrabold leading-none tabular-nums">
                  {n(Number(date.slice(-2)))}
                </span>
                <span
                  aria-hidden="true"
                  className={`size-1.5 rounded-full ${status === "full"
                      ? "bg-current"
                      : status === "partial"
                        ? "border border-current"
                        : "opacity-0"
                    }`}
                />
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-(--bd) px-3 py-3 sm:px-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-[15px] font-extrabold text-(--tp)">
                {fmtDate(selectedDate, { weekday: "long", day: "numeric", month: "long" })}
              </h3>
              {selectedDate === today && (
                <span className="shrink-0 rounded-full bg-(--pale) px-2 py-0.5 text-[11px] font-bold text-(--p)">
                  {t("board.today")}
                </span>
              )}
            </div>
            <p
              className={`mt-0.5 flex items-center gap-1.5 text-xs font-semibold ${isPastCutoff ? "text-(--warning)" : "text-(--tm)"
                }`}
            >
              {isPastCutoff ? (
                <LuLockKeyhole size={13} aria-hidden="true" />
              ) : (
                <LuClock size={13} aria-hidden="true" />
              )}
              {isPastCutoff
                ? t("meals.lockedAfter", { hour: cutoffHour })
                : tx("meals.closesAt", "Entries close at {hour}:00", {
                  hour: String(cutoffHour).padStart(2, "0"),
                })}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {dirty && (
              <span className="rounded-full bg-(--warning-bg) px-2.5 py-1 text-xs font-bold text-(--warning)">
                {tx("meals.unsaved", "Unsaved changes")}
              </span>
            )}
            <span className="rounded-full bg-(--bgm) px-2.5 py-1 text-xs font-bold tabular-nums text-(--ts)">
              {n(selectedCount)}/{n(enabledSlots.length)}
            </span>
            <span className="rounded-full bg-(--pale) px-2.5 py-1 text-xs font-bold tabular-nums text-(--p)">
              {formatPortions(totalPortions, n)}×
            </span>
          </div>
        </div>
      </section>

      <SegmentedControl
        ariaLabel={t("meals.monthlyMeals")}
        value={view}
        onChange={setView}
        options={[
          { value: "today", label: t("board.today"), icon: LuUtensilsCrossed },
          { value: "grid", label: t("members.title"), icon: LuCalendarDays },
          { value: "guests", label: tx("meals.guests", "Guest meals") },
          ...(canAdminMeals ? [{ value: "admin", label: t("exp.advanced") }] : []),
        ]}
      />

      {view === "today" && (
        <>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {enabledSlots.map((slot) => (
              <SlotCard
                key={slot}
                slot={slot}
                n={n}
                value={draft[slot] || { state: "unknown" }}
                isDisabled={isPastCutoff}
                onChange={(value) => setSlot(slot, value)}
              />
            ))}
          </div>

          <StickyActions>
            {ownMeal?._id && (
              <Button
                variant="danger"
                size="lg"
                isRound
                isLoading={deleting}
                isDisabled={isPastCutoff}
                ariaLabel={t("meals.deleteEntry")}
                onClick={deleteOwnEntry}
              >
                <LuTrash2 size={18} />
              </Button>
            )}
            <Button
              variant="primary"
              size="lg"
              isFullWidth
              className="rounded-xl"
              isLoading={saving}
              isDisabled={isPastCutoff || !dirty}
              onClick={save}
            >
              {t("meals.saveEntry")}
            </Button>
          </StickyActions>
        </>
      )}

      {view === "grid" && (
        <MealMonthGrid
          month={month}
          meals={meals}
          memberships={initialMemberships}
          enabledSlots={enabledSlots}
          profileId={profileId}
        />
      )}

      {view === "guests" && (
        <GuestMealPanel
          groupId={groupId}
          enabledSlots={enabledSlots}
          month={month}
          initialGuests={initialGuests}
        />
      )}

      {view === "admin" && canAdminMeals && (
        <AdminMealTools
          groupId={groupId}
          memberships={initialMemberships}
          enabledSlots={enabledSlots}
          onApplied={() => refresh(month)}
        />
      )}
    </div>
  );
}