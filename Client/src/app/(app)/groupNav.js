"use client";

/**
 * Group tab metadata for the app sidebar.
 *
 * The sidebar (AppChrome) renders these under "My groups"; GroupShell builds
 * the same hrefs from them so both stay in sync. Labels live in the "group"
 * i18n namespace (`group.tab.<key>`).
 */
import {
  LuLayoutDashboard,
  LuUtensils,
  LuReceipt,
  LuBanknote,
  LuFileText,
  LuCalendarCheck,
  LuChartLine,
  LuHistory,
  LuUsers,
  LuMenu,
} from "react-icons/lu";

export const PRIMARY_TABS = [
  { key: "overview", label: "Overview", path: "", icon: LuLayoutDashboard },
  { key: "meals", label: "Meals", path: "/meals", icon: LuUtensils },
  { key: "expenses", label: "Expenses", path: "/expenses", icon: LuReceipt },
  { key: "money", label: "Money", path: "/money", icon: LuBanknote },
  { key: "statements", label: "Statements", path: "/statements", icon: LuFileText },
];

export const SECONDARY_TABS = [
  { key: "board", label: "Board", path: "/board", icon: LuCalendarCheck },
  { key: "charts", label: "Charts", path: "/charts", icon: LuChartLine },
  { key: "activity", label: "Activity", path: "/activity", icon: LuHistory },
];

// Members / More used to be header actions in the group shell; they live in the
// sidebar now. Kept separate so neither the shell nor the prefetch list changes.
export const UTILITY_TABS = [
  { key: "members", label: "Members", path: "/members", icon: LuUsers },
  { key: "more", label: "More", path: "/more", icon: LuMenu },
];

/** `/groups/<id>` from any app pathname, or null. */
export function groupIdFromPath(pathname) {
  const match = /^\/groups\/([^/?#]+)/.exec(pathname || "");
  return match ? decodeURIComponent(match[1]) : null;
}

/** Active tab key for a group pathname (`overview` for the group root). */
export function activeGroupTab(pathname, groupId) {
  const base = `/groups/${groupId}`;
  const normalized = (pathname || "").replace(/\/$/, "");
  const tab = [...PRIMARY_TABS, ...SECONDARY_TABS, ...UTILITY_TABS].find(({ path }) => {
    const full = base + path;
    if (path === "") return normalized === full || normalized.startsWith(`${full}/policy`);
    return normalized === full || normalized.startsWith(`${full}/`);
  });
  return tab?.key || "overview";
}
