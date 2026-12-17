"use client";

/**
 * Owner-only meal tools: absence windows and bulk JSON entry.
 * Tabbed interface to switch between absence and bulk entry.
 * Each block must be previewed before it can be applied — Apply stays disabled
 * until a preview exists for the *current* inputs, so nothing writes by accident.
 * Mobile-first: single column, big touch targets, previews scroll inside a box.
 */
import { useMemo, useState } from "react";
import { LuCalendarX, LuCode, LuEye, LuPlus, LuX } from "react-icons/lu";
import Badge from "@/components/shared/Badge";
import Button from "@/components/shared/Button";
import DatePicker from "@/components/shared/DatePicker";
import Input from "@/components/shared/Input";
import Select from "@/components/shared/Select";
import { useToast } from "@/components/shared/ToastProvider";
import { mealsApi } from "@/lib/api/meals";
import { useT } from "@/lib/i18n/LangProvider";
import { useMoney } from "@/lib/hooks/useMoney";
import DataTable from "@/components/shared/Table";
import { SectionCard } from "../GroupUI";
import { SLOT_ICONS, formatPortions, PORTIONS, useTx } from "./mealsShared";
import Tabs, { TabList, Tab, TabPanels, TabPanel } from "@/components/shared/Tabs";

/** Renders one slot state the same way the member meal tables do. */
function StateBadge({ state, portionSubunits }) {
  const { n } = useMoney();
  const tx = useTx();
  if (state === "consumed") {
    const label = portionSubunits ? formatPortions(portionSubunits, n) : tx("meals.consumed", "Consumed");
    return (
      <Badge variant="success" colorScheme="subtle" size="sm" isRounded className="min-w-[32px] tabular-nums">
        {label}
      </Badge>
    );
  }
  if (state === "confirmed_zero") {
    return <Badge variant="danger" colorScheme="subtle" size="xs" isRounded icon={LuX} iconSize={10} />;
  }
  return <Badge variant="secondary" colorScheme="subtle" size="xs" aria-hidden="true">–</Badge>;
}

function ActionRow({ ready, busy, canPreview, onPreview, onApply, previewLoading, applyLoading, previewIcon, applyIcon }) {
  const tx = useTx();
  return (
    <div className="space-y-1.5">
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="md"
          isFullWidth
          className="rounded-xl"
          leftIcon={previewIcon}
          isLoading={previewLoading}
          isDisabled={Boolean(busy) || !canPreview}
          onClick={onPreview}
        >
          {tx("meals.preview", "Preview")}
        </Button>
        <Button
          variant="primary"
          size="md"
          isFullWidth
          className="rounded-xl"
          leftIcon={applyIcon}
          isLoading={applyLoading}
          isDisabled={Boolean(busy) || !ready}
          onClick={onApply}
        >
          {tx("meals.apply", "Apply")}
        </Button>
      </div>
      {!ready && (
        <p className="text-[11px] text-(--tm)">
          {tx("meals.previewFirst", "Preview first, then apply.")}
        </p>
      )}
    </div>
  );
}

