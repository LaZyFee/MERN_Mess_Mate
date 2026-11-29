"use client";

/**
 * Month-end close (redesigned, logic unchanged).
 * The close is a sequence: check → review → finalize. The panel shows the
 * period state as a three-step track, the checklist as ledger lines with
 * ok/problem icons, and only the actions valid for the current state.
 */
import { useCallback, useState } from "react";
import {
  LuCheck,
  LuChevronLeft,
  LuChevronRight,
  LuCircleAlert,
  LuEye,
  LuLock,
  LuRotateCcw,
  LuTriangleAlert,
} from "react-icons/lu";
import Button from "@/components/shared/Button";
import Input from "@/components/shared/Input";
import Textarea from "@/components/shared/Textarea";
import Modal from "@/components/modals/Modal";
import { useToast } from "@/components/shared/ToastProvider";
import { periodsApi, statementsApi } from "@/lib/api/statements";
import { formatMonth, toMonthString, addMonths } from "@/lib/utils/format";
import { useT } from "@/lib/i18n/LangProvider";
import { useMoney } from "@/lib/hooks/useMoney";
import { LedgerRow } from "../GroupUI";

const CHECK_KEYS = {
  journals_balanced: "stmt.check.journalsBalanced",
  period_editable: "stmt.check.periodEditable",
};

const STEPS = ["open", "review", "finalized"];

