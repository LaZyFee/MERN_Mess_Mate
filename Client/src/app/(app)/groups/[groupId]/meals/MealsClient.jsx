"use client";

/**
 * Meals tab.
 *
 *   1. Month card  — month stepper + refresh, entry counts, and one primary
 *                    button: "Add today's meal" (opens the entry modal).
 *   2. View tabs   — My meals (table) / Members grid / Guests / Admin.
 *   3. My meals    — every day of the month × slot columns + Total. The pencil
 *                    affordance is currently switched off there (`canEdit`),
 *                    and editing happens from the owner's mess daily sheet on
 *                    the overview, which can also edit any member's row.
 *                    In the modal a slot can be cleared back to "Not set".
 *
 * All colours are theme variables; strings go through i18n; feedback via toasts.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LuCalendarDays,
  LuChevronLeft,
  LuChevronRight,
  LuPlus,
  LuRefreshCw,
  LuTable2,
} from "react-icons/lu";
import Button from "@/components/shared/Button";
import { useToast } from "@/components/shared/ToastProvider";
import { SegmentedControl } from "../GroupUI";
import GuestMealPanel from "./GuestMealPanel";
import MealMonthGrid from "./MealMonthGrid";
import AdminMealTools from "./AdminMealTools";
import MealEntryModal from "./MealEntryModal";
import MyMealsTable from "./MyMealsTable";
import { SLOT_KEYS, civilDate, formatPortions, mealUserId, slotState, useTx } from "./mealsShared";
import { mealsApi } from "@/lib/api/meals";
import { onRealtime } from "@/components/realtime/RealtimeProvider";
import { addMonths, dhakaToday, formatMonth, monthRange } from "@/lib/utils/format";
import { useT } from "@/lib/i18n/LangProvider";
import { useMoney } from "@/lib/hooks/useMoney";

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
  const today = dhakaToday();

  const [month, setMonth] = useState(initialMonth);
  const [meals, setMeals] = useState(initialMeals ?? []);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [view, setView] = useState("mine");
  const [editorDate, setEditorDate] = useState(null); // null = modal closed
  const [lastEditorDate, setLastEditorDate] = useState(today); // keeps content during close animation
  const [editorMemberId, setEditorMemberId] = useState(""); // "" = the signed-in member

  const enabledSlots = useMemo(
    () =>
      (initialGroup?.mealSlots?.length ? initialGroup.mealSlots : SLOT_KEYS).filter((slot) =>
        SLOT_KEYS.includes(slot),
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
  const isLockedDate = useCallback(
    (date) => date < today || (date === today && currentHour >= cutoffHour),
    [today, currentHour, cutoffHour],
  );

  const myMembership = (initialMemberships ?? []).find(
    (membership) => String(mealUserId(membership)) === String(profileId),
  );
  const myRole = myMembership?.role || initialGroup?.myRole;
  const canAdminMeals = myRole === "owner";

  // My entries for the month, keyed by date.
  const ownMeals = useMemo(() => {
    const map = new Map();
    meals.forEach((meal) => {
      if (String(mealUserId(meal)) === String(profileId)) map.set(civilDate(meal.date), meal);
    });
    return map;
  }, [meals, profileId]);

  // Group admins can record meals for any active member; `${userId}|${date}` → meal.
  const tenantOptions = useMemo(
    () =>
      canAdminMeals
        ? (initialMemberships ?? [])
            .filter((membership) => membership?.userId && !membership.leftAt && !membership.endDate)
            .map((membership) => ({
              id: String(mealUserId(membership)),
              name:
                membership.displayName ||
                membership.userId?.username ||
                t("members.memberFallback"),
            }))
        : null,
    [canAdminMeals, initialMemberships, t],
  );

  const mealsByUserDate = useMemo(() => {
    const map = new Map();
    meals.forEach((meal) => {
      map.set(`${mealUserId(meal)}|${civilDate(meal.date)}`, meal);
    });
    return map;
  }, [meals]);

  // The draft source for the editor: another member's entries or my own.
  // The modal reads from `mealsByMember` when an admin picks someone, so keep
  // this map as the "my rows" fallback only.
  const editorMeals = ownMeals;

  const { days } = monthRange(month);
  const dates = useMemo(
    () => Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`),
    [month, days],
  );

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
  useEffect(() => onRealtime((event) => {
    if (event === "meal-updated") refreshRef.current();
  }), []);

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
    setMonth(nextMonth);
    try {
      await refresh(nextMonth);
    } catch (ex) {
      showToast({ status: "error", title: t("meals.refresh"), description: ex?.message });
    }
  };

  const openEditor = async (date, memberId = "") => {
    // The modal only edits the month on screen, so jump there first.
    if (!date.startsWith(month)) await changeMonth(date.slice(0, 7));
    setEditorMemberId(canAdminMeals ? memberId || "" : "");
    setLastEditorDate(date);
    setEditorDate(date);
  };

  const save = async (date, slots, memberId) => {
    // Another member's row is an admin action and is not bound by the entry cutoff.
    const forSelf = !memberId || memberId === String(profileId);
    if (forSelf && isLockedDate(date)) {
      showToast({ status: "warning", title: t("meals.lockedToast", { hour: cutoffHour }) });
      return;
    }
    setSaving(true);
    try {
      const data = await mealsApi.upsert(groupId, { date, slots, ...(forSelf ? {} : { userId: memberId }) });
      // Reflect the saved row immediately (the upsert answers with it), so the
      // table never shows a stale number if the background refresh lags.
      const saved = data?.data || data;
      if (saved?._id) {
        setMeals((current) => {
          const next = current.filter(
            (meal) =>
              !(
                String(mealUserId(meal)) === String(mealUserId(saved)) &&
                civilDate(meal.date) === civilDate(saved.date)
              ),
          );
          next.push(saved);
          return next;
        });
      }
      await refresh(month);
      setEditorDate(null);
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

  // Month summary chips
  const loggedDays = dates.filter((date) => {
    const meal = ownMeals.get(date);
    return meal && enabledSlots.some((slot) => slotState(meal, slot).state !== "unknown");
  }).length;
  const monthPortions = dates.reduce((sum, date) => {
    const meal = ownMeals.get(date);
    return (
      sum +
      enabledSlots.reduce((s, slot) => {
        const v = slotState(meal, slot);
        return v.state === "consumed" ? s + Number(v.portionSubunits || 0) : s;
      }, 0)
    );
  }, 0);

  const locale = lang === "bn" ? "bn-BD" : "en-GB";
  const fmtDate = (date, options) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: "Asia/Dhaka" }).format(
      new Date(`${date}T12:00:00+06:00`),
    );

  return (
    <div className="min-w-0 space-y-3">
      {/* ── Month card ───────────────────────────────────────── */}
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
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="outline" size="sm" isRound ariaLabel={t("meals.prevMonth")} onClick={() => changeMonth(addMonths(month, -1))}>
              <LuChevronLeft size={17} />
            </Button>
            <Button variant="outline" size="sm" isRound ariaLabel={t("meals.nextMonth")} onClick={() => changeMonth(addMonths(month, 1))}>
              <LuChevronRight size={17} />
            </Button>
            <Button variant="outline" size="sm"
              ariaLabel={t("meals.refresh")}
              isLoading={refreshing}
              onClick={manualRefresh}
              rightIcon={<LuRefreshCw size={15} />}
            >
              Refresh
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 pb-3 pt-2 sm:px-4">
          <div className="flex items-center gap-1.5">
            <span className="rounded-full bg-(--bgm) px-2.5 py-1 text-xs font-bold tabular-nums text-(--ts)">
              {n(loggedDays)}/{n(days)} {tx("meals.days", "days")}
            </span>
            <span className="rounded-full bg-(--pale) px-2.5 py-1 text-xs font-bold tabular-nums text-(--p)">
              {formatPortions(monthPortions, n)}×
            </span>
          </div>
          <Button
            variant="primary"
            size="md"
            className="w-full rounded-xl sm:w-auto"
            leftIcon={<LuPlus size={16} />}
            onClick={() => openEditor(today)}
          >
            {tx("meals.addToday", "Add today's meal")}
          </Button>
        </div>
      </section>

      <SegmentedControl
        ariaLabel={t("meals.monthlyMeals")}
        value={view}
        onChange={setView}
        options={[
          { value: "mine", label: tx("meals.myMeals", "My meals"), icon: LuTable2 },
          { value: "grid", label: t("members.title"), icon: LuCalendarDays },
          { value: "guests", label: tx("meals.guests", "Guest meals") },
          ...(canAdminMeals ? [{ value: "admin", label: t("exp.advanced") }] : []),
        ]}
      />

      {view === "mine" && (
        <MyMealsTable
          dates={dates}
          ownMeals={ownMeals}
          enabledSlots={enabledSlots}
          today={today}
          isLockedDate={isLockedDate}
          onEdit={openEditor}
          fmtDate={fmtDate}
          canEdit={false}
        />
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

      <MealEntryModal
        isOpen={editorDate !== null}
        onClose={() => setEditorDate(null)}
        initialDate={editorDate ?? lastEditorDate}
        initialMemberId={editorMemberId}
        month={month}
        ownMeals={editorMeals}
        mealsByMember={canAdminMeals ? mealsByUserDate : null}
        tenants={tenantOptions}
        enabledSlots={enabledSlots}
        isLockedDate={isLockedDate}
        cutoffHour={cutoffHour}
        saving={saving}
        onSave={save}
      />
    </div>
  );
}