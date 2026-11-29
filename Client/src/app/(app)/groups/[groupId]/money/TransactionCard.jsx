"use client";

/**
 * One ledger transaction, shown as a ledger entry:
 *   kind + parties on the left, signed amount on the right,
 *   method / reference / evidence beneath, treasurer actions at the foot.
 * Inflows get a green rail; everything else stays neutral.
 */
import { useState } from "react";
import {
  LuArrowDownLeft,
  LuArrowLeftRight,
  LuArrowUpRight,
  LuBanknote,
  LuCheck,
  LuExternalLink,
  LuHandCoins,
  LuPercent,
  LuRotateCcw,
  LuStore,
  LuX,
} from "react-icons/lu";
import Button from "@/components/shared/Button";
import Modal from "@/components/modals/Modal";
import Textarea from "@/components/shared/Textarea";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { useToast } from "@/components/shared/ToastProvider";
import { moneyApi } from "@/lib/api/money";
import { formatDay } from "@/lib/utils/format";
import { useT } from "@/lib/i18n/LangProvider";
import { useMoney } from "@/lib/hooks/useMoney";

const KIND_ICONS = {
  contribution: LuArrowDownLeft,
  payout: LuArrowUpRight,
  supplier_payment: LuStore,
  member_settlement: LuHandCoins,
  transfer: LuArrowLeftRight,
  fee: LuPercent,
};

const INFLOW = new Set(["contribution"]);

const RULES = {
  confirm: { titleKey: "money.confirmTitle", verbKey: "money.confirmVerb", reason: false, danger: false },
  reject: { titleKey: "money.rejectTitle", verbKey: "money.rejectVerb", reason: true, danger: true },
  reverse: { titleKey: "money.reverseTitle", verbKey: "money.reverseVerb", reason: true, danger: true },
};

const memberLabel = (member, fallback) => (member ? member.displayName || member.username || fallback : null);

function ReasonModal({ action, saving, onClose, onConfirm }) {
  const t = useT();
  const [reason, setReason] = useState("");
  const rule = RULES[action];
  if (!rule) return null;
  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      header={t(rule.titleKey)}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" isFullWidth className="sm:!w-fit" onClick={onClose} isDisabled={saving}>
            {t("shell.cancel")}
          </Button>
          <Button
            variant={rule.danger ? "danger" : "primary"}
            isFullWidth
            className="sm:!w-fit"
            isLoading={saving}
            isDisabled={saving || (rule.reason && !reason.trim())}
            onClick={() => onConfirm(reason.trim())}
          >
            {t(rule.verbKey)}
          </Button>
        </div>
      }
    >
      <p className="text-sm leading-relaxed text-(--tm)">
        {action === "confirm" ? t("money.confirmBody") : t("money.dangerBody")}
      </p>
      <div className="mt-4">
        <Textarea
          label={rule.reason ? t("exp.reasonRequired") : t("exp.reasonOptional")}
          rows={3}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </div>
    </Modal>
  );
}

export default function TransactionCard({ groupId, tx, canTreasurer, onChanged }) {
  const t = useT();
  const { fmt, lang } = useMoney();
  const { showToast } = useToast();
  const [action, setAction] = useState(null);
  const [busy, setBusy] = useState(false);

  const Icon = KIND_ICONS[tx.kind] || LuArrowLeftRight;
  const from = memberLabel(tx.fromMember, t("money.member"));
  const to = memberLabel(tx.toMember, t("money.member"));
  const inflow = INFLOW.has(tx.kind);

  const run = async (fn) => {
    setBusy(true);
    try {
      const res = await fn();
      showToast({ status: "success", title: res?.msg || t("money.done") });
      setAction(null);
      onChanged?.();
    } catch (ex) {
      showToast({ status: "error", title: t("money.actionFailed"), description: ex?.data?.msg || ex?.message });
    } finally {
      setBusy(false);
    }
  };

  const confirmAction = (reason) => {
    if (action === "confirm") return run(() => moneyApi.confirm(groupId, tx._id));
    if (action === "reject") return run(() => moneyApi.reject(groupId, tx._id, reason));
    return run(() => moneyApi.reverse(groupId, tx._id, reason));
  };

  const parties = [from, to || tx.supplierName].filter(Boolean).join(" → ");

  return (
    <article
      className={`min-w-0 overflow-hidden rounded-2xl border border-(--bd) border-l-4 bg-(--bgs) ${inflow ? "border-l-(--success)" : "border-l-(--bd3)"
        }`}
    >
      <div className="flex min-w-0 items-start gap-3 px-3.5 py-3">
        <Icon size={18} className={`mt-0.5 shrink-0 ${inflow ? "text-(--success)" : "text-(--ts)"}`} aria-hidden="true" />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-bold text-(--tp)">{t(`money.kind.${tx.kind}`)}</p>
            <StatusBadge type="money" status={tx.status} />
          </div>
          {(parties || tx.paidAt) && (
            <p className="mt-0.5 truncate text-xs text-(--tm)">
              {parties}
              {parties && tx.paidAt ? " · " : ""}
              {tx.paidAt ? formatDay(String(tx.paidAt).slice(0, 10), lang) : ""}
            </p>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-(--tm)">
            <span className="inline-flex items-center gap-1">
              <LuBanknote size={12} aria-hidden="true" /> {t(`money.method.${tx.method}`)}
            </span>
            {tx.reference && <span className="max-w-[12rem] truncate font-mono">#{tx.reference}</span>}
            {tx.evidenceUrl && (
              <a
                href={tx.evidenceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-6 items-center gap-1 font-semibold text-(--p) no-underline hover:underline"
              >
                {t("money.evidence")} <LuExternalLink size={11} aria-hidden="true" />
              </a>
            )}
          </div>
        </div>

        <p
          className={`shrink-0 text-right text-base font-extrabold tabular-nums ${inflow ? "text-(--success)" : "text-(--tp)"
            }`}
        >
          {inflow ? "+" : ""}
          {fmt(tx.amount)}
        </p>
      </div>

      {canTreasurer && ["submitted", "confirmed"].includes(tx.status) && (
        <div className="grid grid-cols-2 gap-2 border-t border-(--bd) bg-(--bgl)/30 px-3.5 py-2.5">
          {tx.status === "submitted" ? (
            <>
              <Button size="sm" className="rounded-xl" leftIcon={<LuCheck size={13} />} isDisabled={busy} onClick={() => setAction("confirm")}>
                {t("money.confirmVerb")}
              </Button>
              <Button size="sm" className="rounded-xl" variant="danger" leftIcon={<LuX size={13} />} isDisabled={busy} onClick={() => setAction("reject")}>
                {t("money.rejectVerb")}
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              className="col-span-2 rounded-xl"
              variant="outline"
              leftIcon={<LuRotateCcw size={13} />}
              isDisabled={busy}
              onClick={() => setAction("reverse")}
            >
              {t("money.reverseVerb")}
            </Button>
          )}
        </div>
      )}

      {action && <ReasonModal action={action} saving={busy} onClose={() => setAction(null)} onConfirm={confirmAction} />}
    </article>
  );
}