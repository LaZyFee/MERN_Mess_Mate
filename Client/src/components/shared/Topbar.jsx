"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import {
  LuMenu,
  LuX,
  LuUtensils,
  LuLogOut,
  LuUser,
  LuLayoutDashboard,
  LuUsers,
  LuBell,
  LuLifeBuoy,
  LuBookOpen,
} from "react-icons/lu";
import ThemeToggle from "./ThemeToggle";
import LanguageToggle from "./LanguageToggle";
import Avatar from "./Avatar";
import Button from "./Button";
import { useT } from "@/lib/i18n/LangProvider";
import { useUser, useAuthStore } from "@/lib/store/authStore";
import { setThemeCookie } from "@/lib/store/uiStore";
import { authApi } from "@/lib/api/auth";

const PUBLIC_NAV = [
  { key: "home", tkey: "shell.home", href: "/" },
  { key: "how-it-works", tkey: "landing.nav.howItWorks", href: "/#how-it-works" },
  { key: "features", tkey: "landing.nav.features", href: "/#features" },
  { key: "guide", tkey: "shell.guide", href: "/guide" },
];

const ACCOUNT_NAV = [
  { href: "/dashboard", key: "dashboard", icon: LuLayoutDashboard, label: "shell.dashboard" },
  { href: "/inbox", key: "inbox", icon: LuBell, label: "shell.inbox" },
  { href: "/profile", key: "profile", icon: LuUser, label: "shell.profile" },
  { href: "/profile/sessions", key: "sessions", icon: LuUsers, label: "shell.sessions" },
  { href: "/support", key: "support", icon: LuLifeBuoy, label: "shell.support" },
  { href: "/guide", key: "guide", icon: LuBookOpen, label: "shell.guide" },
];

