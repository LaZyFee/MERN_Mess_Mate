"use client";

/**
 * Layer 3 — CSR shell for group routes (redesigned).
 *
 * Same behaviour as before: GroupContext, role resolution from membership
 * intervals, route prefetch, pending state via useLinkStatus, store sync.
 *
 * Visual changes:
 *  - One calm header row: home · name + role · members/invite.
 *  - Tabs are a single underlined strip (active = underline + brand text),
 *    replacing the filled pills and the measured sliding glow. Fewer moving
 *    parts, easier to scan, and no measurement effects.
 *  - Secondary tabs collapse behind "More" on phones.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LuUsers,
  LuUserPlus,
  LuChevronDown,
  LuHouse,
  LuLayoutDashboard,
  LuUtensils,
  LuReceipt,
  LuBanknote,
  LuFileText,
  LuCalendarCheck,
  LuChartLine,
  LuHistory,
  LuMenu,
} from "react-icons/lu";
import { useGroupStore } from "@/lib/store/groupStore";
import { useAuthStore, useUser } from "@/lib/store/authStore";
import { groupsApi } from "@/lib/api/groups";
import { useToast } from "@/components/shared/ToastProvider";
import { useLang } from "@/lib/i18n/LangProvider";

export const GroupContext = createContext(null);
export const useGroup = () => useContext(GroupContext);

const PRIMARY_TABS = [
  { key: "overview", label: "Overview", path: "", icon: LuLayoutDashboard },
  { key: "meals", label: "Meals", path: "/meals", icon: LuUtensils },
  { key: "expenses", label: "Expenses", path: "/expenses", icon: LuReceipt },
  { key: "money", label: "Money", path: "/money", icon: LuBanknote },
  { key: "statements", label: "Statements", path: "/statements", icon: LuFileText },
];

const SECONDARY_TABS = [
  { key: "board", label: "Board", path: "/board", icon: LuCalendarCheck },
  { key: "charts", label: "Charts", path: "/charts", icon: LuChartLine },
  { key: "activity", label: "Activity", path: "/activity", icon: LuHistory },
  { key: "more", label: "More", path: "/more", icon: LuMenu },
];

const ROLE_TONE = {
  owner: "bg-(--p) text-(--bgs)",
  manager: "bg-(--pale) text-(--p)",
  treasurer: "bg-(--pale) text-(--p)",
  auditor: "bg-(--bgm) text-(--ts)",
  member: "bg-(--bgm) text-(--tm)",
};

const MANAGE_ROLES = ["owner", "manager"];

function tabLabel(t, key, fallback) {
  const translated = t(`group.tab.${key}`);
  return translated === `group.tab.${key}` ? fallback : translated;
}

/** useLinkStatus must live inside the <Link>, so the pending spinner is a child. */
function TabContent({ label }) {
  const { pending } = useLinkStatus();
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      {pending && (
        <span
          aria-hidden="true"
          className="size-3 shrink-0 animate-spin rounded-full border-[1.5px] border-current border-t-transparent opacity-70"
        />
      )}
      {label}
    </span>
  );
}

