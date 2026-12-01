"use client";

/**
 * WappComposer — owner hand-off to WhatsApp.
 *
 * The owner (or let's be honest: the treasurer) sends bills from HIS OWN phone,
 * so nothing here talks to the Meta API. We only build the text:
 *   statement → per-member bill text (frozen snapshot, safe to send later)
 *   share card → the whole month as one message for the group chat
 * The text is editable, copied with one tap, or opened directly in WhatsApp
 * (`wa.me/<number>?text=…`) where it lands pre-filled in the chat input —
 * the owner only presses send.
 *
 * Theme: light/dark via CSS variables only. Mobile-first: list → editor sheet.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  LuChevronDown, LuCopy, LuDownload, LuMessageCircle, LuPencilLine, LuSend, LuX,
} from "react-icons/lu";
import Button from "@/components/shared/Button";
import Input from "@/components/shared/Input";
import Textarea from "@/components/shared/Textarea";
import Select from "@/components/shared/Select";
import Modal from "@/components/modals/Modal";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { useToast } from "@/components/shared/ToastProvider";
import { notificationsApi } from "@/lib/api/notifications";
import { buildStatementWaText, waLink, waMonthName, waTaka, copyText } from "@/lib/utils/waMessage";
import { useT } from "@/lib/i18n/LangProvider";
import { SectionCard } from "../GroupUI";

const FILTERS = [
  { value: "", labelKey: "wapp.filterAll" },
  { value: "owes", labelKey: "wapp.filterOwes" },
  { value: "receives", labelKey: "wapp.filterReceives" },
  { value: "settled", labelKey: "wapp.filterSettled" },
];

/** Whole-month message for the group chat. */
function buildGroupShareText({ groupName, month, version, items = [] }) {
  const owes = items.filter((i) => i.status === "owes");
  const receives = items.filter((i) => i.status === "receives");
  const lines = [
    `📢 *${groupName}* — ${waMonthName(month)} month-end`,
    `Final statement v${version}`,
    "",
    `Members: ${items.length} · Owing: ${owes.length} · Receiving: ${receives.length}`,
    "",
    ...items.map((item) => {
      const closing = Number(item.closingCredit) || 0;
      const amount = closing < 0 ? `owes *${waTaka(-closing)}*` : closing > 0 ? `receives *${waTaka(closing)}*` : "settled ✅";
      return `• ${item.displayName} — ${amount}`;
    }),
    "",
    "Please settle your balance with the treasurer. — sent via MealMate",
  ];
  return lines.join("\n");
}

/** Pick the first member with an owed balance and a saved number — the one
 *  the owner most likely wants to message right after finalizing. */
function seedEditor(members, statement, groupName, t) {
  if (!members?.length || !statement) return null;
  const first = members.find((m) => m.status === "owes" && m.whatsapp)
    || members.find((m) => m.status === "owes")
    || members[0];
  return { ...first, key: first.membershipId, text: first.text };
}