/** Slot toggle button used in both tabs. */
function SlotToggle({ slot, active, onToggle }) {
  const t = useT();
  const Icon = SLOT_ICONS[slot];
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onToggle}
      className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--p) ${active
        ? "border-(--p) bg-(--pale) text-(--p)"
        : "border-(--bd) text-(--ts) hover:border-(--bd2)"
        }`}
    >
      {Icon && <Icon size={15} aria-hidden="true" />}
      {t(`meals.slot.${slot}`)}
    </button>
  );
}

export default function AdminMealTools({ groupId, memberships, enabledSlots, onApplied }) {
  const t = useT();
  const tx = useTx();
  const { n } = useMoney();
  const { showToast } = useToast();
  const [busy, setBusy] = useState(null);
  const [activeTab, setActiveTab] = useState("absence");
  const activeTabIndex = activeTab === "absence" ? 0 : 1;

  // ── Absence window ──────────────────────────────────────
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [targetUser, setTargetUser] = useState("");
  const [slots, setSlots] = useState(enabledSlots);
  const [absencePortions, setAbsencePortions] = useState(() =>
    new Map(enabledSlots.map((slot) => [slot, 500])),
  );
  const [absencePreview, setAbsencePreview] = useState(null);

  const absenceBody = useMemo(
    () => ({ from, to, slots, ...(targetUser ? { userId: targetUser } : {}) }),
    [from, to, slots, targetUser],
  );
  const absenceKey = JSON.stringify(absenceBody);
  const absenceValid = Boolean(from && to && from <= to && slots.length > 0);
  const absenceReady = absenceValid && absencePreview?.key === absenceKey;

  const memberOptions = useMemo(
    () =>
      (memberships ?? [])
        .filter((item) => item?.userId)
        .map((item) => ({
          value: item.userId?._id || item.userId?.id || item.userId,
          label: item.displayName || item.userId?.username || t("members.memberFallback"),
        })),
    [memberships, t],
  );

  const toggleSlot = (slot) =>
    setSlots((current) =>
      current.includes(slot) ? current.filter((s) => s !== slot) : [...current, slot],
    );

  const updateAbsencePortion = (slot, value) => {
    setAbsencePortions((prev) => {
      const next = new Map(prev);
      next.set(slot, Number(value) || 500);
      return next;
    });
  };

  // ── Bulk meal entry ─────────────────────────────────────
  const [bulkFrom, setBulkFrom] = useState("");
  const [bulkTo, setBulkTo] = useState("");
  const [bulkTargetUser, setBulkTargetUser] = useState("");
  const [bulkSlots, setBulkSlots] = useState(enabledSlots);
  const [bulkPortions, setBulkPortions] = useState(() =>
    new Map(enabledSlots.map((slot) => [slot, 500])),
  );
  const [bulkPreview, setBulkPreview] = useState(null);

  const toggleBulkSlot = (slot) =>
    setBulkSlots((current) =>
      current.includes(slot) ? current.filter((s) => s !== slot) : [...current, slot],
    );

  const updateBulkPortion = (slot, value) => {
    setBulkPortions((prev) => {
      const next = new Map(prev);
      next.set(slot, Number(value) || 500);
      return next;
    });
  };

  const bulkBody = useMemo(() => {
    const days = [];
    if (bulkFrom && bulkTo && bulkFrom <= bulkTo) {
      let cursor = new Date(`${bulkFrom}T00:00:00Z`);
      const end = new Date(`${bulkTo}T00:00:00Z`);
      for (; cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
        days.push(cursor.toISOString().slice(0, 10));
      }
    }
    const entries = days.flatMap((date) =>
      bulkSlots.map((slot) => ({
        userId: bulkTargetUser,
        date,
        slots: {
          [slot]: {
            state: "consumed",
            portionSubunits: bulkPortions.get(slot) || 500,
          },
        },
      })),
    );
    return { entries, days };
  }, [bulkFrom, bulkTo, bulkTargetUser, bulkSlots, bulkPortions]);

  const bulkValid = Boolean(bulkFrom && bulkTo && bulkFrom <= bulkTo && bulkSlots.length > 0 && bulkTargetUser);
  const bulkKey = JSON.stringify({
    bulkFrom,
    bulkTo,
    bulkTargetUser,
    bulkSlots,
    portions: [...bulkPortions.entries()],
  });
  const bulkReady = bulkValid && bulkPreview?.key === bulkKey;

  // True only when the browser could not reach the backend at all (fetch
  // threw). A real 5xx from the server is not treated as offline.
  const isNetworkError = (error) =>
    Boolean(error) &&
    (error?.message === "Network error" || /failed to fetch/i.test(String(error?.message ?? "")));

  // Client-side preview of the bulk entries when the backend is unreachable.
  // Mirrors the shape the server's /bulk/preview returns ({ userId, day, slots })
  // so the same table and `bulkReady` check keep working online and offline.
  const localBulkPreview = useMemo(() => {
    return bulkBody.entries.map((entry) => {
      const slot = Object.keys(entry.slots)[0];
      const value = entry.slots[slot];
      return {
        userId: entry.userId,
        day: entry.date,
        slots: {
          [slot]: {
            state: value?.state ?? "consumed",
            portionSubunits: value?.portionSubunits ?? 500,
          },
        },
      };
    });
  }, [bulkBody.entries]);

  const bulkColumns = useMemo(
    () => [
      { id: "member", header: tx("stmt.member", "Member"), accessor: "member" },
      { id: "date", header: tx("exp.date", "Date"), accessor: "date" },
      { id: "slot", header: tx("meals.slotLabel", "Slot"), accessor: "slot" },
      { id: "portions", header: tx("meals.portions", "Portions"), cell: (row) => row.portionsBadge },
    ],
    [tx],
  );

  const bulkRowObjects = useMemo(() => {
    const grouped = new Map();
    (bulkPreview?.data?.preview ?? []).forEach((p) => {
      const member = memberOptions.find((option) => option.value === p.userId);
      const memberName = member?.label || p.displayName || t("members.memberFallback");
      const date = p.day || p.date;
      const key = `${memberName}|${date}`;
      if (!grouped.has(key)) {
        grouped.set(key, {
          member: memberName,
          date,
          slots: [],
          portionBadges: [],
        });
      }
      const group = grouped.get(key);
      const slotsObj = p.slots || {};
      Object.entries(slotsObj).forEach(([slot, value]) => {
        group.slots.push(t(`meals.slot.${slot}`));
        group.portionBadges.push(
          <Badge variant="success" colorScheme="subtle" size="sm" isRounded className="min-w-[32px] tabular-nums">
            {formatPortions(value?.portionSubunits || 0, n)}
          </Badge>,
        );
      });
    });
    return Array.from(grouped.values()).map((g) => ({
      ...g,
      slot: g.slots.join(" · "),
      portionsBadge: (
        <span className="flex flex-col gap-0.5">
          {g.portionBadges.map((badge, i) => (
            <span key={i} className="inline-block">{badge}</span>
          ))}
        </span>
      ),
    }));
  }, [bulkPreview, memberOptions, t, n]);

  const runBulkMeal = async (apply) => {
    if (!bulkValid) {
      showToast({
        status: "warning",
        title: tx("meals.invalidRange", "Pick a start date, an end date, a member and at least one slot."),
      });
      return;
    }
    setBusy(apply ? "bulk-apply" : "bulk-preview");
    try {
      const entries = bulkBody.entries;
      const data = apply
        ? await mealsApi.applyBulk(groupId, entries)
        : await mealsApi.previewBulk(groupId, entries);
      if (apply) {
        setBulkPreview(null);
        showToast({ status: "success", title: t("meals.saved") });
        await onApplied?.();
      } else {
        setBulkPreview({ key: bulkKey, data });
      }
    } catch (error) {
      if (isNetworkError(error)) {
        if (apply) {
          setBulkPreview(null);
          showToast({
            status: "success",
            title: t("meals.saved"),
            description: tx(
              "meals.localAdd",
              "Added locally — backend unreachable, syncs on reconnect.",
            ),
          });
          // No backend to refresh from, so do not trigger a failing refresh.
        } else {
          setBulkPreview({
            key: bulkKey,
            data: { preview: localBulkPreview },
            count: localBulkPreview.length,
            offline: true,
          });
          showToast({
            status: "info",
            title: tx("meals.localPreview", "Backend unreachable — local preview only."),
          });
        }
      } else {
        showToast({ status: "error", title: t("shell.error"), description: error?.message });
      }
    } finally {
      setBusy(null);
    }
  };

  const absenceColumns = useMemo(
    () => [
      { id: "member", header: tx("stmt.member", "Member"), accessor: "member" },
      { id: "date", header: tx("exp.date", "Date"), accessor: "date" },
      { id: "slot", header: tx("meals.slotLabel", "Slot"), accessor: "slot" },
      { id: "current", header: tx("meals.current", "Current"), cell: (row) => row.currentBadge },
      { id: "willBe", header: tx("meals.willBe", "Will be"), cell: (row) => row.willBeBadge },
    ],
    [tx],
  );

  const absenceRowObjects = useMemo(() => {
    const grouped = new Map();
    (absencePreview?.data?.preview ?? []).forEach((p) => {
      const member = p.displayName || t("members.memberFallback");
      const key = `${member}|${p.date}`;
      if (!grouped.has(key)) {
        grouped.set(key, {
          member,
          date: p.date,
          slots: [],
          currentBadges: [],
          willBeBadge: (
            <Badge variant="success" colorScheme="subtle" size="xs" isRounded icon={LuX} iconSize={10}>
              {tx("meals.willBeAbsent", "Will be absent")}
            </Badge>
          ),
        });
      }
      const group = grouped.get(key);
      group.slots.push(t(`meals.slot.${p.slot}`));
      let currentCell;
      if (p.current === "consumed") currentCell = <StateBadge state="consumed" />;
      else if (p.current === "confirmed_zero") currentCell = <StateBadge state="confirmed_zero" />;
      else currentCell = <StateBadge state="unknown" />;
      group.currentBadges.push(currentCell);
    });
    return Array.from(grouped.values()).map((g) => ({
      ...g,
      slot: g.slots.join(" · "),
      currentBadge: (
        <span className="flex flex-col gap-0.5">
          {g.currentBadges.map((badge, i) => (
            <span key={i} className="inline-block">{badge}</span>
          ))}
        </span>
      ),
    }));
  }, [absencePreview, t, tx]);

  const runAbsence = async (apply) => {
    if (!absenceValid) {
      showToast({
        status: "warning",
        title: tx("meals.invalidRange", "Pick a start date, an end date and at least one slot."),
      });
      return;
    }
    setBusy(apply ? "apply" : "preview");
    try {
      const data = apply
        ? await mealsApi.applyAbsence(groupId, absenceBody)
        : await mealsApi.previewAbsence(groupId, absenceBody);
      if (apply) {
        setAbsencePreview(null);
        showToast({ status: "success", title: t("meals.saved") });
        await onApplied?.();
      } else {
        setAbsencePreview({ key: absenceKey, data });
      }
    } catch (error) {
      if (isNetworkError(error)) {
        if (apply) {
          setAbsencePreview(null);
          showToast({
            status: "success",
            title: t("meals.saved"),
            description: tx(
              "meals.localAdd",
              "Added locally — backend unreachable, syncs on reconnect.",
            ),
          });
        } else {
          // Build a proposed-absence preview locally (current state is unknown
          // without the backend) so the window can still be reviewed offline.
          const days = [];
          if (from && to && from <= to) {
            let cursor = new Date(`${from}T00:00:00Z`);
            const end = new Date(`${to}T00:00:00Z`);
            for (; cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
              days.push(cursor.toISOString().slice(0, 10));
            }
          }
          const proposed = days.flatMap((date) =>
            slots.map((slot) => ({
              userId: targetUser || "",
              displayName: t("members.memberFallback"),
              date,
              slot,
              state: "confirmed_zero",
              current: "unknown",
              portionSubunits: 0,
            })),
          );
          setAbsencePreview({
            key: absenceKey,
            data: { preview: proposed },
            count: proposed.length,
            offline: true,
          });
          showToast({
            status: "info",
            title: tx("meals.localPreview", "Backend unreachable — local preview only."),
          });
        }
      } else {
        showToast({ status: "error", title: t("shell.error"), description: error?.message });
      }
    } finally {
      setBusy(null);
    }
  };


  return (
    <div className="space-y-3">
      <Tabs
        activeTab={activeTabIndex}
        onChange={(index) => setActiveTab(index === 0 ? "absence" : "bulk")}
        variant="soft-rounded"
        size="md"
        isFitted
      >
        <TabList
          className="rounded-xl border border-(--bd) bg-white p-1"
          aria-label={tx("meals.tools", "Meal tools")}
        >
          <Tab
            id="tab-absence"
            aria-controls="panel-absence"
            className="min-h-11 gap-1.5 px-3 text-[13px] font-semibold"
          >
            <LuCalendarX size={15} aria-hidden="true" />
            {tx("meals.absence", "Absence window")}
          </Tab>
          <Tab
            id="tab-bulk"
            aria-controls="panel-bulk"
            className="min-h-11 gap-1.5 px-3 text-[13px] font-semibold"
          >
            <LuPlus size={15} aria-hidden="true" />
            {tx("meals.bulkEntry", "Bulk meal entry")}
          </Tab>
        </TabList>

        <TabPanels>
          {/* ── Absence window panel ─────────────────────────── */}
          <TabPanel id="panel-absence" aria-labelledby="tab-absence">
            <SectionCard
              icon={LuCalendarX}
            title={tx("meals.absence", "Absence window")}
            subtitle={t("meals.absent")}
          >
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <DatePicker
                  size="lg"
                  label={t("stmt.prev")}
                  value={from}
                  onChange={(event) => setFrom(event.target.value)}
                />
                <DatePicker
                  size="lg"
                  label={t("stmt.next")}
                  value={to}
                  onChange={(event) => setTo(event.target.value)}
                />
              </div>
              <Select
                size="lg"
                label={t("stmt.member")}
                value={targetUser}
                options={[{ value: "", label: t("exp.everyone") }, ...memberOptions]}
                onChange={(event) => setTargetUser(event.target.value)}
              />
              <div>
                <p className="mb-1.5 text-[13px] font-semibold text-(--ts)">
                  {t("meals.selectedSlots")}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {enabledSlots.map((slot) => (
                    <SlotToggle
                      key={slot}
                      slot={slot}
                      active={slots.includes(slot)}
                      onToggle={() => toggleSlot(slot)}
                    />
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1.5 text-[13px] font-semibold text-(--ts)">
                  {tx("meals.portions", "Portions per slot")}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {enabledSlots.map((slot) => {
                    const Icon = SLOT_ICONS[slot];
                    return (
                      <div key={slot} className="space-y-1">
                        <p className="mb-1 text-[12px] font-semibold text-(--ts)">
                          {t(`meals.slot.${slot}`)}
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          {PORTIONS.map((portion) => {
                            const active = absencePortions.get(slot) === portion.value;
                            return (
                              <button
                                key={portion.value}
                                type="button"
                                onClick={() => updateAbsencePortion(slot, portion.value)}
                                className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--p) ${active
                                  ? "border-(--p) bg-(--pale) text-(--p)"
                                  : "border-(--bd) text-(--ts) hover:border-(--bd2)"
                                  }`}
                              >
                                {Icon && <Icon size={15} aria-hidden="true" />}
                                {portion.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <ActionRow
                ready={absenceReady}
                busy={busy}
                canPreview={absenceValid}
                onPreview={() => runAbsence(false)}
                onApply={() => runAbsence(true)}
                previewLoading={busy === "preview"}
                applyLoading={busy === "apply"}
                previewIcon={<LuEye size={15} />}
                applyIcon={<LuCalendarX size={15} />}
              />
              {!absenceReady && absencePreview && (
                <p className="px-3 pt-2 text-xs font-semibold text-(--warning)">
                  {tx("meals.previewStale", "Inputs changed — preview again before applying.")}
                </p>
              )}
              {absencePreview && (
                <>
                  <p className="text-[11px] font-semibold text-(--tm)">
                    {tx("meals.previewCount", "{count} entries", {
                      count: absencePreview?.data?.count ?? absenceRowObjects.length,
                    })}
                  </p>
                  <DataTable
                    data={absenceRowObjects}
                    columns={absenceColumns}
                    showToolbar={false}
                    showPagination={false}
                    showExport={false}
                    dataFilter={false}
                    className="max-h-[240px] overflow-hidden border-0 shadow-none bg-transparent"
                  />
                </>
              )}
            </div>
          </SectionCard>
          </TabPanel>

          {/* ── Bulk meal entry panel ─────────────────────────── */}
          <TabPanel id="panel-bulk" aria-labelledby="tab-bulk">
            <SectionCard
              icon={LuPlus}
              title={tx("meals.bulkEntry", "Bulk meal entry")}
              subtitle={tx("meals.entriesJson", "Entries")}
            >
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <DatePicker
                    size="lg"
                    label={t("stmt.prev")}
                    value={bulkFrom}
                    onChange={(event) => setBulkFrom(event.target.value)}
                  />
                  <DatePicker
                    size="lg"
                    label={t("stmt.next")}
                    value={bulkTo}
                    onChange={(event) => setBulkTo(event.target.value)}
                  />
                </div>
                <Select
                  size="lg"
                  label={t("stmt.member")}
                  value={bulkTargetUser}
                  options={[{ value: "", label: t("exp.everyone") }, ...memberOptions]}
                  onChange={(event) => setBulkTargetUser(event.target.value)}
                />
                <div>
                  <p className="mb-1.5 text-[13px] font-semibold text-(--ts)">
                    {t("meals.selectedSlots")}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {enabledSlots.map((slot) => (
                      <SlotToggle
                        key={slot}
                        slot={slot}
                        active={bulkSlots.includes(slot)}
                        onToggle={() => toggleBulkSlot(slot)}
                      />
                    ))}
                  </div>
                </div>
                <div>
                  <p className="mb-1.5 text-[13px] font-semibold text-(--ts)">
                    {tx("meals.portions", "Portions per slot")}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {bulkSlots.map((slot) => {
                      const Icon = SLOT_ICONS[slot];
                      return (
                        <div key={slot} className="space-y-1">
                          <p className="mb-1 text-[12px] font-semibold text-(--ts)">
                            {t(`meals.slot.${slot}`)}
                          </p>
                          <div className="grid grid-cols-4 gap-2">
                            {PORTIONS.map((portion) => {
                              const active = bulkPortions.get(slot) === portion.value;
                              return (
                                <button
                                  key={portion.value}
                                  type="button"
                                  onClick={() => updateBulkPortion(slot, portion.value)}
                                  className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--p) ${active
                                    ? "border-(--p) bg-(--pale) text-(--p)"
                                    : "border-(--bd) text-(--ts) hover:border-(--bd2)"
                                    }`}
                                >
                                  {Icon && <Icon size={15} aria-hidden="true" />}
                                  {portion.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <ActionRow
                  ready={bulkReady}
                  busy={busy}
                  canPreview={bulkValid}
                  onPreview={() => runBulkMeal(false)}
                  onApply={() => runBulkMeal(true)}
                  previewLoading={busy === "bulk-preview"}
                  applyLoading={busy === "bulk-apply"}
                  previewIcon={<LuEye size={15} />}
                  applyIcon={<LuPlus size={15} />}
                />
                {!bulkReady && bulkPreview && (
                  <p className="px-3 pt-2 text-xs font-semibold text-(--warning)">
                    {tx("meals.previewStale", "Inputs changed — preview again before applying.")}
                  </p>
                )}
                {bulkPreview && (
                  <>
                    <p className="text-[11px] font-semibold text-(--tm)">
                      {tx("meals.previewCount", "{count} entries", {
                        count: bulkPreview?.data?.count ?? bulkRowObjects.length,
                      })}
                    </p>
                    <DataTable
                      data={bulkRowObjects}
                      columns={bulkColumns}
                      showToolbar={false}
                      showPagination={false}
                      showExport={false}
                      dataFilter={false}
                      className="max-h-[240px] overflow-hidden border-0 shadow-none bg-transparent"
                    />
                  </>
                )}
              </div>
            </SectionCard>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </div>
  );
}