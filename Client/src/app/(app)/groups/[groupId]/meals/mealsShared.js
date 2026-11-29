"use client";

/**
 * Shared bits for the Meals tab (MealsClient, MealMonthGrid, GuestMealPanel,
 * AdminMealTools). Replaces the helpers that were copy-pasted across files.
 */
import { useCallback } from "react";
import { LuCookie, LuMoon, LuSun, LuSunrise } from "react-icons/lu";
import { monthRange } from "@/lib/utils/format";
import { useT } from "@/lib/i18n/LangProvider";

export const SLOT_KEYS = ["breakfast", "lunch", "snacks", "dinner"];

export const SLOT_ICONS = {
  breakfast: LuSunrise,
  lunch: LuSun,
  snacks: LuCookie,
  dinner: LuMoon,
};

export const PORTIONS = [
  { label: "¼", value: 250 },
  { label: "½", value: 500 },
  { label: "¾", value: 750 },
  { label: "1", value: 1000 },
];

const FRACTIONS = { 250: "¼", 500: "½", 750: "¾" };

/** 1500 → "1½", 250 → "¼", 0 → "0" (digits go through `n` for Bangla). */
export function formatPortions(subunits, n) {
  const total = Number(subunits) || 0;
  const whole = Math.floor(total / 1000);
  const fraction = FRACTIONS[total % 1000] || "";
  if (!whole && !fraction) return n(0);
  return `${whole ? n(whole) : ""}${fraction}`;
}

export function civilDate(value) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    return value.slice(0, 10);
  }
  if (!value) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(
    new Date(value),
  );
}

export function mealUserId(meal) {
  return meal?.userId?._id || meal?.userId?.id || meal?.userId;
}

export function slotState(meal, slot) {
  return meal?.slots?.[slot] || meal?.[slot] || { state: "unknown" };
}

export function monthBounds(month) {
  const { last } = monthRange(month);
  return {
    from: `${month}-01`,
    to: `${month}-${String(last.getDate()).padStart(2, "0")}`,
  };
}

/** One member-day → totals used by the grid. */
export function summarizeMeal(meal, slots) {
  let total = 0;
  let unknown = 0;
  let absent = 0;
  const detail = slots.map((slot) => {
    const value = slotState(meal, slot);
    if (value.state === "consumed") total += Number(value.portionSubunits || 0);
    else if (value.state === "confirmed_zero") absent += 1;
    else unknown += 1;
    return { slot, ...value };
  });
  return { total, unknown, absent, detail };
}

/**
 * `tx(key, fallback, params)` — like `t`, but falls back to readable English
 * (with {param} interpolation) until the key is added to the dictionaries.
 */
export function useTx() {
  const t = useT();
  return useCallback(
    (key, fallback, params) => {
      const value = t(key, params);
      if (value && value !== key) return value;
      return fallback.replace(/\{(\w+)\}/g, (_, name) => params?.[name] ?? "");
    },
    [t],
  );
}
