"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  LuBookOpen,
  LuHouse,
  LuLifeBuoy,
  LuBell,
  LuUtensils,
  LuUser,
  LuMenu,
  LuLayoutDashboard,
  LuUsers,
  LuSettings,
} from "react-icons/lu";
import InboxBell from "@/components/inbox/InboxBell";
import LanguageToggle from "@/components/shared/LanguageToggle";
import ThemeToggle from "@/components/shared/ThemeToggle";
import AccountMenu from "@/components/shared/AccountMenu";
import { useT } from "@/lib/i18n/LangProvider";
import { useGroupStore } from "@/lib/store/groupStore";
import { activeGroupTab, groupIdFromPath, PRIMARY_TABS, SECONDARY_TABS, UTILITY_TABS } from "./groupNav";

const SIDEBAR_NAV = [
  { key: "home", href: "/dashboard", icon: LuLayoutDashboard, labelKey: "shell.home" },
  { key: "inbox", href: "/inbox", icon: LuBell, labelKey: "shell.inbox" },
  { key: "profile", href: "/profile", icon: LuUser, labelKey: "shell.profile" },
  { key: "support", href: "/support", icon: LuLifeBuoy, labelKey: "shell.support" },
  { key: "guide", href: "/guide", icon: LuBookOpen, labelKey: "shell.guide" },
];

const MOBILE_NAV = [
  { key: "home", href: "/dashboard", icon: LuHouse },
  { key: "inbox", href: "/inbox", icon: LuBell },
  { key: "profile", href: "/profile", icon: LuUser },
  { key: "support", href: "/support", icon: LuLifeBuoy },
  { key: "guide", href: "/guide", icon: LuBookOpen },
];

function isActive(pathname, key) {
  if (key === "home") return pathname === "/" || pathname === "/dashboard";
  if (key === "groups") return pathname.startsWith("/groups");
  if (key === "inbox") return pathname.startsWith("/inbox");
  if (key === "profile") return pathname === "/profile" || pathname.startsWith("/profile/");
  if (key === "support") return pathname.startsWith("/support");
  if (key === "guide") return pathname === "/guide";
  return false;
}

/** Group tabs: primary, the secondary pages, then the old header actions. */
const GROUP_NAV = [...PRIMARY_TABS, ...SECONDARY_TABS, ...UTILITY_TABS];

function groupTabLabel(t, { key, label }) {
  const translated = t(`group.tab.${key}`);
  return translated === `group.tab.${key}` ? label : translated;
}

/**
 * The group's pages, rendered inside the app sidebar.
 * The group name comes from the group layout (GroupShell syncs it to the store),
 * so it reads correctly on the desktop rail and the mobile drawer alike.
 */
