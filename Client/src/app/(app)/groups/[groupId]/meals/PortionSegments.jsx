"use client";

/**
 * One joined control for portions: [Absent] [¼] [½] [¾] [1].
 * Nothing selected = "not set". Pass `onAbsent` to show the Absent segment.
 */
import { LuMinus } from "react-icons/lu";
import { useT } from "@/lib/i18n/LangProvider";
import { PORTIONS } from "./mealsShared";

const FOCUS =
  "focus-visible:outline-2 -outline-offset-2 focus-visible:outline-(--p)";

export default function PortionSegments({
  value = null,
  absent = false,
  onPick,
  onAbsent,
  isDisabled = false,
  ariaLabel,
  size = "lg",
}) {
  const t = useT();
  const height = size === "lg" ? "min-h-12" : "min-h-10";
  const base = `${height} text-sm font-extrabold tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`;

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="flex divide-x divide-(--bd) overflow-hidden rounded-xl border border-(--bd) bg-(--bgs)"
    >
      {onAbsent && (
        <button
          type="button"
          aria-pressed={absent}
          disabled={isDisabled}
          onClick={onAbsent}
          className={`${base} inline-flex flex-[1.5] items-center justify-center gap-1 px-2 ${
            absent
              ? "bg-(--danger-bg) text-(--danger)"
              : "text-(--ts) hover:bg-(--bgm)"
          }`}
        >
          <LuMinus size={14} aria-hidden="true" />
          <span className="truncate">{t("meals.absent")}</span>
        </button>
      )}
      {PORTIONS.map((portion) => {
        const on = !absent && value === portion.value;
        return (
          <button
            key={portion.value}
            type="button"
            aria-pressed={on}
            disabled={isDisabled}
            onClick={() => onPick(portion.value)}
            className={`${base} flex-1 ${
              on
                ? "bg-(--p) text-(--bgs)"
                : "text-(--ts) hover:bg-(--pale) hover:text-(--p)"
            }`}
          >
            {portion.label}
          </button>
        );
      })}
    </div>
  );
}