export default function Topbar() {
  const t = useT();
  const pathname = usePathname();
  const router = useRouter();

  const headerRef = useRef(null);
  const menuButtonRef = useRef(null);
  const accountButtonRef = useRef(null);
  const accountMenuRef = useRef(null);

  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

  const hydratedUser = useUser();
  const [sessionUser, setSessionUser] = useState(null);
  const user = hydratedUser || sessionUser;
  const clearAuth = useAuthStore((s) => s.clear);

  const closeAll = useCallback(() => {
    setMobileOpen(false);
    setAccountOpen(false);
  }, []);

  /* ------------------------------ route change ------------------------------ */
  useEffect(() => {
    closeAll();
  }, [pathname, closeAll]);

  /* --------------------------- outside click / esc -------------------------- */
  useEffect(() => {
    if (!mobileOpen && !accountOpen) return;

    const onPointerDown = (event) => {
      const inHeader = headerRef.current?.contains(event.target);
      const inMenu = accountMenuRef.current?.contains(event.target);
      if (!inHeader && !inMenu) closeAll();
    };

    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      if (accountOpen) {
        setAccountOpen(false);
        accountButtonRef.current?.focus();
        return;
      }
      setMobileOpen(false);
      menuButtonRef.current?.focus();
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileOpen, accountOpen, closeAll]);

  /* ------------------- close mobile menu past lg breakpoint ------------------ */
  useEffect(() => {
    if (!mobileOpen) return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = (e) => e.matches && setMobileOpen(false);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [mobileOpen]);

  /* ------------------------- lock body scroll on mobile --------------------- */
  useEffect(() => {
    if (!mobileOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileOpen]);

  /* --------------------------------- logout -------------------------------- */
  const handleLogout = useCallback(async () => {
    closeAll();
    try {
      await authApi.logout();
    } catch {
      // ignore — clear local state regardless
    }
    clearAuth();
    setThemeCookie(document.documentElement.dataset.theme || "light");
    router.push("/");
  }, [clearAuth, router, closeAll]);

  /* -------------------- fallback profile fetch (no store) ------------------- */
  // Only ask once the store says nobody is hydrated. `hydrated` is false until
  // AuthHydrator finishes, so this probe does not race it on every fresh visit
  // (that race produced two identical /users/profile calls per page load).
  const authHydrated = useAuthStore((s) => s.hydrated);
  useEffect(() => {
    if (hydratedUser || authHydrated) return;
    if (pathname === "/login" || pathname === "/register") return;
    let active = true;
    authApi
      .getProfile({ silent: true })
      .then((profile) => {
        if (active && profile) setSessionUser(profile.user || profile);
      })
      .catch(() => {
        if (active) setSessionUser(null);
      });
    return () => {
      active = false;
    };
  }, [hydratedUser, authHydrated, pathname]);

  const navItems = user ? ACCOUNT_NAV : PUBLIC_NAV;

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 border-b border-(--bd) bg-(--bgs)/85 backdrop-blur-md supports-[backdrop-filter]:bg-(--bgs)/70"
    >
      <div className="mx-auto grid min-h-16 max-w-6xl grid-cols-[1fr_auto] items-center gap-2 px-4 sm:px-5 lg:grid-cols-[auto_1fr_auto] lg:px-6">
        {/* ------------------------------ logo ------------------------------ */}
        <Link
          href="/"
          onClick={closeAll}
          className="flex min-h-11 w-fit items-center gap-2 text-base font-extrabold tracking-tight text-(--tp) no-underline"
        >
          <span className="grid size-9 place-items-center rounded-2xl bg-(--p) text-(--bgs)">
            <LuUtensils size={16} />
          </span>
          <span className="hidden xs:inline sm:inline">MealMate</span>
        </Link>

        {/* --------------------------- desktop nav -------------------------- */}
        <nav
          aria-label="Primary"
          className="hidden justify-self-center items-center rounded-full border border-(--bd) bg-(--bg) p-1 lg:flex"
        >
          {navItems.map((item) => {
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className="inline-flex min-h-10 items-center gap-2 rounded-full px-3 text-sm font-medium text-(--ts) no-underline transition-colors hover:bg-(--bgm) hover:text-(--p) aria-[current=page]:bg-(--bgs) aria-[current=page]:text-(--p) aria-[current=page]:shadow-sm"
              >
                {item.icon ? <item.icon size={16} /> : null}
                {t(item.tkey || `shell.${item.key}`)}
              </Link>
            );
          })}
        </nav>

        {/* --------------------------- right cluster ------------------------ */}
        <div className="flex items-center justify-end gap-1.5">
          <div className="flex items-center gap-1 rounded-full border border-(--bd) bg-(--bg) p-1">
            <ThemeToggle />
            <LanguageToggle />
          </div>

          {/* Desktop account / auth */}
          <div className="ml-1 hidden items-center gap-1.5 lg:flex">
            {user ? (
              <div className="relative">
                <button
                  ref={accountButtonRef}
                  type="button"
                  onClick={() => setAccountOpen((d) => !d)}
                  aria-haspopup="menu"
                  aria-expanded={accountOpen}
                  aria-controls="account-menu"
                  className="inline-flex min-h-10 items-center gap-2 rounded-full border border-(--bd) bg-(--bg) py-1 pl-1 pr-3 text-sm font-semibold text-(--tp) transition-colors hover:bg-(--pale) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--p)/30"
                >
                  <Avatar
                    name={user.username || user.email}
                    src={user.profilePic}
                    size="xs"
                  />
                  <span className="max-w-[10rem] truncate">
                    {user.username || user.email}
                  </span>
                </button>

                {accountOpen && (
                  <div
                    id="account-menu"
                    ref={accountMenuRef}
                    role="menu"
                    className="absolute right-0 top-full mt-2 w-64 origin-top-right animate-in fade-in zoom-in-95 rounded-2xl border border-(--bd) bg-(--bgs) p-2 shadow-xl duration-100"
                  >
                    <p className="truncate px-3 pb-2 pt-1 text-xs text-(--tm)">
                      {user.email}
                    </p>

                    {ACCOUNT_NAV.map(({ href, key, icon: Icon, label }) => (
                      <Link
                        key={key}
                        href={href}
                        role="menuitem"
                        onClick={() => setAccountOpen(false)}
                        className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-(--tp) no-underline transition-colors hover:bg-(--pale) hover:text-(--p)"
                      >
                        <Icon size={17} />
                        {t(label || `shell.${key}`)}
                      </Link>
                    ))}

                    <div className="my-2 border-t border-(--bd)" />

                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleLogout}
                      className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-semibold text-(--danger) transition-colors hover:bg-(--danger)/10"
                    >
                      <LuLogOut size={17} />
                      {t("shell.logout")}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <Link
                  href="/login"
                  className="inline-flex min-h-10 items-center rounded-full px-3 text-sm font-semibold text-(--p) no-underline transition-colors hover:bg-(--pale)"
                >
                  {t("auth.login.title")}
                </Link>
                <Link
                  href="/register"
                  className="inline-flex min-h-10 items-center rounded-full bg-(--p) px-4 text-sm font-semibold text-(--bgs) no-underline transition-colors hover:bg-(--p3)"
                >
                  {t("auth.register.title")}
                </Link>
              </>
            )}
          </div>

          {/* Mobile menu button */}
          <button
            type="button"
            ref={menuButtonRef}
            onClick={() => setMobileOpen((v) => !v)}
            aria-expanded={mobileOpen}
            aria-controls="mobile-menu"
            aria-label={mobileOpen ? t("shell.closeMenu") : t("shell.openMenu")}
            className="inline-flex size-11 items-center justify-center rounded-full bg-(--pale) text-(--p) transition-colors hover:bg-(--bgm) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--p)/30 lg:hidden"
          >
            {mobileOpen ? <LuX size={20} /> : <LuMenu size={20} />}
          </button>
        </div>
      </div>

      {/* ------------------------------ mobile sheet ----------------------------- */}
      {mobileOpen && (
        <>
          {/* Backdrop (tap to close) */}
          <div
            aria-hidden="true"
            onClick={closeAll}
            className="fixed inset-0 top-16 z-30 bg-black/20 backdrop-blur-[1px] animate-in fade-in duration-150 lg:hidden"
          />

          <div
            id="mobile-menu"
            className="absolute inset-x-2 top-full z-40 mt-1 max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain rounded-2xl border border-(--bd) bg-(--bgs) shadow-xl animate-in fade-in slide-in-from-top-1 duration-150 sm:left-auto sm:w-80 lg:hidden"
            style={{
              paddingBottom: "max(1rem, env(safe-area-inset-bottom))",
            }}
          >
            <nav aria-label="Mobile" className="px-2 pb-3 pt-2">
              <ul className="flex flex-col">
                {navItems.map((item) => {
                  const isActive = pathname === item.href;
                  return (
                    <li key={item.key}>
                      <Link
                        href={item.href}
                        onClick={closeAll}
                        aria-current={isActive ? "page" : undefined}
                        className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-base font-medium text-(--tp) no-underline transition-colors hover:bg-(--pale) active:bg-(--bgm) aria-[current=page]:bg-(--pale) aria-[current=page]:text-(--p)"
                      >
                        {item.icon ? (
                          <item.icon size={18} className="shrink-0" />
                        ) : (
                          <span className="size-[18px]" />
                        )}
                        <span className="truncate">
                          {t(item.tkey || `shell.${item.key}`)}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>

              <div className="mt-3 border-t border-(--bd)" />

              <div className="mt-3 grid gap-2">
                {user ? (
                  <>
                    <div className="flex items-center gap-3 rounded-xl bg-(--bg) p-3">
                      <Avatar
                        name={user.username || user.email}
                        src={user.profilePic}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-(--tp)">
                          {user.username || user.email}
                        </p>
                        <p className="truncate text-xs text-(--tm)">
                          {user.email}
                        </p>
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant="secondary"
                      onClick={handleLogout}
                      className="!h-auto min-h-12 !justify-start !whitespace-normal !rounded-xl !px-3 !text-sm !text-(--danger)"
                      leftIcon={<LuLogOut size={18} />}
                    >
                      {t("shell.logout")}
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      as={Link}
                      href="/register"
                      variant="primary"
                      onClick={closeAll}
                      className="!h-auto min-h-12 !whitespace-normal !rounded-xl !px-4 !text-sm"
                    >
                      {t("auth.register.title")}
                    </Button>
                    <Button
                      as={Link}
                      href="/login"
                      variant="outline"
                      onClick={closeAll}
                      className="!h-auto min-h-12 !whitespace-normal !rounded-xl !px-4 !text-sm"
                    >
                      {t("auth.login.title")}
                    </Button>
                  </>
                )}
              </div>
            </nav>
          </div>
        </>
      )}
    </header>
  );
}