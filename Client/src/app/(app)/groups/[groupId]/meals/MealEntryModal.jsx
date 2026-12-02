"use client";

/**
 * Add / edit a day's meals in a modal (bottom-sheet on mobile).
 * One component for both: "Add today's meal" opens it on today, a table row's
 * edit button opens it on that row's date. When `tenants` is provided the modal
 * also shows a member picker, so a group admin can record someone else's meals.
 * The modal owns its draft, so a realtime refresh of `meals` can never clobber
 * what you are typing.
 * No delete here on purpose — a slot can be put back to "Not set" instead.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { LuLockKeyhole, LuRotateCcw, LuUtensilsCrossed } from "react-icons/lu";
import Button from "@/components/shared/Button";
import DatePicker from "@/components/shared/DatePicker";
import Select from "@/components/shared/Select";
import Modal from "@/components/modals/Modal";
import { useT } from "@/lib/i18n/LangProvider";
import { useMoney } from "@/lib/hooks/useMoney";
import PortionSegments from "./PortionSegments";
import { SLOT_ICONS, formatPortions, slotState, useTx } from "./mealsShared";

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

export default function MealEntryModal({
  isOpen,
  onClose,
  initialDate,
  initialMemberId = "",
  month,
  ownMeals, // Map<date, meal> — the entry being edited (the selected member's)
  mealsByMember = null, // Map<`${memberId}|${date}`, meal> — admins only, with `tenants`
  enabledSlots,
  isLockedDate, // (date) => boolean
  cutoffHour,
  saving,
  onSave, // (date, slots, memberId) => Promise
  tenants = null, // [{ id, name }] — group admins only; enables the member picker
}) {
  const t = useT();
  const tx = useTx();
  const { n } = useMoney();

  const [date, setDate] = useState(initialDate);
  const [memberId, setMemberId] = useState(initialMemberId || "");
  const [draft, setDraft] = useState({});
  const [dirty, setDirty] = useState(false);

  // Read the latest saved data without re-running the load effect on refresh.
  const ownMealsRef = useRef(ownMeals);
  ownMealsRef.current = ownMeals;

  // Admins: `${memberId}|${date}` → meal for every member, so the picker can
  // switch member without the parent re-rendering between selections.
  const mealsByMemberRef = useRef(null);
  mealsByMemberRef.current = mealsByMember;

  const loadDraft = (forDate, forMember = memberId) => {
    const map = mealsByMemberRef.current;
    const meal = map && forMember
      ? map.get(`${forMember}|${forDate}`)
      : ownMealsRef.current.get(forDate);
    const next = {};
    enabledSlots.forEach((slot) => {
      next[slot] = slotState(meal, slot);
    });
    setDraft(next);
    setDirty(false);
  };

  useEffect(() => {
    if (!isOpen) return;
    setDate(initialDate);
    setMemberId(initialMemberId || "");
    loadDraft(initialDate, initialMemberId || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialDate, initialMemberId]);

  const pickDate = (value) => {
    if (!value) return;
    setDate(value);
    loadDraft(value);
  };

  // Switching the member reloads the draft from that member's saved entry.
  const pickMember = (value) => {
    setMemberId(value);
    loadDraft(date, value);
  };

  const memberOptions = useMemo(
    () =>
      (tenants ?? []).map((member) => ({
        value: String(member.id),
        label: member.name,
      })),
    [tenants],
  );

  const locked = isLockedDate(date);
  const { first, last } = useMemo(
    () => ({
      first: `${month}-01`,
      last: `${month}-${String(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()).padStart(2, "0")}`,
    }),
    [month],
  );

  const total = enabledSlots.reduce(
    (sum, slot) =>
      draft[slot]?.state === "consumed" ? sum + Number(draft[slot].portionSubunits || 0) : sum,
    0,
  );
  const hasExisting = ownMeals.has(date);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      header={
        hasExisting
          ? tx("meals.editMeal", "Edit meals")
          : tx("meals.addMeal", "Add meals")
      }
      footer={
        <div className="flex w-full items-center gap-2">
          <span className="shrink-0 rounded-full bg-(--pale) px-3 py-1.5 text-sm font-extrabold tabular-nums text-(--p)">
            {formatPortions(total, n)}×
          </span>
          <Button
            variant="primary"
            size="lg"
            isFullWidth
            className="rounded-xl"
            isLoading={saving}
            isDisabled={locked || !dirty}
            onClick={() => onSave(date, draft, memberId || undefined)}
          >
            {t("meals.saveEntry")}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        {memberOptions.length > 0 && (
          <Select
            size="lg"
            label={t("stmt.member")}
            value={memberId}
            options={memberOptions}
            onChange={(event) => pickMember(event.target.value)}
          />
        )}

        <DatePicker
          size="lg"
          label={t("exp.date")}
          value={date}
          min={first}
          max={last}
          onChange={(event) => pickDate(event.target.value)}
        />

        {locked && (
          <p className="flex items-center gap-1.5 rounded-xl bg-(--warning-bg) px-3 py-2 text-xs font-semibold text-(--warning)">
            <LuLockKeyhole size={14} aria-hidden="true" />
            {t("meals.lockedAfter", { hour: cutoffHour })}
          </p>
        )}

        <div className="grid grid-cols-1 gap-2.5">
          {enabledSlots.map((slot) => (
            <SlotCard
              key={slot}
              slot={slot}
              n={n}
              isDisabled={locked}
              value={draft[slot] || { state: "unknown" }}
              onChange={(value) => {
                setDirty(true);
                setDraft((current) => ({ ...current, [slot]: value }));
              }}
            />
          ))}
        </div>
      </div>
    </Modal>
  );
}