function GroupNav({ t, pathname, onNavigate }) {
  const groupId = groupIdFromPath(pathname);
  const storeGroup = useGroupStore((s) => s.group);
  const storeGroupId = useGroupStore((s) => s.groupId);
  if (!groupId) return null;

  const base = `/groups/${groupId}`;
  const activeTab = activeGroupTab(pathname, groupId);
  const groupName = storeGroup && String(storeGroup._id) === String(storeGroupId || groupId) ? storeGroup.name : null;

  return (
    <div className="mt-4 border-t border-(--bd) pt-3">
      <p className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-(--tm)">{t("shell.groups")}</p>
      <p className="truncate px-3 pb-2 text-sm font-semibold text-(--tp)" title={groupName || undefined}>
        {groupName || t("shell.group")}
      </p>
      <div className="space-y-0.5">
        {GROUP_NAV.map((tab) => {
          const { key, path, icon: Icon } = tab;
          const active = activeTab === key;
          return (
            <Link
              key={key}
              href={base + path}
              aria-current={active ? "page" : undefined}
              onClick={onNavigate}
              className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium no-underline transition-colors ${
                active ? "bg-(--pale) text-(--p)" : "text-(--ts) hover:bg-(--bgm) hover:text-(--p)"
              }`}
            >
              <Icon size={18} strokeWidth={active ? 2.3 : 1.8} />
              <span>{groupTabLabel(t, tab)}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export default function AppChrome({ children }) {
  const t = useT();
  const pathname = usePathname() || "/";
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const sidebarId = "app-sidebar";

  return (
    <div className="min-h-[100dvh] bg-(--bg) relative">
      {/* Header — always visible */}
      <header className="sticky top-0 z-40 border-b border-(--bd) bg-(--bgs)/95 backdrop-blur-xl">
        <div className="mx-auto flex min-h-14 max-w-7xl items-center justify-between gap-3 px-3 sm:px-5 lg:px-8">
          {/* Logo */}
          <Link
            href="/dashboard"
            className="inline-flex min-h-11 shrink-0 items-center gap-2 text-sm font-extrabold tracking-tight text-(--tp) no-underline"
          >
            <span className="grid size-8 place-items-center rounded-xl bg-(--p) text-(--bgs)">
              <LuUtensils size={16} />
            </span>
            <span className="hidden md:inline">MealMate</span>
          </Link>

          {/* Mobile sidebar toggle */}
          <button
            type="button"
            className="inline-flex size-11 items-center justify-center rounded-full bg-(--pale) text-(--p) transition-colors hover:bg-(--bgm) lg:hidden"
            aria-label={mobileSidebarOpen ? t("shell.closeMenu") : t("shell.openMenu")}
            aria-expanded={mobileSidebarOpen}
            aria-controls={sidebarId}
            onClick={() => setMobileSidebarOpen((v) => !v)}
          >
            <LuMenu size={20} />
          </button>

          <div className="flex shrink-0 items-center gap-2">
            <InboxBell />
            <ThemeToggle />
            <LanguageToggle className="min-h-11" />
            <AccountMenu />
          </div>
        </div>
      </header>

      {/* Below-header layout: sidebar + main */}
      <div className="flex">
        {/* Sidebar — desktop only (lg+) */}
        <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-(--bd) bg-(--bgs)/95 backdrop-blur-xl">
          {/* Group tabs live in this rail now, so the only offset to clear is the
              3.5rem app header. */}
          <div className="sticky top-14 flex max-h-[calc(100dvh-3.5rem)] flex-col">
            <nav aria-label={t("shell.primaryNav")} className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {SIDEBAR_NAV.map(({ key, href, icon: Icon, labelKey }) => {
                const active = isActive(pathname, key);
                return (
                  <Link
                    key={key}
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium no-underline transition-colors ${active
                        ? "bg-(--pale) text-(--p)"
                        : "text-(--ts) hover:bg-(--bgm) hover:text-(--p)"
                      }`}
                  >
                    <Icon size={18} />
                    <span>{labelKey ? t(labelKey) : t(`shell.${key}`)}</span>
                  </Link>
                );
              })}
              <GroupNav t={t} pathname={pathname} />
            </nav>
            <div className="p-3 border-t border-(--bd)">
              <Link
                href="/support"
                className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-(--ts) no-underline hover:bg-(--bgm) hover:text-(--p) transition-colors"
              >
                <LuLifeBuoy size={18} /> {t("shell.support")}
              </Link>
            </div>
          </div>
        </aside>

        {/* Main content */}
        <main className="flex-1 min-w-0 px-3 pt-4 pb-24 sm:px-5 lg:px-8 lg:pb-8">
          {children}
        </main>
      </div>

      {/* Bottom nav — mobile only (hidden lg+) */}
      <nav
        aria-label={t("shell.primaryNav")}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-(--bd) bg-(--bgs)/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-20px_var(--tp)] backdrop-blur-xl lg:hidden"
      >
        <ul className="mx-auto flex max-w-md list-none items-stretch justify-around px-2">
          {MOBILE_NAV.map(({ key, href, icon: Icon }) => {
            const active = isActive(pathname, key);
            return (
              <li key={key} className="min-w-0 flex-1">
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-14 flex-col items-center justify-center gap-1 px-0.5 text-[10px] font-semibold no-underline transition-colors ${active ? "text-(--p)" : "text-(--tm)"
                    }`}
                  onClick={() => setMobileSidebarOpen(false)}
                >
                  <span
                    className={`grid size-8 place-items-center rounded-xl transition-colors ${active ? "bg-(--pale)" : ""
                      }`}
                  >
                    <Icon size={19} strokeWidth={active ? 2.4 : 1.8} />
                  </span>
                  <span className="max-w-full truncate">{t(`shell.${key}`)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Mobile sidebar drawer — overlay panel opened from the header hamburger */}
      {mobileSidebarOpen && (
        <>
          <div
            className="fixed inset-0 z-49 bg-(--tp)/40 backdrop-blur-sm lg:hidden"
            aria-hidden="true"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <aside
            id={sidebarId}
            className="fixed inset-y-0 left-0 z-50 w-[min(260px,85vw)] flex flex-col bg-(--bgs) border-r border-(--bd) shadow-xl lg:hidden transform transition-transform duration-300 ease-in-out -translate-x-full"
            style={{ transform: mobileSidebarOpen ? "translateX(0)" : "translateX(-100%)" }}
            aria-label={t("shell.primaryNav")}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-(--bd)">
              <h2 className="text-sm font-semibold text-(--tp)">{t("shell.menu")}</h2>
              <button
                type="button"
                className="size-9 rounded-full bg-(--bgm) text-(--tp) hover:bg-(--pale) transition-colors"
                aria-label={t("shell.closeMenu")}
                onClick={() => setMobileSidebarOpen(false)}
              >
                <span className="size-5">✕</span>
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {SIDEBAR_NAV.map(({ key, href, icon: Icon, labelKey }) => {
                const active = isActive(pathname, key);
                return (
                  <Link
                    key={key}
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium no-underline transition-colors ${active
                        ? "bg-(--pale) text-(--p)"
                        : "text-(--ts) hover:bg-(--bgm) hover:text-(--p)"
                      }`}
                    onClick={() => setMobileSidebarOpen(false)}
                  >
                    <Icon size={18} />
                    <span>{labelKey ? t(labelKey) : t(`shell.${key}`)}</span>
                  </Link>
                );
              })}
              <GroupNav t={t} pathname={pathname} onNavigate={() => setMobileSidebarOpen(false)} />
            </nav>
            <div className="p-3 border-t border-(--bd)">
              <Link
                href="/support"
                className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-(--ts) no-underline hover:bg-(--bgm) hover:text-(--p) transition-colors"
                onClick={() => setMobileSidebarOpen(false)}
              >
                <LuLifeBuoy size={18} /> {t("shell.support")}
              </Link>
            </div>
          </aside>
        </>
      )}
    </div>
  );
}