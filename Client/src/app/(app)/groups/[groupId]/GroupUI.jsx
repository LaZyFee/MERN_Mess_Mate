"use client";

import { LuInbox } from "react-icons/lu";
import Button from "@/components/shared/Button";

/** Page-level heading for tabs that are not wrapped in a card. */
export function TabHeading({ eyebrow, title, description, actions, className = "" }) {
  return (
    <div className={`flex flex-wrap items-end justify-between gap-3 ${className}`}>
      <div className="min-w-0">
        {eyebrow && <p className="text-xs font-semibold text-(--p)">{eyebrow}</p>}
        <h2 className="truncate text-xl font-extrabold leading-tight tracking-tight text-(--tp) sm:text-2xl">
          {title}
        </h2>
        {description && <p className="mt-1 max-w-prose text-sm text-(--tm)">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const RAIL = {
  default: "border-l-transparent",
  warning: "border-l-(--warning)",
  danger: "border-l-(--danger)",
  success: "border-l-(--success)",
};

const ICON_TONE = {
  default: "text-(--p)",
  warning: "text-(--warning)",
  danger: "text-(--danger)",
  success: "text-(--success)",
};

/**
 * Flat card with a quiet header. `tone` adds a colored left rail for
 * warning/danger/success so state is visible at a glance (plus the icon).
 */
export function SectionCard({
  icon: Icon,
  title,
  subtitle,
  actions,
  children,
  footer,
  className = "",
  bodyClassName = "",
  tone = "default",
}) {
  return (
    <section
      className={`min-w-0 overflow-hidden rounded-2xl border border-(--bd) border-l-4 bg-(--bgs) ${RAIL[tone] || RAIL.default} ${className}`}
    >
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-(--bd) px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {Icon && <Icon size={17} className={`shrink-0 ${ICON_TONE[tone] || ICON_TONE.default}`} aria-hidden="true" />}
            <div className="min-w-0">
              {title && <h2 className="truncate text-[15px] font-bold leading-tight text-(--tp)">{title}</h2>}
              {subtitle && <p className="mt-0.5 truncate text-xs text-(--tm)">{subtitle}</p>}
            </div>
          </div>
          {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
        </header>
      )}
      <div className={`min-w-0 px-4 py-3.5 ${bodyClassName}`}>{children}</div>
      {footer && <div className="border-t border-(--bd) bg-(--bgl)/30 px-4 py-3">{footer}</div>}
    </section>
  );
}

/** Invitation, not an apology: icon, what's missing, and the next action. */
export function EmptyState({ icon: Icon = LuInbox, title, body, action, className = "" }) {
  return (
    <div className={`flex flex-col items-center px-4 py-10 text-center ${className}`}>
      <span className="mb-4 grid size-14 place-items-center rounded-full border border-dashed border-(--bd3) text-(--tl)">
        <Icon size={22} aria-hidden="true" />
      </span>
      {title && <p className="text-[15px] font-bold text-(--tp)">{title}</p>}
      {body && <p className="mt-1 max-w-xs text-sm leading-relaxed text-(--tm)">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

const STAT_TONE = {
  default: "text-(--tp)",
  danger: "text-(--danger)",
  success: "text-(--success)",
  warning: "text-(--warning)",
};

/** Small figure with a plain-sentence label (no all-caps). */
export function MiniStat({ label, value, tone = "default", className = "" }) {
  return (
    <div className={`min-w-0 rounded-xl border border-(--bd) bg-(--bg) px-3 py-2.5 ${className}`}>
      <p className="truncate text-xs text-(--tm)">{label}</p>
      <p className={`mt-0.5 truncate text-base font-extrabold tabular-nums ${STAT_TONE[tone] || STAT_TONE.default}`}>
        {value}
      </p>
    </div>
  );
}

/**
 * Ledger row: label ········· value. The signature element of the group screens.
 * `emphasis` makes it a total line; `tone` colors the value; `hint` sits under the label.
 */
export function LedgerRow({ label, value, hint, tone = "default", emphasis = false, trailing, className = "" }) {
  return (
    <div className={`flex min-w-0 items-baseline gap-2 py-1.5 ${className}`}>
      <div className="min-w-0 max-w-[60%]">
        <p className={`truncate text-sm ${emphasis ? "font-bold text-(--tp)" : "text-(--ts)"}`}>{label}</p>
        {hint && <p className="truncate text-xs text-(--tm)">{hint}</p>}
      </div>
      <span aria-hidden="true" className="mb-1 min-w-4 flex-1 self-end border-b border-dotted border-(--bd3)" />
      <div className="flex shrink-0 items-center gap-2">
        <span
          className={`tabular-nums ${emphasis ? "text-base font-extrabold" : "text-sm font-semibold"} ${STAT_TONE[tone] || STAT_TONE.default}`}
        >
          {value}
        </span>
        {trailing}
      </div>
    </div>
  );
}

/** Joined segmented control: one track, the active option lifts onto a surface. */
export function SegmentedControl({ options, value, onChange, ariaLabel, className = "" }) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`flex max-w-full gap-1 overflow-x-auto rounded-2xl border border-(--bd) bg-(--bgm) p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}
    >
      {options.map(({ value: optionValue, label, icon: Icon }) => {
        const active = optionValue === value;
        return (
          <button
            key={optionValue}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(optionValue)}
            className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--p)/50 ${
              active
                ? "bg-(--bgs) text-(--p) shadow-sm ring-1 ring-(--bd)"
                : "text-(--tm) hover:text-(--tp)"
            }`}
          >
            {Icon && <Icon size={15} aria-hidden="true" />}
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** Sticky bottom action bar on mobile; inline from sm up. */
export function StickyActions({ children, className = "" }) {
  return (
    <div
      className={`sticky bottom-[calc(8px+env(safe-area-inset-bottom))] z-20 rounded-2xl border border-(--bd) bg-(--glb) p-2 shadow-lg backdrop-blur-md sm:static sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none sm:backdrop-blur-none ${className}`}
    >
      <div className="flex gap-2">{children}</div>
    </div>
  );
}

export { Button };