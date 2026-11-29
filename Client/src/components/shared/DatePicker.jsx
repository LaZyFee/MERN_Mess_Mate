// src/components/ui/DatePicker.jsx
// Date-only picker styled after DateTimePicker:
//   calendar  →  click Month pill  →  3-col month grid
//             →  click Year pill   →  3-col scrollable year grid (centred on active year)
"use client";

import React, {
  forwardRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import Button from "./Button";
import Input from "./Input";

const DAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/* ----------------------------- date helpers ----------------------------- */

function toDateValue(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseDateValue(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return toDateValue(date) === value ? date : null;
}

/** Always 42 cells so the panel never changes height between months. */
function getCalendarDays(year, month) {
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrev = new Date(year, month, 0).getDate();

  return Array.from({ length: 42 }, (_, i) => {
    const day = i - firstDay + 1;
    if (day < 1) return { date: new Date(year, month - 1, daysInPrev + day), outside: true };
    if (day > daysInMonth) return { date: new Date(year, month + 1, day - daysInMonth), outside: true };
    return { date: new Date(year, month, day), outside: false };
  });
}

const monthIndex = (year, month) => year * 12 + month;

function clampMonth(year, month, minDate, maxDate) {
  let idx = monthIndex(year, month);
  if (minDate) idx = Math.max(idx, monthIndex(minDate.getFullYear(), minDate.getMonth()));
  if (maxDate) idx = Math.min(idx, monthIndex(maxDate.getFullYear(), maxDate.getMonth()));
  return { year: Math.floor(idx / 12), month: idx % 12 };
}

/* ------------------------------- styles --------------------------------- */

const ROW = "mb-3.5 flex items-center justify-between";
const NAV_BTN = "border-border-subtle";
const PILL = "border-border-subtle font-bold";
// "!" so it wins over Button's built-in justify-between
const GRID_BTN = "!justify-center border-transparent font-bold";

/* ------------------------------ component ------------------------------- */

const DatePicker = forwardRef(function DatePicker(
  {
    label,
    error,
    helperText,
    className = "",
    id,
    value,
    defaultValue = "",
    onChange,
    min,
    max,
    name,
    form,
    disabled = false,
    required = false,
    readOnly = false,
    autoFocus = false,
    placeholder = "Select date",
    onClick,
    onBlur,
    onFocus,
    onInvalid,
    ...props
  },
  ref
) {
  const todayValue = toDateValue(new Date());
  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState(defaultValue);
  const selectedValue = isControlled ? value : internalValue;
  const selectedDate = parseDateValue(selectedValue);

  const minDate = parseDateValue(min);
  const maxDate = parseDateValue(max);
  const minValue = minDate ? min : "";
  const maxValue = maxDate ? max : "";

  // Open on the selected date, else today's month/year (kept inside min/max)
  const initialDate = selectedDate || new Date();
  const initialView = clampMonth(initialDate.getFullYear(), initialDate.getMonth(), minDate, maxDate);
  const [visibleMonth, setVisibleMonth] = useState(initialView.month);
  const [visibleYear, setVisibleYear] = useState(initialView.year);
  const [dateView, setDateView] = useState("calendar"); // "calendar" | "month" | "year"
  const [isOpen, setIsOpen] = useState(false);

  const wrapperRef = useRef(null);
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);
  const yearScrollRef = useRef(null);
  const generatedId = React.useId();
  const pickerId = id || generatedId;

  /* ------------------------------ range helpers ---------------------------- */

  const years = useMemo(() => {
    const start = Math.min(minDate ? minDate.getFullYear() : 1900, visibleYear);
    const end = Math.max(maxDate ? maxDate.getFullYear() : 2100, visibleYear);
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleYear, min, max]);

  const isMonthDisabled = (m) => {
    const idx = monthIndex(visibleYear, m);
    return Boolean(
      (minDate && idx < monthIndex(minDate.getFullYear(), minDate.getMonth())) ||
      (maxDate && idx > monthIndex(maxDate.getFullYear(), maxDate.getMonth()))
    );
  };

  const isYearDisabled = (y) =>
    Boolean(
      (minDate && y < minDate.getFullYear()) || (maxDate && y > maxDate.getFullYear())
    );

  const isPrevDisabled = Boolean(
    minDate &&
    monthIndex(visibleYear, visibleMonth) <= monthIndex(minDate.getFullYear(), minDate.getMonth())
  );
  const isNextDisabled = Boolean(
    maxDate &&
    monthIndex(visibleYear, visibleMonth) >= monthIndex(maxDate.getFullYear(), maxDate.getMonth())
  );

  /* -------------------------------- effects -------------------------------- */

  useEffect(() => {
    if (!isOpen) return undefined;

    const onPointerDown = (e) => {
      if (!wrapperRef.current?.contains(e.target) && !popoverRef.current?.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key !== "Escape") return;
      // Escape steps back out of the month/year grid first
      if (dateView !== "calendar") {
        setDateView("calendar");
        return;
      }
      setIsOpen(false);
      triggerRef.current?.focus();
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, dateView]);

  useLayoutEffect(() => {
    if (!isOpen) return undefined;

    const updatePosition = () => {
      const trigger = triggerRef.current;
      const popover = popoverRef.current;
      if (!trigger || !popover) return;

      const t = trigger.getBoundingClientRect();
      const p = popover.getBoundingClientRect();
      const margin = 8;
      const spaceBelow = window.innerHeight - t.bottom;
      const openAbove = spaceBelow < p.height + margin && t.top > spaceBelow;
      const left = Math.max(margin, Math.min(t.left, window.innerWidth - p.width - margin));
      const top = openAbove
        ? Math.max(margin, t.top - p.height - margin)
        : Math.min(t.bottom + margin, window.innerHeight - p.height - margin);

      popover.style.left = `${left}px`;
      popover.style.top = `${top}px`;
      popover.style.visibility = "visible";
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    document.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      document.removeEventListener("scroll", updatePosition, true);
    };
  }, [isOpen, dateView]);

  // Centre the active year in the year grid
  useEffect(() => {
    if (dateView !== "year") return;
    const container = yearScrollRef.current;
    const active = container?.querySelector('[data-active="true"]');
    if (!container || !active) return;
    container.scrollTop =
      active.offsetTop - container.offsetHeight / 2 + active.offsetHeight / 2;
  }, [dateView]);

  // Follow external value changes
  useEffect(() => {
    const next = parseDateValue(selectedValue);
    if (!next) return;
    setVisibleMonth(next.getMonth());
    setVisibleYear(next.getFullYear());
  }, [selectedValue]);

  /* ------------------------------- handlers -------------------------------- */

  const emitChange = (nextValue) => {
    onChange?.({
      target: { name, value: nextValue, type: "date" },
      currentTarget: { name, value: nextValue, type: "date" },
      value: nextValue,
      preventDefault: () => { },
      stopPropagation: () => { },
    });
  };

  const selectValue = (nextValue) => {
    if (!isControlled) setInternalValue(nextValue);
    emitChange(nextValue);
    setIsOpen(false);
  };

  const showMonth = (year, month) => {
    const next = clampMonth(year, month, minDate, maxDate);
    setVisibleYear(next.year);
    setVisibleMonth(next.month);
  };

  const changeMonth = (amount) => {
    const next = new Date(visibleYear, visibleMonth + amount, 1);
    showMonth(next.getFullYear(), next.getMonth());
  };

  const toggleOpen = (event) => {
    if (!isOpen) {
      const date = selectedDate || new Date();
      showMonth(date.getFullYear(), date.getMonth());
      setDateView("calendar");
    }
    setIsOpen((open) => !open);
    onClick?.(event);
  };

  const calendarDays = getCalendarDays(visibleYear, visibleMonth);
  const isTodayOutOfRange =
    (minValue && todayValue < minValue) || (maxValue && todayValue > maxValue);

  /* ------------------------------ sub-headers ------------------------------ */

  const drillHeader = (title) => (
    <div className={ROW}>
      <Button
        type="button"
        variant="outline"
        size="icon"
        autoIcon={false}
        aria-label="Back to calendar"
        className={NAV_BTN}
        onClick={() => setDateView("calendar")}
        leftIcon={<ChevronLeft size={16} />}
      />
      <span className="text-sm font-extrabold text-text-main">{title}</span>
      <div className="w-8" />
    </div>
  );

  /* --------------------------------- render -------------------------------- */

  return (
    <div ref={wrapperRef} className="relative w-full">
      {/* Hidden native input keeps <form> submit + required validation working */}
      <input
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        id={`${pickerId}-value`}
        name={name}
        form={form}
        value={selectedValue || ""}
        required={required}
        disabled={disabled}
        min={minValue || undefined}
        max={maxValue || undefined}
        onChange={(e) => {
          if (!isControlled) setInternalValue(e.target.value);
          emitChange(e.target.value);
        }}
        onInvalid={(e) => {
          e.preventDefault();
          onInvalid?.(e);
          setIsOpen(true);
          triggerRef.current?.focus();
        }}
        className="sr-only"
      />

      <Input
        {...props}
        type="text"
        ref={(node) => {
          triggerRef.current = node;
          if (typeof ref === "function") ref(node);
          else if (ref) ref.current = node;
        }}
        id={pickerId}
        label={label}
        error={error}
        helperText={helperText}
        variant="default"
        size="md"
        leadingIcon={<Calendar size={16} />}
        value={
          selectedDate
            ? selectedDate.toLocaleDateString(undefined, {
              month: "short",
              day: "numeric",
              year: "numeric",
            })
            : ""
        }
        placeholder={placeholder}
        readOnly
        required={required}
        disabled={disabled}
        autoFocus={autoFocus}
        className={`cursor-pointer ${className}`}
        clearable={Boolean(selectedDate && !required && !readOnly)}
        onClear={() => selectValue("")}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={toggleOpen}
        onBlur={onBlur}
        onFocus={onFocus}
      />

      {isOpen &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Choose a date"
            className="animate-in fade-in fixed z-[100] w-[min(21rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border-subtle bg-bg-surface shadow-2xl duration-150"
            style={{ left: 0, top: 0, visibility: "hidden" }}
          >
            {/* Fixed-height body so calendar / month / year views never resize the panel */}
            <div className="h-[360px] overflow-hidden p-4">
              {/* ------------------------------ calendar ----------------------------- */}
              {dateView === "calendar" && (
                <>
                  <div className={ROW}>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      autoIcon={false}
                      aria-label="Previous month"
                      className={NAV_BTN}
                      disabled={isPrevDisabled}
                      onClick={() => changeMonth(-1)}
                      leftIcon={<ChevronLeft size={16} />}
                    />

                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        autoIcon={false}
                        aria-label="Choose month"
                        className={PILL}
                        onClick={() => setDateView("month")}
                        rightIcon={<ChevronDown size={12} className="text-text-dim" />}
                      >
                        {MONTHS[visibleMonth].slice(0, 3)}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        autoIcon={false}
                        aria-label="Choose year"
                        className={PILL}
                        onClick={() => setDateView("year")}
                        rightIcon={<ChevronDown size={12} className="text-text-dim" />}
                      >
                        {visibleYear}
                      </Button>
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      autoIcon={false}
                      aria-label="Next month"
                      className={NAV_BTN}
                      disabled={isNextDisabled}
                      onClick={() => changeMonth(1)}
                      leftIcon={<ChevronRight size={16} />}
                    />
                  </div>

                  <div className="mb-1.5 grid grid-cols-7">
                    {DAYS.map((day) => (
                      <div
                        key={day}
                        className="pb-1 text-center text-[11px] font-extrabold uppercase tracking-wider text-text-dim"
                      >
                        {day}
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-7 justify-items-center gap-y-0.5">
                    {calendarDays.map(({ date, outside }) => {
                      // Keep the grid alignment but don't show other months' days
                      if (outside) {
                        return (
                          <span
                            key={toDateValue(date)}
                            aria-hidden="true"
                            className="h-9 w-9"
                          />
                        );
                      }
                      const dateValue = toDateValue(date);
                      const isSelected = dateValue === selectedValue;
                      const isToday = dateValue === todayValue;
                      const isDisabled = Boolean(
                        disabled ||
                        (minValue && dateValue < minValue) ||
                        (maxValue && dateValue > maxValue)
                      );

                      let tone;
                      if (isSelected) {
                        tone = "bg-primary font-extrabold text-primary-foreground";
                      } else if (isDisabled) {
                        tone = "cursor-not-allowed text-text-main opacity-30";
                      } else if (isToday) {
                        tone = "border-[1.5px] border-primary text-primary hover:bg-primary-subtle";
                      } else {
                        tone = "text-text-main hover:bg-primary-subtle hover:text-primary";
                      }

                      return (
                        <button
                          key={dateValue}
                          type="button"
                          disabled={isDisabled}
                          aria-pressed={isSelected}
                          aria-current={isToday ? "date" : undefined}
                          aria-label={date.toLocaleDateString(undefined, {
                            weekday: "long",
                            month: "long",
                            day: "numeric",
                            year: "numeric",
                          })}
                          onClick={() => selectValue(dateValue)}
                          className={`flex h-9 w-9 items-center justify-center rounded-full text-[0.82rem] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 ${tone}`}
                        >
                          {date.getDate()}
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-3 flex items-center justify-between">
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      autoIcon={false}
                      onClick={() => selectValue("")}
                      disabled={!selectedValue || required || readOnly}
                    >
                      Clear
                    </Button>
                    <Button
                      type="button"
                      variant="primarySubtle"
                      size="xs"
                      autoIcon={false}
                      onClick={() => selectValue(todayValue)}
                      disabled={readOnly || Boolean(isTodayOutOfRange)}
                    >
                      Today
                    </Button>
                  </div>
                </>
              )}

              {/* ------------------------------- months ------------------------------ */}
              {dateView === "month" && (
                <>
                  {drillHeader("Select Month")}
                  <div className="grid h-[250px] grid-cols-3 grid-rows-4 gap-2 py-1">
                    {MONTHS.map((m, i) => (
                      <Button
                        key={m}
                        type="button"
                        variant={i === visibleMonth ? "selected" : "secondary"}
                        size="fullwidth"
                        autoIcon={false}
                        aria-label={m}
                        className={`${GRID_BTN} h-full`}
                        disabled={isMonthDisabled(i)}
                        onClick={() => {
                          showMonth(visibleYear, i);
                          setDateView("calendar");
                        }}
                      >
                        {m.slice(0, 3)}
                      </Button>
                    ))}
                  </div>
                </>
              )}

              {/* -------------------------------- years ------------------------------ */}
              {dateView === "year" && (
                <>
                  {drillHeader("Select Year")}
                  <div
                    ref={yearScrollRef}
                    className="relative grid max-h-[250px] grid-cols-3 gap-2 overflow-y-auto rounded-2xl py-1 pr-1"
                  >
                    {years.map((y) => (
                      <Button
                        key={y}
                        type="button"
                        variant={y === visibleYear ? "selected" : "secondary"}
                        size="fullwidth"
                        autoIcon={false}
                        data-active={y === visibleYear}
                        className={`${GRID_BTN} py-2.5`}
                        disabled={isYearDisabled(y)}
                        onClick={() => {
                          showMonth(y, visibleMonth);
                          setDateView("calendar");
                        }}
                      >
                        {y}
                      </Button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
});

export default DatePicker;