export default function GroupShell({ initialGroup, initialMemberships = [], groupId, children }) {
  const { t } = useLang();
  const { showToast } = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const setGroup = useGroupStore((s) => s.setGroup);
  const user = useAuthStore((s) => s.user);
  const hydratedUser = useUser();
  const stripRef = useRef(null);

  const [group, setGroupLocal] = useState(initialGroup);
  const [memberships, setMemberships] = useState(initialMemberships || []);
  const [navigating, setNavigating] = useState(false);
  const [showSecondary, setShowSecondary] = useState(false);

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
  const normalized = pathname?.replace(/\/$/, "") || "";

  const allTabs = useMemo(() => [...PRIMARY_TABS, ...SECONDARY_TABS], []);
  const activeTab =
    allTabs.find((tab) => {
      const full = base + tab.path;
      if (tab.path === "") return normalized === full || normalized.startsWith(`${full}/policy`);
      return normalized === full || normalized.startsWith(`${full}/`);
    })?.key || "overview";

  const isSecondaryActive = SECONDARY_TABS.some((tab) => tab.key === activeTab) || activeTab === "members";

  // Preload every tab once the shell is hydrated so a tap swaps content instantly.
  useEffect(() => {
    if (!base) return undefined;
    const id = window.setTimeout(() => {
      allTabs.forEach((tab) => {
        const href = base + tab.path;
        if (href !== normalized) router.prefetch(href);
      });
      router.prefetch(base);
    }, 150);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);

  useEffect(() => {
    setNavigating(false);
  }, [pathname]);

  const prefetch = (href) => {
    if (href !== normalized) router.prefetch(href);
  };

  // Keep the active tab in view on narrow screens without scrolling the page.
  useEffect(() => {
    const strip = stripRef.current;
    const node = strip?.querySelector('[data-active="true"]');
    if (!strip || !node) return;
    const target = node.offsetLeft - strip.clientWidth / 2 + node.clientWidth / 2;
    strip.scrollTo({ left: Math.max(0, target), behavior: "smooth" });
  }, [activeTab, showSecondary]);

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

  const renderTab = ({ key, label, path, icon: Icon }) => {
    const href = base + path;
    const isActive = activeTab === key;
    return (
      <Link
        key={key}
        href={href}
        data-active={isActive}
        aria-current={isActive ? "page" : undefined}
        onMouseEnter={() => prefetch(href)}
        onFocus={() => prefetch(href)}
        onNavigate={() => setNavigating(true)}
        scroll={false}
        className={`relative inline-flex min-h-11 shrink-0 items-center gap-1.5 border-b-2 px-3 text-[13px] font-semibold no-underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-(--p)/50 ${
          isActive
            ? "border-(--p) text-(--p)"
            : "border-transparent text-(--tm) hover:text-(--tp)"
        }`}
      >
        <Icon size={15} strokeWidth={isActive ? 2.3 : 1.8} className="shrink-0" aria-hidden="true" />
        <TabContent label={tabLabel(t, key, label)} />
      </Link>
    );
  };

  return (
    <GroupContext.Provider value={{ group, groupId, memberships, reload, canManage, myRole: resolvedRole }}>
      <div className="min-h-[100dvh] min-w-0 bg-(--bg) pb-4">
        <header className="sticky top-0 z-30 border-b border-(--bd) bg-(--bgs)/95 backdrop-blur-xl">
          <div className="mx-auto flex min-w-0 max-w-6xl items-center gap-3 px-3 pt-2.5 sm:px-5">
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
                className="block max-w-full truncate text-left text-xs text-(--tm) hover:text-(--p) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--p)/40"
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
                aria-current={activeTab === "members" ? "page" : undefined}
                className={`grid size-10 place-items-center rounded-xl border no-underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--p)/50 ${
                  activeTab === "members"
                    ? "border-(--p) bg-(--pale) text-(--p)"
                    : "border-(--bd) text-(--ts) hover:border-(--p)/40 hover:text-(--p)"
                }`}
              >
                <LuUsers size={17} />
              </Link>
            </div>
          </div>

          <nav aria-label={t("shell.primaryNav")} className="relative mt-1">
            <div className="mx-auto flex max-w-6xl items-stretch px-1 sm:px-4">
              <div
                ref={stripRef}
                className="flex flex-1 snap-x gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {PRIMARY_TABS.map(renderTab)}

                <button
                  type="button"
                  onClick={() => setShowSecondary((v) => !v)}
                  aria-expanded={showSecondary}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 border-b-2 px-3 text-[13px] font-semibold transition-colors lg:hidden ${
                    isSecondaryActive
                      ? "border-(--p) text-(--p)"
                      : "border-transparent text-(--tm) hover:text-(--tp)"
                  }`}
                >
                  <LuMenu size={15} aria-hidden="true" />
                  {t("shell.more")}
                  <LuChevronDown size={13} className={`transition-transform ${showSecondary ? "rotate-180" : ""}`} />
                </button>

                <span className="hidden items-stretch gap-0.5 lg:flex">{SECONDARY_TABS.map(renderTab)}</span>
              </div>
            </div>

            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-x-0 bottom-0 h-0.5 origin-left bg-(--p) transition-opacity ${
                navigating ? "route-progress opacity-100" : "opacity-0"
              }`}
            />
          </nav>

          {showSecondary && (
            <div className="border-t border-(--bd) bg-(--bgs) px-3 pb-2 lg:hidden">
              <div className="grid grid-cols-2 gap-1 pt-2">
                {SECONDARY_TABS.map(({ key, label, path, icon: Icon }) => (
                  <Link
                    key={key}
                    href={base + path}
                    onMouseEnter={() => prefetch(base + path)}
                    onNavigate={() => {
                      setShowSecondary(false);
                      setNavigating(true);
                    }}
                    className={`flex min-h-11 items-center gap-2 rounded-xl px-3 text-[13px] font-semibold no-underline transition-colors ${
                      activeTab === key ? "bg-(--pale) text-(--p)" : "text-(--ts) hover:bg-(--bgm)"
                    }`}
                  >
                    <Icon size={15} aria-hidden="true" />
                    <TabContent label={tabLabel(t, key, label)} />
                  </Link>
                ))}
              </div>
            </div>
          )}
        </header>

        <div className="mx-auto min-w-0 max-w-6xl px-3 pb-[calc(16px+env(safe-area-inset-bottom))] pt-4 sm:px-5 sm:pb-8 sm:pt-6">
          <div key={activeTab} className="page-enter min-w-0">
            {children}
          </div>
        </div>
      </div>
    </GroupContext.Provider>
  );
}