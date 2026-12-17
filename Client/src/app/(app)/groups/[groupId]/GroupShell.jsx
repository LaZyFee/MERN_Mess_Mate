"use client";

/**
 * Layer 3 — CSR shell for group routes.
 *
 * Same behaviour as before: GroupContext, role resolution from membership
 * intervals, route prefetch, store sync.
 *
 * Navigation lives in the app sidebar (AppChrome → GroupNav, fed by
 * ./groupNav.js): this shell only renders one calm header row — home ·
 * name + role · members/invite — above the page content.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LuUsers, LuUserPlus, LuHouse } from "react-icons/lu";
import { useGroupStore } from "@/lib/store/groupStore";
import { useAuthStore, useUser } from "@/lib/store/authStore";
import { groupsApi } from "@/lib/api/groups";
import { useToast } from "@/components/shared/ToastProvider";
import { useLang } from "@/lib/i18n/LangProvider";

export const GroupContext = createContext(null);
export const useGroup = () => useContext(GroupContext);

const ROLE_TONE = {
  owner: "bg-(--p) text-(--bgs)",
  manager: "bg-(--pale) text-(--p)",
  treasurer: "bg-(--pale) text-(--p)",
  auditor: "bg-(--bgm) text-(--ts)",
  member: "bg-(--bgm) text-(--tm)",
};

const MANAGE_ROLES = ["owner", "manager"];

export default function GroupShell({ initialGroup, initialMemberships = [], groupId, children }) {
  const { t } = useLang();
  const { showToast } = useToast();
  const router = useRouter();
  const setGroup = useGroupStore((s) => s.setGroup);
  const user = useAuthStore((s) => s.user);
  const hydratedUser = useUser();

  const [group, setGroupLocal] = useState(initialGroup);
  const [memberships, setMemberships] = useState(initialMemberships || []);

  useEffect(() => setGroupLocal(initialGroup), [initialGroup]);
  useEffect(() => setMemberships(initialMemberships || []), [initialMemberships]);

  const myMembership = useMemo(() => {
    const myId = user?._id || hydratedUser?._id;
    if (!myId) return null;
    return (
      (memberships || []).find((m) => {
        const memberUserId = m.userId?._id || m.userId;
        return memberUserId && String(memberUserId) === String(myId) && !m.leftAt;
      }) || null
    );
  }, [memberships, user, hydratedUser]);

  const resolvedRole = useMemo(() => {
    if (myMembership?.role) return myMembership.role;
    if (group?.myRole) return group.myRole;
    const myId = user?._id || hydratedUser?._id;
    if (group?.admin && myId && String(group.admin?._id || group.admin) === String(myId)) return "owner";
    const legacy = (group?.members || []).find((m) => myId && String(m.user?._id || m.user) === String(myId));
    return legacy?.role || null;
  }, [myMembership, group, user, hydratedUser]);

  const canManage = MANAGE_ROLES.includes(resolvedRole);

  const reload = useCallback(async () => {
    try {
      const [groupRes, membershipsRes] = await Promise.all([
        groupsApi.getGroup(groupId),
        groupsApi.getMemberships(groupId).catch(() => null),
      ]);
      const nextGroup = groupRes?.group || groupRes;
      if (nextGroup) setGroupLocal(nextGroup);
      const list = membershipsRes?.memberships || membershipsRes;
      if (Array.isArray(list)) setMemberships(list);
    } catch {
      /* SSR already validated access — a failed refresh is not fatal */
    }
  }, [groupId]);

  useEffect(() => {
    if (group) {
      setGroup({ ...group, groupId: groupId || group._id, myMembership, myRole: resolvedRole || null });
    }
  }, [group, myMembership, resolvedRole, setGroup, groupId]);

  const base = `/groups/${groupId}`;

  // Only the two links the shell itself renders are warmed up. Prefetching every
  // group tab here fired one full server render per tab on each mount (the tabs
  // fetch on the server), so navigation was competing with a burst of prefetches
  // and felt slower, not faster.
  useEffect(() => {
    if (!base) return undefined;
    const id = window.setTimeout(() => {
      ["", "/members"].forEach((path) => router.prefetch(base + path));
    }, 200);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);

  const prefetch = (href) => {
    router.prefetch(href);
  };

  const memberCount = useMemo(() => {
    const active = (memberships || []).filter((m) => !m.leftAt && !m.endDate);
    if (active.length) return active.length;
    return (
      (group?.memberships || []).filter((m) => !m.endDate && !m.leftAt).length || (group?.members || []).length
    );
  }, [memberships, group]);

  const copyGroupId = async () => {
    try {
      await navigator.clipboard?.writeText(groupId);
      showToast({ status: "success", title: t("grp.copiedId") });
    } catch {
      showToast({ status: "error", title: t("shell.error") });
    }
  };

  return (
    <GroupContext.Provider value={{ group, groupId, memberships, reload, canManage, myRole: resolvedRole }}>
      <div className="min-w-0">
        <header className="sticky top-14 z-30 -mx-3 -mt-4 mb-4 border-b border-(--bd) bg-(--bgs)/95 px-3 backdrop-blur-xl sm:-mx-5 sm:px-5 lg:static lg:m-0 lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
          <div className="flex min-w-0 items-center gap-3 pt-2.5 lg:pt-0">
            <Link
              href="/dashboard"
              aria-label={t("shell.backHome")}
              className="grid size-10 shrink-0 place-items-center rounded-xl border border-(--bd) text-(--ts) no-underline transition-colors hover:border-(--p)/40 hover:text-(--p) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--p)/50"
            >
              <LuHouse size={17} />
            </Link>

            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <h1 className="truncate text-base font-extrabold tracking-tight text-(--tp) sm:text-lg">
                  {group?.name || t("shell.groups")}
                </h1>
                {resolvedRole && (
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${ROLE_TONE[resolvedRole] || ROLE_TONE.member}`}
                  >
                    {t(`grp.role.${resolvedRole}`)}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={copyGroupId}
                title={t("grp.copyId")}
                className="block max-w-full truncate pb-2.5 text-left text-xs text-(--tm) hover:text-(--p) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--p)/40 lg:pb-0"
              >
                {t(memberCount === 1 ? "grp.members.singular" : "grp.members.plural", { count: memberCount })}
                <span className="mx-1.5 opacity-40" aria-hidden="true">
                  /
                </span>
                <span className="font-mono text-[11px]">{String(groupId).slice(-6)}</span>
              </button>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {canManage && (
                <Link
                  href={`${base}/members?invite=1`}
                  onMouseEnter={() => prefetch(`${base}/members`)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-(--p) px-3 text-xs font-bold text-(--bgs) no-underline transition-colors hover:bg-(--p3) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--p)/50"
                >
                  <LuUserPlus size={14} />
                  <span className="hidden sm:inline">{t("shell.invite")}</span>
                </Link>
              )}
              <Link
                href={`${base}/members`}
                onMouseEnter={() => prefetch(`${base}/members`)}
                aria-label={t("members.title")}
                className="grid size-10 place-items-center rounded-xl border border-(--bd) text-(--ts) no-underline transition-colors hover:border-(--p)/40 hover:text-(--p) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--p)/50"
              >
                <LuUsers size={17} />
              </Link>
            </div>
          </div>
        </header>

        <div className="min-w-0 pb-[calc(16px+env(safe-area-inset-bottom))] sm:pb-8">
          <div key={groupId} className="page-enter min-w-0 mt-8 lg:mt-6">
            {children}
          </div>
        </div>
      </div>
    </GroupContext.Provider>
  );
}
