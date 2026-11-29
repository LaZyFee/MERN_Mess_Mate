// src/components/shared/DatePicker.jsx
// Date-only picker styled after DateTimePicker:
//   calendar  →  click Month pill  →  3-col month grid
//             →  click Year pill   →  3-col scrollable year grid (centred on active year)
// Theme tokens from globals.css: --p, --bgs, --bd2, --tp, --ts, --tm, --pale, --r-xl, --shadow-xl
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
import { FiCalendar, FiChevronDown, FiChevronLeft, FiChevronRight } from "react-icons/fi";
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
// Theme-aligned button/pill styles
const NAV_BTN = "border-(--bd2)";
const PILL = "border-(--bd2) font-bold";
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

  // Keep the visible (styled) input in sync when typed into. The calendar is the
  // primary input method, but React requires onChange whenever value is set on a
  // form field, otherwise it renders read-only and warns.
  const handleTriggerChange = (e) => {
    const next = e.target.value;
    if (!isControlled) setInternalValue(next);
    emitChange(next);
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
        size="sm"
        aria-label="Back to calendar"
        className="border-(--bd2)"
        onClick={() => setDateView("calendar")}
        leftIcon={<FiChevronLeft size={16} />}
      />
      <span className="text-sm font-extrabold text-(--tp)">{title}</span>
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
        helperText={helperText}
        variant="outline"
        size="md"
        leftElement={<FiCalendar size={16} />}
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
        isReadOnly={readOnly}
        isRequired={required}
        isDisabled={disabled}
        isInvalid={Boolean(error)}
        errorMessage={error}
        autoFocus={autoFocus}
        className={`cursor-pointer ${className}`}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onChange={handleTriggerChange}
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
            className="animate-in fade-in fixed z-[100] w-[min(21rem,calc(100vw-2rem))] overflow-hidden border border-(--bd2) rounded-[var(--r-xl)] bg-(--bgs) shadow-[var(--shadow-xl)] duration-150"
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
                      size="sm"
                      aria-label="Previous month"
                      className="border-(--bd2)"
                      disabled={isPrevDisabled}
                      onClick={() => changeMonth(-1)}
                      leftIcon={<FiChevronLeft size={16} />}
                    />

                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label="Choose month"
                        className="border-(--bd2) font-bold"
                        onClick={() => setDateView("month")}
                        rightIcon={<FiChevronDown size={12} className="text-(--tm)" />}
                      >
                        {MONTHS[visibleMonth].slice(0, 3)}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label="Choose year"
                        className="border-(--bd2) font-bold"
                        onClick={() => setDateView("year")}
                        rightIcon={<FiChevronDown size={12} className="text-(--tm)" />}
                      >
                        {visibleYear}
                      </Button>
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label="Next month"
                      className="border-(--bd2)"
                      disabled={isNextDisabled}
                      onClick={() => changeMonth(1)}
                      leftIcon={<FiChevronRight size={16} />}
                    />
                  </div>

                  <div className="mb-1.5 grid grid-cols-7">
                    {DAYS.map((day) => (
                      <div
                        key={day}
                        className="pb-1 text-center text-[11px] font-extrabold uppercase tracking-wider text-(--tm)"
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
                        tone = "bg-(--p) font-extrabold text-(--bgs)";
                      } else if (isDisabled) {
                        tone = "cursor-not-allowed text-(--tp) opacity-30";
                      } else if (isToday) {
                        tone = "border-[1.5px] border-(--p) text-(--p) hover:bg-(--pale)";
                      } else {
                        tone = "text-(--tp) hover:bg-(--pale) hover:text-(--p)";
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
                          className={`flex h-9 w-9 items-center justify-center rounded-full text-[0.82rem] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--p)/30 ${tone}`}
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
                      onClick={() => selectValue("")}
                      disabled={!selectedValue || required || readOnly}
                    >
                      Clear
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      className="border-(--bd2)"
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
                    {MONTHS.map((m, i) => {
                      const isSel = i === visibleMonth;
                      return (
                        <Button
                          key={m}
                          type="button"
                          variant="secondary"
                          size="md"
                          isFullWidth
                          aria-label={m}
                          className={`${GRID_BTN} h-full ${isSel ? "bg-(--pale) border-(--p) text-(--p)" : ""}`}
                          disabled={isMonthDisabled(i)}
                          onClick={() => {
                            showMonth(visibleYear, i);
                            setDateView("calendar");
                          }}
                        >
                          {m.slice(0, 3)}
                        </Button>
                      );
                    })}
                  </div>
                </>
              )}

              {/* -------------------------------- years ------------------------------ */}
              {dateView === "year" && (
                <>
                  {drillHeader("Select Year")}
                  <div
                    ref={yearScrollRef}
                    className="relative grid max-h-[250px] grid-cols-3 gap-2 overflow-y-auto rounded-[var(--r-xl)] py-1 pr-1"
                  >
                    {years.map((y) => {
                      const isSel = y === visibleYear;
                      return (
                        <Button
                          key={y}
                          type="button"
                          variant="secondary"
                          size="md"
                          isFullWidth
                          data-active={isSel}
                          className={`${GRID_BTN} py-2.5 ${isSel ? "bg-(--pale) border-(--p) text-(--p)" : ""}`}
                          disabled={isYearDisabled(y)}
                          onClick={() => {
                            showMonth(y, visibleMonth);
                            setDateView("calendar");
                          }}
                        >
                          {y}
                        </Button>
                      );
                    })}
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