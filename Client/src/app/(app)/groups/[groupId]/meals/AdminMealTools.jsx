"use client";

/**
 * Owner-only meal tools: absence windows and bulk JSON entry.
 * Each block must be previewed before it can be applied — Apply stays disabled
 * until a preview exists for the *current* inputs, so nothing writes by accident.
 * Mobile-first: single column, big touch targets, previews scroll inside a box.
 */
import { useMemo, useState } from "react";
import { LuCalendarX, LuCode, LuEye, LuPlay, LuUpload } from "react-icons/lu";
import Button from "@/components/shared/Button";
import DatePicker from "@/components/shared/DatePicker";
import Select from "@/components/shared/Select";
import Textarea from "@/components/shared/Textarea";
import { useToast } from "@/components/shared/ToastProvider";
import { mealsApi } from "@/lib/api/meals";
import { dhakaToday } from "@/lib/utils/format";
import { useT } from "@/lib/i18n/LangProvider";
import { SectionCard } from "../GroupUI";
import { SLOT_ICONS, useTx } from "./mealsShared";

function PreviewBox({ preview, ready }) {
  const tx = useTx();
  if (!preview) return null;
  const { data } = preview;
  const count = data?.count ?? data?.preview?.length ?? (Array.isArray(data) ? data.length : null);
  return (
    <div className="overflow-hidden rounded-xl border border-(--bd) bg-(--bgm)">
      <div className="flex items-center justify-between gap-2 border-b border-(--bd) px-3 py-2">
        <span className="text-xs font-bold text-(--tp)">
          {tx("meals.previewReady", "Preview ready")}
        </span>
        {count != null && (
          <span className="rounded-full bg-(--pale) px-2 py-0.5 text-xs font-bold tabular-nums text-(--p)">
            {tx("meals.previewCount", "{count} entries", { count })}
          </span>
        )}
      </div>
      {!ready && (
        <p className="px-3 pt-2 text-xs font-semibold text-(--warning)">
          {tx("meals.previewStale", "Inputs changed — preview again before applying.")}
        </p>
      )}
      <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words p-3 text-[11px] text-(--ts)">
        {JSON.stringify(data, null, 2)}
      </pre>
    </div>
  );
}

function ActionRow({ ready, busy, canPreview, onPreview, onApply, previewLoading, applyLoading, previewIcon, applyIcon }) {
  const t = useT();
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
          {t("stmt.close.preview")}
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

export default function AdminMealTools({ groupId, memberships, enabledSlots, onApplied }) {
  const t = useT();
  const tx = useTx();
  const { showToast } = useToast();
  const [busy, setBusy] = useState(null);

  // ── Absence window ──────────────────────────────────────
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [targetUser, setTargetUser] = useState("");
  const [slots, setSlots] = useState(enabledSlots);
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
      showToast({ status: "error", title: t("shell.error"), description: error?.message });
    } finally {
      setBusy(null);
    }
  };

  // ── Bulk entry ──────────────────────────────────────────
  const [bulkJson, setBulkJson] = useState(
    `[\n  { "userId": "MEMBER_ID", "date": "${dhakaToday()}", "slots": { "lunch": { "state": "consumed", "portionSubunits": 500 } } }\n]`,
  );
  const [bulkPreview, setBulkPreview] = useState(null);
  const bulkReady = bulkPreview?.key === bulkJson;

  const runBulk = async (apply) => {
    setBusy(apply ? "bulk-apply" : "bulk-preview");
    try {
      const entries = JSON.parse(bulkJson);
      if (!Array.isArray(entries)) {
        throw new Error(tx("meals.jsonArray", "Bulk entries must be a JSON array."));
      }
      const data = apply
        ? await mealsApi.applyBulk(groupId, entries)
        : await mealsApi.previewBulk(groupId, entries);
      if (apply) {
        setBulkPreview(null);
        showToast({ status: "success", title: t("meals.saved") });
        await onApplied?.();
      } else {
        setBulkPreview({ key: bulkJson, data });
      }
    } catch (error) {
      showToast({ status: "error", title: t("shell.error"), description: error?.message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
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
              {enabledSlots.map((slot) => {
                const Icon = SLOT_ICONS[slot];
                const active = slots.includes(slot);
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
          <PreviewBox preview={absencePreview} ready={absenceReady} />
        </div>
      </SectionCard>

      <SectionCard
        icon={LuCode}
        title={tx("meals.bulkEntry", "Bulk entry")}
        subtitle="JSON"
      >
        <div className="space-y-3">
          <Textarea
            label={tx("meals.entriesJson", "Entries JSON")}
            className="font-mono text-[12px]"
            value={bulkJson}
            onChange={(event) => setBulkJson(event.target.value)}
            rows={9}
          />
          <ActionRow
            ready={bulkReady}
            busy={busy}
            canPreview={bulkJson.trim().length > 0}
            onPreview={() => runBulk(false)}
            onApply={() => runBulk(true)}
            previewLoading={busy === "bulk-preview"}
            applyLoading={busy === "bulk-apply"}
            previewIcon={<LuPlay size={15} />}
            applyIcon={<LuUpload size={15} />}
          />
          <PreviewBox preview={bulkPreview} ready={bulkReady} />
        </div>
      </SectionCard>
    </div>
  );
}