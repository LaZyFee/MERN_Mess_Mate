"use client";

/**
 * Guest meals — add a visitor's meal, then review the month grouped by day.
 * Mobile-first: stacked form with the same portion control used on the Today
 * view; list rows are grouped under date headers with a per-day portion total.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { LuUserPlus, LuUsers } from "react-icons/lu";
import Button from "@/components/shared/Button";
import Input from "@/components/shared/Input";
import DatePicker from "@/components/shared/DatePicker";
import { useToast } from "@/components/shared/ToastProvider";
import { mealsApi } from "@/lib/api/meals";
import { dhakaToday } from "@/lib/utils/format";
import { useT } from "@/lib/i18n/LangProvider";
import { useMoney } from "@/lib/hooks/useMoney";
import { EmptyState, SectionCard } from "../GroupUI";
import PortionSegments from "./PortionSegments";
import {
  SLOT_ICONS,
  civilDate,
  formatPortions,
  monthBounds,
  useTx,
} from "./mealsShared";

function normalize(data) {
  if (Array.isArray(data)) return { items: data, cursor: null };
  return { items: data?.guests || [], cursor: data?.nextCursor || null };
}

export default function GuestMealPanel({ groupId, enabledSlots, month, initialGuests }) {
  const t = useT();
  const tx = useTx();
  const { n, lang } = useMoney();
  const { showToast } = useToast();

  const [guests, setGuests] = useState(() => normalize(initialGuests).items);
  const [moreCursor, setMoreCursor] = useState(() => normalize(initialGuests).cursor);
  const [saving, setSaving] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [form, setForm] = useState({
    guestName: "",
    from: dhakaToday(),
    to: dhakaToday(),
    slots: enabledSlots.length ? [enabledSlots[0]] : [],
    portionSubunits: 500,
    eventPoolRef: "",
  });
  const previousMonth = useRef(month);

  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  const toggleSlot = (slot) =>
    setForm((current) => {
      const next = current.slots.includes(slot)
        ? current.slots.filter((s) => s !== slot)
        : [...current.slots, slot];
      return { ...current, slots: next };
    });

  const loadMonth = async (monthValue) => {
    const { from, to } = monthBounds(monthValue);
    const { items, cursor } = normalize(await mealsApi.getGuests(groupId, from, to));
    setGuests(items);
    setMoreCursor(cursor);
  };

  // The month stepper lives in the parent — follow it.
  useEffect(() => {
    if (previousMonth.current === month) return;
    previousMonth.current = month;
    loadMonth(month).catch((ex) =>
      showToast({ status: "error", title: t("shell.error"), description: ex?.message }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId, month]);

  const loadMore = async () => {
    if (!moreCursor) return;
    setLoadingMore(true);
    try {
      const { from, to } = monthBounds(month);
      const { items, cursor } = normalize(
        await mealsApi.getGuests(groupId, from, to, moreCursor),
      );
      setGuests((current) => {
        const seen = new Set(current.map((g) => g._id));
        return [...current, ...items.filter((g) => !seen.has(g._id))];
      });
      setMoreCursor(cursor);
    } catch (ex) {
      showToast({ status: "error", title: t("shell.error"), description: ex?.message });
    } finally {
      setLoadingMore(false);
    }
  };

  // Enumerate every date in the inclusive range.
  const dateRange = useMemo(() => {
    const days = [];
    let cursor = new Date(`${form.from}T00:00:00Z`);
    const end = new Date(`${form.to}T00:00:00Z`);
    for (; cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
      days.push(cursor.toISOString().slice(0, 10));
    }
    return days;
  }, [form.from, form.to]);

  // Total number of entries that will be created (days × slots).
  const entryCount = dateRange.length * form.slots.length;

  const valid = Boolean(
    form.guestName.trim() &&
      form.from &&
      form.to &&
      form.from <= form.to &&
      form.slots.length > 0,
  );

  const submit = async () => {
    if (!valid) {
      showToast({
        status: "warning",
        title: tx("meals.invalidRange", "Pick a guest name, a valid date range and at least one slot."),
      });
      return;
    }
    setSaving(true);
    try {
      // Create one guest entry per date × slot.
      for (const date of dateRange) {
        for (const slot of form.slots) {
          await mealsApi.createGuest(groupId, {
            date,
            guestName: form.guestName.trim(),
            slot,
            portionSubunits: Number(form.portionSubunits),
            poolMode: "universal",
            eventPoolRef: form.eventPoolRef.trim(),
          });
        }
      }
      await loadMonth(month);
      setForm((current) => ({ ...current, guestName: "", eventPoolRef: "", slots: enabledSlots.length ? [enabledSlots[0]] : [] }));
      showToast({
        status: "success",
        title: tx("meals.guestAdded", "Guest meal added"),
        description: entryCount > 1 ? `${entryCount} entries` : undefined,
      });
    } catch (error) {
      showToast({
        status: "error",
        title: t("shell.error"),
        description: error?.message || error?.data?.msg,
      });
    } finally {
      setSaving(false);
    }
  };

  // Group by day, newest first.
  const groups = useMemo(() => {
    const map = new Map();
    guests.forEach((guest) => {
      const date = guest.localDate || civilDate(guest.date);
      if (!map.has(date)) map.set(date, []);
      map.get(date).push(guest);
    });
    return [...map.entries()].sort(([a], [b]) => (a < b ? 1 : -1));
  }, [guests]);

  // Slot-wise rollup: guest count + portions per slot (feeds the shared pool / group rate).
  const bySlot = useMemo(() => {
    const map = new Map(enabledSlots.map((slot) => [slot, { guests: 0, portions: 0 }]));
    guests.forEach((guest) => {
      const entry = map.get(guest.slot) || { guests: 0, portions: 0 };
      entry.guests += 1;
      entry.portions += Number(guest.portionSubunits || 0);
      map.set(guest.slot, entry);
    });
    return enabledSlots.map((slot) => ({ slot, ...map.get(slot) }));
  }, [guests, enabledSlots]);

  const totalPortions = guests.reduce((sum, g) => sum + Number(g.portionSubunits || 0), 0);
  const locale = lang === "bn" ? "bn-BD" : "en-GB";
  const fmtDay = (date) =>
    new Intl.DateTimeFormat(locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "Asia/Dhaka",
    }).format(new Date(`${date}T12:00:00+06:00`));

  return (
    <div className="space-y-3">
      <SectionCard
        icon={LuUserPlus}
        title={tx("meals.addGuest", "Add guest meal")}
        subtitle={t("members.add")}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            size="lg"
            label={tx("meals.guestName", "Guest name")}
            value={form.guestName}
            onChange={(event) => update("guestName", event.target.value)}
            placeholder={t("shell.optional")}
          />
          <div className="grid grid-cols-2 gap-2">
            <DatePicker
              size="lg"
              label={t("stmt.prev")}
              value={form.from}
              onChange={(event) => update("from", event.target.value)}
            />
            <DatePicker
              size="lg"
              label={t("stmt.next")}
              value={form.to}
              onChange={(event) => update("to", event.target.value)}
            />
          </div>
          <div>
            <p className="mb-1.5 text-[13px] font-semibold text-(--ts)">
              {t("meals.selectedSlots")}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {enabledSlots.map((slot) => {
                const Icon = SLOT_ICONS[slot];
                const active = form.slots.includes(slot);
                return (
                  <button
                    key={slot}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleSlot(slot)}
                    className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--p) ${active
                      ? "border-(--p) bg-(--pale) text-(--p)"
                      : "border-(--bd) text-(--ts) hover:border-(--bd2)"
                      }`}
                  >
                    {Icon && <Icon size={15} aria-hidden="true" />}
                    {t(`meals.slot.${slot}`)}
                  </button>
                );
              })}
            </div>
          </div>
          <Input
            size="lg"
            label={tx("meals.eventPool", "Event pool")}
            value={form.eventPoolRef}
            onChange={(event) => update("eventPoolRef", event.target.value)}
            placeholder={t("shell.optional")}
          />
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <p className="mb-1.5 text-[13px] font-semibold text-(--ts)">
              {t("meals.totalPortions")}
            </p>
            <PortionSegments
              ariaLabel={t("meals.totalPortions")}
              value={Number(form.portionSubunits)}
              onPick={(value) => update("portionSubunits", value)}
            />
          </div>
          <p className="text-[11px] font-semibold text-(--tm)">
            {tx("meals.previewCount", "{count} entries", { count: entryCount })}
          </p>
          <div className="border border-(--bd) rounded-xl bg-(--bgm)/50 p-3">
            <p className="mb-1 text-[12.5px] font-semibold text-(--tp)">
              {tx("meals.poolUniversal", "Universal — shared pool")}
            </p>
            <p className="text-[12px] text-(--tm)">
              {tx(
                "meals.poolUniversalNote",
                "Every guest meal goes to the shared pool and counts toward the group meal rate.",
              )}
            </p>
          </div>
        </div>

        <Button
          variant="primary"
          size="lg"
          isFullWidth
          className="mt-4 rounded-xl"
          isLoading={saving}
          isDisabled={!valid || saving}
          leftIcon={<LuUserPlus size={16} />}
          onClick={submit}
        >
          {tx("meals.addGuest", "Add guest meal")}
        </Button>
      </SectionCard>

      <SectionCard
        icon={LuUsers}
        title={tx("meals.guests", "Guest meals")}
        subtitle={`${n(guests.length)} ${t("meals.entry")} · ${formatPortions(totalPortions, n)}×`}
      >
        {guests.length === 0 ? (
          <EmptyState
            icon={LuUsers}
            title={t("shell.noResults")}
            body={tx("meals.noGuests", "No guest meals this month.")}
          />
        ) : (
          <div className="space-y-4">
            <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
              {bySlot.map(({ slot, guests: count, portions }) => (
                <div
                  key={slot}
                  className="shrink-0 rounded-xl border border-(--bd) bg-(--bgs) px-3 py-1.5 text-[12px] font-semibold text-(--tp)"
                >
                  <span className="mr-1 text-(--tm)">
                    {t(`meals.slot.${slot}`)}
                  </span>
                  <span className="tabular-nums">{n(count)}</span>
                  <span className="mx-0.5 text-(--tm)">·</span>
                  <span className="tabular-nums text-(--p)">
                    {formatPortions(portions, n)}×
                  </span>
                </div>
              ))}
            </div>
            {groups.map(([date, items]) => (
              <div key={date}>
                <div className="mb-1.5 flex items-center justify-between px-0.5">
                  <h4 className="text-[13px] font-bold text-(--tp)">{fmtDay(date)}</h4>
                  <span className="text-xs font-semibold tabular-nums text-(--tm)">
                    {n(items.length)} · {formatPortions(
                      items.reduce((sum, g) => sum + Number(g.portionSubunits || 0), 0),
                      n,
                    )}
                    ×
                  </span>
                </div>
                <ul className="space-y-1.5">
                  {items.map((guest) => {
                    const Icon = SLOT_ICONS[guest.slot] || LuUsers;
                    return (
                      <li
                        key={guest._id}
                        className="flex min-h-14 items-center gap-3 rounded-xl border border-(--bd) bg-(--bgs) px-3 py-2"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-(--pale) text-(--p)">
                          <Icon size={16} aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-(--tp)">
                            {guest.guestName || tx("meals.guestFallback", "Guest")}
                          </p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-(--tm)">
                            <span>{t(`meals.slot.${guest.slot}`)}</span>
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full bg-(--pale) px-2.5 py-1 text-[13px] font-extrabold tabular-nums text-(--p)">
                          {formatPortions(guest.portionSubunits, n)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            {moreCursor && (
              <Button
                variant="outline"
                size="md"
                isFullWidth
                isLoading={loadingMore}
                isDisabled={loadingMore}
                onClick={loadMore}
              >
                {t("shell.loadMore")}
              </Button>
            )}
          </div>
        )}
      </SectionCard>
    </div>
  );
}