export default function WappComposer({ groupId, statement, groupName, initialMembers, openSignal = 0 }) {
  const t = useT();
  const { showToast } = useToast();

  const [members, setMembers] = useState(initialMembers || []);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState(() => seedEditor(initialMembers, statement, groupName, t));
  const [busy, setBusy] = useState(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const seededOnMount = useRef(false);

  const statementId = statement?._id;

  // New finalize → adopt the rows the finalize response already handed us.
  useEffect(() => {
    if (!initialMembers?.length) return;
    setMembers(initialMembers);
    const seeded = seedEditor(initialMembers, statement, groupName, t);
    setEditing(seeded);
    if (seededOnMount.current) return;
    seededOnMount.current = true;
    // The whole point of the hand-off: straight into the first message.
    if (seeded) setEditorOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMembers, openSignal]);

  // Statements viewed later (not just finalized) are pulled on demand.
  useEffect(() => {
    if (!statementId || initialMembers?.length) return;
    let cancelled = false;
    setLoading(true);
    notificationsApi
      .shareTexts(groupId, statementId)
      .then((data) => { if (!cancelled) setMembers(data?.members || []); })
      .catch(() => { if (!cancelled) setMembers([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [groupId, statementId, initialMembers?.length]);

  const items = useMemo(() => statement?.items || [], [statement]);
  const visible = useMemo(
    () => (filter ? members.filter((m) => m.status === filter) : members),
    [members, filter],
  );
  const groupText = useMemo(
    () => buildGroupShareText({
      groupName: groupName || t("wapp.groupFallback"),
      month: statement?.month,
      version: statement?.version,
      items,
    }),
    [groupName, statement?.month, statement?.version, items, t],
  );

  if (!statement) return null;

  const openEditor = (member) => {
    const row = member || {
      key: "all",
      displayName: groupName || t("wapp.groupFallback"),
      whatsapp: "",
      text: groupText,
    };
    setEditing({ ...row, key: row.key || row.membershipId, text: row.text });
    setEditorOpen(true);
  };

  const closeEditor = () => setEditorOpen(false);

  const saveAndOpen = async (viaLink) => {
    if (!editing) return;
    const text = editing.text;
    // Read synchronously inside the click handler — popup blockers reject
    // window.open() after an await.
    const isGroupMessage = editing.key === "all";
    const link = !viaLink
      ? null
      : isGroupMessage
        // No recipient: WhatsApp's own chat picker, text pre-filled.
        ? `https://wa.me/?text=${encodeURIComponent(text)}`
        : editing.whatsapp
          ? waLink(editing.whatsapp, text)
          : null;
    setBusy("open");
    try {
      const ok = await copyText(text);
      if (ok) showToast({ status: "success", title: t("wapp.copied") });
      else showToast({ status: "warning", title: t("wapp.copyFailed") });
    } finally {
      setBusy(null);
    }
    if (link) {
      window.open(link, "_blank", "noopener,noreferrer");
    } else if (viaLink && !editing.whatsapp) {
      showToast({ status: "warning", title: t("wapp.noNumber"), description: t("wapp.noNumberBody") });
    }
  };

  const reset = () => {
    if (!editing) return;
    const text = editing.key === "all"
      ? groupText
      : buildStatementWaText({
        groupName: groupName || t("wapp.groupFallback"),
        month: statement.month,
        version: statement.version,
        item: items.find((i) => String(i.membershipId) === String(editing.membershipId)) || editing,
      });
    setEditing({ ...editing, text });
  };

  return (
    <>
      <SectionCard
        icon={LuMessageCircle}
        title={t("wapp.title")}
        subtitle={waMonthName(statement.month)}
        actions={
          <Button
            size="sm"
            variant="primary"
            className="rounded-full"
            leftIcon={<LuSend size={13} />}
            onClick={() => openEditor(null)}
          >
            {t("wapp.shareGroup")}
          </Button>
        }
        bodyClassName="space-y-2"
      >
        <p className="text-xs leading-relaxed text-(--tm)">{t("wapp.hint")}</p>

        <Select
          size="md"
          options={FILTERS.map((f) => ({ value: f.value, label: t(f.labelKey) }))}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />

        {loading ? (
          <p className="rounded-xl bg-(--bgm) px-3 py-6 text-center text-xs text-(--tm)">{t("shell.loading")}</p>
        ) : visible.length === 0 ? (
          <p className="rounded-xl bg-(--bgm) px-3 py-6 text-center text-xs text-(--tm)">{t("shell.noResults")}</p>
        ) : (
          visible.map((member) => (
            <div
              key={member.membershipId || member.key}
              className="flex items-center gap-2.5 rounded-2xl border border-(--bd) bg-(--bgs) p-2.5"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-bold text-(--tp)">{member.displayName}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-(--tm)">
                  <StatusBadge type="statement_item" status={member.status} size="xs" />
                  <span className="tabular-nums">{waTaka(member.amountPoisha)}</span>
                  <span>{member.whatsapp ? t("wapp.numberSaved") : t("wapp.noNumber")}</span>
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                isRound
                ariaLabel={t("wapp.open")}
                leftIcon={<LuPencilLine size={14} />}
                onClick={() => openEditor(member)}
              />
            </div>
          ))
        )}
      </SectionCard>

      <Modal
        isOpen={Boolean(editing) && editorOpen}
        onClose={closeEditor}
        size="2xl"
        header={editing ? `${t("wapp.editorTitle")} — ${editing.displayName}` : ""}
        footer={
          <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-end">
            <Button variant="danger" size="md" leftIcon={<LuX size={14} />} onClick={closeEditor}>
              {t("wapp.cancel")}
            </Button>
            <Button variant="outline" size="md" leftIcon={<LuDownload size={14} />} onClick={reset}>
              {t("wapp.resetText")}
            </Button>
            <Button variant="secondary" size="md" leftIcon={<LuCopy size={14} />} isLoading={busy === "open"} onClick={() => saveAndOpen(false)}>
              {t("wapp.copy")}
            </Button>
            <Button variant="primary" size="md" leftIcon={<LuSend size={14} />} onClick={() => saveAndOpen(true)}>
              {t("wapp.open")}
            </Button>
          </div>
        }
      >
        {editing && editorOpen && (
          <div className="space-y-3">
            {editing.key !== "all" && (
              <Input
                size="lg"
                type="tel"
                label={t("wapp.number")}
                value={editing.whatsapp || ""}
                placeholder="8801XXXXXXXXX"
                helperText={t("wapp.numberHelper")}
                onChange={(event) => setEditing({ ...editing, whatsapp: event.target.value.replace(/[^\d]/g, "") })}
              />
            )}
            <Textarea
              label={t("wapp.message")}
              rows={12}
              value={editing.text}
              onChange={(event) => setEditing({ ...editing, text: event.target.value })}
              helperText={t("wapp.markupHelper")}
            />
            <details className="rounded-xl border border-(--bd) bg-(--bgm) p-3">
              <summary className="flex cursor-pointer items-center gap-1 text-xs font-bold text-(--ts)">
                {t("wapp.preview")} <LuChevronDown size={13} />
              </summary>
              <pre className="mt-2 whitespace-pre-wrap break-words font-sans text-[12.5px] leading-relaxed text-(--ts)">
                {editing.text}
              </pre>
            </details>
            <p className="text-[11px] leading-relaxed text-(--tm)">{t("wapp.sendTip")}</p>
          </div>
        )}
      </Modal>
    </>
  );
}

export { buildGroupShareText };
