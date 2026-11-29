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
import RadioGroup from "@/components/shared/RadioGroup";
import Select from "@/components/shared/Select";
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
    date: dhakaToday(),
    slot: enabledSlots[0] || "lunch",
    portionSubunits: 500,
    poolMode: "individual",
    eventPoolRef: "",
  });
  const previousMonth = useRef(month);

  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));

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

  const submit = async () => {
    setSaving(true);
    try {
      await mealsApi.createGuest(groupId, {
        date: form.date,
        guestName: form.guestName.trim(),
        slot: form.slot,
        portionSubunits: Number(form.portionSubunits),
        poolMode: form.poolMode,
        eventPoolRef: form.eventPoolRef.trim(),
      });
      await loadMonth(month); // list always reflects the month being viewed
      setForm((current) => ({ ...current, guestName: "", eventPoolRef: "" }));
      showToast({ status: "success", title: tx("meals.guestAdded", "Guest meal added") });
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
          <DatePicker
            size="lg"
            label={t("exp.date")}
            value={form.date}
            onChange={(event) => update("date", event.target.value)}
          />
          <Select
            size="lg"
            label={t("meals.mealMonth")}
            value={form.slot}
            options={enabledSlots.map((slot) => ({
              value: slot,
              label: t(`meals.slot.${slot}`),
            }))}
            onChange={(event) => update("slot", event.target.value)}
          />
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
          <RadioGroup
            name="guest-pool"
            label={t("money.kind")}
            value={form.poolMode}
            size="md"
            orientation="vertical"
            options={[
              {
                value: "individual",
                label: tx("meals.poolIndividual", "Individual — host pays"),
              },
              {
                value: "universal",
                label: tx("meals.poolUniversal", "Universal — shared pool"),
              },
            ]}
            onChange={(event) => update("poolMode", event.target.value)}
          />
        </div>

        <Button
          variant="primary"
          size="lg"
          isFullWidth
          className="mt-4 rounded-xl"
          isLoading={saving}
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
            {groups.map(([date, items]) => (
              <div key={date}>
                <div className="mb-1.5 flex items-center justify-between px-0.5">
                  <h4 className="text-[13px] font-bold text-(--tp)">{fmtDay(date)}</h4>
                  <span className="text-xs font-semibold tabular-nums text-(--tm)">
                    {formatPortions(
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
                            <span className="rounded-full bg-(--bgm) px-1.5 py-px font-semibold text-(--ts)">
                              {guest.poolMode === "universal"
                                ? tx("meals.poolShared", "Shared pool")
                                : tx("meals.poolHost", "Host pays")}
                            </span>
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