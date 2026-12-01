"use client";

/**
 * Group activity feed — audit events with an action-family pill filter and
 * cursor load-more. Owner / manager / treasurer / auditor only.
 *
 * Mobile-first: a segmented action-family filter row above a tone-coded
 * timeline. The audit-log 404 degrades to an empty state — sibling panels such
 * as budgets / reconciliation may 404 on their own server routes, which is
 * outside this component's scope. No native form fields are used here, so the
 * React "value without onChange" warning cannot originate from this feed.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { LuHistory, LuRefreshCw, LuShieldAlert, LuCircleDot } from "react-icons/lu";
import Button from "@/components/shared/Button";
import Skeleton from "@/components/shared/Skeleton";
import { useToast } from "@/components/shared/ToastProvider";
import { auditApi } from "@/lib/api/groups";
import { useT } from "@/lib/i18n/LangProvider";
import { EmptyState, SectionCard, SegmentedControl } from "../GroupUI";
import { useGroup } from "../GroupShell";

const VIEWER_ROLES = ["owner", "manager", "treasurer", "auditor"];

const ACTION_FAMILY_KEYS = [
  { value: "", key: "members.allActions" },
  { value: "expense", key: "members.families.expense" },
  { value: "statement", key: "members.families.statement" },
  { value: "money", key: "members.families.money" },
  { value: "reconciliation", key: "members.families.reconciliation" },
  { value: "membership", key: "members.families.membership" },
  { value: "budget", key: "members.families.budget" },
  { value: "group", key: "members.families.group" },
];

const TONE = {
  danger: { rail: "bg-(--danger)", chip: "bg-(--danger-bg) text-(--danger)" },
  success: { rail: "bg-(--success)", chip: "bg-(--success-bg) text-(--success)" },
  warning: { rail: "bg-(--warning)", chip: "bg-(--warning-bg) text-(--warning)" },
  default: { rail: "bg-(--bd3)", chip: "bg-(--bgm) text-(--ts)" },
};

function actionTone(action = "") {
  if (/(reject|reverse|delete|remove|suspend|archive|reversed)/.test(action)) return "danger";
  if (/(approve|finalize|confirm|resolve|created|upserted)/.test(action)) return "success";
  if (/(reminder|submitted|correct)/.test(action)) return "warning";
  return "default";
}

function relativeTime(dateStr) {
  if (!dateStr) return "";
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

export default function ActivityClient({ initialEvents = [], initialAction = "" }) {
  const t = useT();
  const { groupId, myRole } = useGroup();
  const { showToast } = useToast();
  const [events, setEvents] = useState(initialEvents);
  const [action, setAction] = useState(initialAction);
  const [loading, setLoading] = useState(false);
  const [moreCursor, setMoreCursor] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const canView = VIEWER_ROLES.includes(myRole);

  const familyOptions = useMemo(
    () => ACTION_FAMILY_KEYS.map(({ value, key }) => ({ value, label: t(key) })),
    [t],
  );

  const load = useCallback(
    async (nextAction = action) => {
      if (!canView) return;
      setLoading(true);
      try {
        const data = await auditApi.groupLog(groupId, { action: nextAction });
        setEvents(data?.events || []);
        setMoreCursor(data?.nextCursor || null);
      } catch (ex) {
        // 404 = the audit-log route isn't mounted for this group yet: render an
        // empty feed instead of a noisy error toast. The budgets / reconciliation
        // 404s seen around the group belong to sibling panels' server routes and
        // cannot be fixed from this client component.
        if (ex?.status === 404) {
          setEvents([]);
          setMoreCursor(null);
        } else {
          showToast({ status: "error", title: t("members.couldNotLoad"), description: ex?.data?.msg || ex?.message });
        }
      } finally {
        setLoading(false);
      }
    },
    [groupId, action, canView, showToast, t],
  );

  useEffect(() => {
    if (canView && !initialEvents.length) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadMore = async () => {
    if (!moreCursor) return;
    setLoadingMore(true);
    try {
      const data = await auditApi.groupLog(groupId, { action, cursor: moreCursor });
      const next = data?.events || [];
      setEvents((current) => {
        const seen = new Set(current.map((e) => e._id));
        return [...current, ...next.filter((e) => !seen.has(e._id))];
      });
      setMoreCursor(data?.nextCursor || null);
    } catch (ex) {
      if (ex?.status !== 404) {
        showToast({ status: "error", title: t("shell.error"), description: ex?.data?.msg || ex?.message });
      }
    } finally {
      setLoadingMore(false);
    }
  };

  const changeFilter = (value) => {
    setAction(value);
    load(value);
  };

  if (!canView) {
    return (
      <SectionCard icon={LuShieldAlert} tone="warning" title={t("members.recentActivity")}>
        <p className="text-sm leading-relaxed text-(--tm)">{t("more.settingsRestricted")}</p>
      </SectionCard>
    );
  }

  return (
    <SectionCard
      icon={LuHistory}
      title={t("members.recentActivity")}
      subtitle={String(events.length)}
      actions={
        <Button size="sm" variant="outline" isRound ariaLabel={t("shell.refresh")} isLoading={loading} onClick={() => load()} rightIcon={<LuRefreshCw size={15} />}
        >
          Refresh
        </Button>
      }
    >
      <div className="mt-3">
        <SegmentedControl
          ariaLabel={t("members.actionFamily")}
          options={familyOptions}
          value={action}
          onChange={changeFilter}
        />
      </div>

      <div className="mt-3 space-y-1.5">
        {loading && events.length === 0 ? (
          <div className="space-y-1.5">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} variant="rect" height={72} className="rounded-xl" />
            ))}
          </div>
        ) : events.length === 0 ? (
          <EmptyState
            icon={LuHistory}
            title={t("members.noActivity")}
            action={
              <Button size="sm" variant="outline" onClick={() => load()}>
                {t("shell.refresh")}
              </Button>
            }
          />
        ) : (
          events.map((event) => {
            const tone = TONE[actionTone(event.action)];
            return (
              <div key={event._id} className="relative overflow-hidden rounded-xl border border-(--bd) bg-(--bgs) p-3">
                <span aria-hidden="true" className={`absolute inset-0 left-0 w-1 ${tone.rail}`} />
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold font-mono ${tone.chip}`}>
                      {event.action}
                    </span>
                    {event.actorName && (
                      <span className="text-[10px] leading-none text-(--tl)">by {event.actorName}</span>
                    )}
                  </div>
                  <span className="shrink-0 text-[10px] tabular-nums text-(--tm)">
                    {relativeTime(event.createdAt)}
                  </span>
                </div>
                {event.targetType && (
                  <p className="mt-1.5 flex items-center gap-1.5 truncate text-[11px] leading-none text-(--tm)">
                    <LuCircleDot size={8} className="shrink-0 opacity-60" />
                    <span className="font-medium text-(--ts)">{event.targetType}</span>
                    {event.reason ? <span className="opacity-70">· {event.reason}</span> : null}
                  </p>
                )}
              </div>
            );
          })
        )}
        {moreCursor && (
          <Button
            variant="outline"
            size="md"
            isFullWidth
            className="rounded-xl mt-2"
            isLoading={loadingMore}
            isDisabled={loadingMore}
            onClick={loadMore}
          >
            {t("shell.loadMore")}
          </Button>
        )}
      </div>
    </SectionCard>
  );
}