function StateTrack({ state, t }) {
  const current = STEPS.indexOf(state);
  return (
    <ol className="flex items-center gap-1.5" aria-label={t("stmt.close.title")}>
      {STEPS.map((step, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li key={step} className="flex min-w-0 flex-1 flex-col gap-1" aria-current={active ? "step" : undefined}>
            <span
              className={`h-1.5 rounded-full ${done || active ? "bg-(--p)" : "bg-(--bd)"} ${active ? "" : done ? "opacity-60" : ""}`}
            />
            <span
              className={`flex items-center gap-1 truncate text-xs ${active ? "font-bold text-(--p)" : "text-(--tm)"}`}
            >
              {done && <LuCheck size={11} aria-hidden="true" />}
              {t(`stmt.period.${step}`)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function FinalizeModal({ month, period, isOpen, saving, onClose, onConfirm, unresolved, t, lang, n }) {
  const [reason, setReason] = useState("");
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      header={t("stmt.finalizeTitle", { month: formatMonth(month, lang) })}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" isFullWidth className="sm:!w-fit" onClick={onClose} isDisabled={saving}>
            {t("shell.cancel")}
          </Button>
          <Button
            isFullWidth
            className="sm:!w-fit"
            isLoading={saving}
            isDisabled={saving}
            leftIcon={<LuLock size={14} />}
            onClick={() => onConfirm(reason.trim(), period?.revision)}
          >
            {t("stmt.close.finalize")}
          </Button>
        </div>
      }
    >
      {unresolved?.length > 0 && (
        <div className="mb-3 rounded-xl border border-(--danger)/40 border-l-4 border-l-(--danger) bg-(--danger-bg) p-3">
          <p className="mb-2 flex items-center gap-1.5 text-sm font-bold text-(--danger)">
            <LuTriangleAlert size={14} aria-hidden="true" /> {t("stmt.unresolvedTitle")}
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {unresolved.map((row, index) => (
              <li
                key={`${row.userId}-${row.date}-${row.slot}-${index}`}
                className="rounded-full bg-(--bgs) px-2.5 py-1 text-xs font-semibold text-(--danger)"
              >
                {row.date} · {t(`meals.slot.${row.slot}`)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-sm leading-relaxed text-(--ts)">
        {t("stmt.finalizeBody", { month: formatMonth(month, lang), revision: n(period?.revision ?? 0) })}
      </p>
      <div className="mt-3">
        <Textarea
          label={t("exp.reasonOptional")}
          rows={2}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder={t("stmt.reasonPlaceholder")}
        />
      </div>
    </Modal>
  );
}

export default function ClosePanel({ groupId, initialPeriod, initialChecklist, initialMonth, onFinalized }) {
  const { showToast } = useToast();
  const t = useT();
  const { fmt, lang, n } = useMoney();
  const [month, setMonth] = useState(initialMonth || toMonthString(new Date()));
  const [period, setPeriod] = useState(initialPeriod);
  const [checklist, setChecklist] = useState(initialChecklist);
  const [preview, setPreview] = useState(null);
  const [unresolved, setUnresolved] = useState([]);
  const [finalizeOpen, setFinalizeOpen] = useState(false);
  const [busy, setBusy] = useState(null);

  const loadMonth = useCallback(
    async (nextMonth) => {
      setBusy("load");
      try {
        const [periodRes, checklistRes] = await Promise.all([
          periodsApi.get(groupId, nextMonth).catch(() => null),
          periodsApi.checklist(groupId, nextMonth).catch(() => null),
        ]);
        setPeriod(periodRes?.period || null);
        setChecklist(checklistRes);
        setPreview(null);
        setUnresolved([]);
      } catch (ex) {
        showToast({ status: "error", title: t("stmt.couldNotLoadPeriod"), description: ex?.message });
      } finally {
        setBusy(null);
      }
    },
    [groupId, showToast, t],
  );

  const changeMonth = (value) => {
    setMonth(value);
    loadMonth(value);
  };

  const runPreview = async () => {
    setBusy("preview");
    try {
      setPreview(await periodsApi.preview(groupId, month));
    } catch (ex) {
      showToast({ status: "error", title: t("stmt.previewFailed"), description: ex?.data?.msg || ex?.message });
    } finally {
      setBusy(null);
    }
  };

  const move = async (kind) => {
    setBusy(kind);
    try {
      const res =
        kind === "review"
          ? await periodsApi.beginReview(groupId, month)
          : await periodsApi.returnToOpen(groupId, month, "Returned to open for corrections");
      showToast({ status: "success", title: res?.msg || t("stmt.periodUpdated") });
      await loadMonth(month);
    } catch (ex) {
      showToast({ status: "error", title: t("stmt.stateChangeFailed"), description: ex?.data?.msg || ex?.message });
    } finally {
      setBusy(null);
    }
  };

  const finalize = async (reason, expectedRevision) => {
    setBusy("finalize");
    try {
      const res = await statementsApi.finalize(groupId, month, { reason: reason || undefined, expectedRevision });
      showToast({ status: "success", title: res?.msg || t("stmt.finalizedToast") });
      setFinalizeOpen(false);
      setPreview(null);
      await loadMonth(month);
      onFinalized?.(month, res?.statement, res?.waShares);
    } catch (ex) {
      if (ex?.status === 409) {
        showToast({ status: "warning", title: t("stmt.dataChanged"), description: t("stmt.close.retry") });
        await loadMonth(month);
      } else if (ex?.status === 422) {
        const list = ex?.data?.unresolved || [];
        setUnresolved(Array.isArray(list) ? list : []);
        setFinalizeOpen(true);
        showToast({ status: "error", title: t("stmt.unresolvedTitle") });
      } else {
        showToast({ status: "error", title: t("stmt.finalizeFailed"), description: ex?.data?.msg || ex?.message });
      }
    } finally {
      setBusy(null);
    }
  };

  const state = period?.state || "open";
  const checks = checklist?.checks || [];
  const failing = checks.filter((check) => !check.ok).length;

  return (
    <div className="min-w-0 space-y-3">
      {/* Month + state */}
      <section className="rounded-2xl border border-(--bd) bg-(--bgs) p-3.5">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" isRound ariaLabel={t("stmt.prev")} onClick={() => changeMonth(addMonths(month, -1))}>
            <LuChevronLeft size={17} />
          </Button>
          <div className="min-w-0 flex-1 text-center">
            <h2 className="truncate text-base font-extrabold text-(--tp)">{formatMonth(month, lang)}</h2>
            <p className="text-xs text-(--tm)">{t("overview.revision", { n: n(period?.revision ?? 0) })}</p>
          </div>
          <Button variant="ghost" size="sm" isRound ariaLabel={t("stmt.next")} onClick={() => changeMonth(addMonths(month, 1))}>
            <LuChevronRight size={17} />
          </Button>
        </div>
        <div className="mt-3">
          <StateTrack state={state} t={t} />
        </div>
        <div className="mt-3">
          <Input size="md" type="month" aria-label={t("stmt.month")} value={month} onChange={(event) => changeMonth(event.target.value)} />
        </div>
        {state === "finalized" && (
          <p className="mt-3 rounded-xl bg-(--info-bg) px-3 py-2 text-xs leading-relaxed text-(--info)">
            {t("stmt.close.correctionNote")}
          </p>
        )}
      </section>

      {/* Checklist */}
      {checks.length > 0 && (
        <section className="rounded-2xl border border-(--bd) bg-(--bgs) p-3.5">
          <h3 className="mb-1 flex items-center justify-between gap-2 text-sm font-bold text-(--tp)">
            {t("stmt.close.checklist")}
            {failing > 0 && (
              <span className="text-xs font-semibold text-(--danger)">{n(failing)} ✕</span>
            )}
          </h3>
          <ul>
            {checks.map((check) => (
              <li key={check.name} className="flex min-h-10 items-center gap-2.5 border-t border-(--bd) py-1.5 first:border-t-0">
                {check.ok ? (
                  <LuCheck size={15} className="shrink-0 text-(--success)" aria-label="ok" />
                ) : (
                  <LuCircleAlert size={15} className="shrink-0 text-(--danger)" aria-label="problem" />
                )}
                <span className={`min-w-0 flex-1 truncate text-sm ${check.ok ? "text-(--ts)" : "font-semibold text-(--tp)"}`}>
                  {CHECK_KEYS[check.name] ? t(CHECK_KEYS[check.name]) : check.name}
                </span>
                {check.state && <span className="shrink-0 text-xs text-(--tm)">{check.state}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Actions: only what the current state allows */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Button variant="secondary" size="md" className="rounded-xl" leftIcon={<LuEye size={14} />} isLoading={busy === "preview"} isDisabled={Boolean(busy)} onClick={runPreview}>
          {t("stmt.close.preview")}
        </Button>
        {state === "open" && (
          <Button variant="outline" size="md" className="rounded-xl" isLoading={busy === "review"} isDisabled={Boolean(busy)} onClick={() => move("review")}>
            {t("stmt.close.beginReview")}
          </Button>
        )}
        {state === "review" && (
          <Button variant="outline" size="md" className="rounded-xl" leftIcon={<LuRotateCcw size={14} />} isLoading={busy === "open"} isDisabled={Boolean(busy)} onClick={() => move("open")}>
            {t("stmt.close.returnOpen")}
          </Button>
        )}
        {state !== "finalized" && (
          <Button
            size="md"
            className="rounded-xl"
            leftIcon={<LuLock size={14} />}
            isDisabled={Boolean(busy)}
            onClick={() => {
              setUnresolved([]);
              setFinalizeOpen(true);
            }}
          >
            {t("stmt.close.finalize")}
          </Button>
        )}
      </div>

      {preview && (
        <section className="rounded-2xl border border-(--bd) border-l-4 border-l-(--warning) bg-(--bgs) px-3.5 py-2">
          <h3 className="flex items-center gap-1.5 py-1.5 text-sm font-bold text-(--tp)">
            <LuTriangleAlert size={14} className="text-(--warning)" aria-hidden="true" /> {t("stmt.draftPreview")}
          </h3>
          <LedgerRow label={t("stmt.colMeals")} value={n(preview.totalMeals ?? 0)} />
          <LedgerRow label={t("exp.total")} value={fmt(preview.totalExpenses || 0)} />
          <LedgerRow label={t("members.title")} value={n(preview.items?.length ?? 0)} />
          <LedgerRow label={t("stmt.mealRate")} value={preview.mealRate != null ? fmt(preview.mealRate) : "—"} emphasis />
        </section>
      )}

      <FinalizeModal
        month={month}
        period={period}
        isOpen={finalizeOpen}
        saving={busy === "finalize"}
        unresolved={unresolved}
        onClose={() => setFinalizeOpen(false)}
        onConfirm={finalize}
        t={t}
        lang={lang}
        n={n}
      />
    </div>
  );
}