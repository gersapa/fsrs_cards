import { useEffect, useMemo, useState } from "react";

import styles from "./RescheduleDialog.module.css";
import { addDaysToDate, isoParts } from "./rescheduleMath";

export interface RescheduleRange {
  start: string;
  end: string | null;
}

interface RescheduleCalendarProps {
  todayDay: string;
  mode: "one-day" | "spread";
  value: string | null;
  range: RescheduleRange | null;
  onChangeValue: (date: string) => void;
  onChangeRange: (range: RescheduleRange | null) => void;
}

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

export function RescheduleCalendar({
  todayDay,
  mode,
  value,
  range,
  onChangeValue,
  onChangeRange,
}: RescheduleCalendarProps) {
  const anchor = value ?? range?.end ?? range?.start ?? todayDay;
  const [month, setMonth] = useState(() => firstOfMonth(anchor));

  useEffect(() => {
    setMonth(firstOfMonth(anchor));
  }, [anchor]);

  const cells = useMemo(() => buildMonthCells(month), [month]);
  const [year, monthNumber] = isoParts(month);

  function pick(date: string) {
    if (date < todayDay) {
      return;
    }
    if (mode === "one-day") {
      onChangeValue(date);
      return;
    }
    if (range === null || range.end !== null) {
      onChangeRange({ start: date, end: null });
      return;
    }
    if (date < range.start) {
      onChangeRange({ start: date, end: range.start });
    } else {
      onChangeRange({ start: range.start, end: date });
    }
  }

  function moveMonth(delta: number) {
    const next = new Date(Date.UTC(year, monthNumber - 1 + delta, 1));
    setMonth(next.toISOString().slice(0, 10));
  }

  const rangeDays =
    range?.end === null || range === null
      ? null
      : monthDayCount(range.start, range.end);

  return (
    <div className={styles.calendar}>
      <div className={styles.calendarHeader}>
        <button
          type="button"
          className={styles.calendarNav}
          aria-label="Previous month"
          onClick={() => moveMonth(-1)}
        >
          ‹
        </button>
        <span className={styles.calendarMonth}>
          {new Intl.DateTimeFormat("en", {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          }).format(new Date(Date.UTC(year, monthNumber - 1, 1)))}
        </span>
        <button
          type="button"
          className={styles.calendarNav}
          aria-label="Next month"
          onClick={() => moveMonth(1)}
        >
          ›
        </button>
      </div>

      <div className={styles.calendarGrid}>
        {WEEKDAYS.map((label) => (
          <span key={label} className={styles.calendarWeekday}>
            {label}
          </span>
        ))}
        {cells.map((date) => {
          const outside = date.slice(0, 7) !== month.slice(0, 7);
          const disabled = date < todayDay;
          const selected = mode === "one-day" && value === date;
          const inRange =
            mode === "spread" &&
            range !== null &&
            range.end !== null &&
            date >= range.start &&
            date <= range.end;
          const isStart = mode === "spread" && range?.start === date;
          const isEnd = mode === "spread" && range?.end === date;
          const classes = [
            styles.calendarDay,
            outside ? styles.calendarDayOutside : "",
            disabled ? styles.calendarDayDisabled : "",
            selected ? styles.calendarDaySelected : "",
            inRange ? styles.calendarDayInRange : "",
            isStart ? styles.calendarDayRangeStart : "",
            isEnd ? styles.calendarDayRangeEnd : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <button
              key={date}
              type="button"
              className={classes}
              aria-label={formatFullDate(date)}
              aria-pressed={selected || inRange}
              disabled={disabled}
              onClick={() => pick(date)}
            >
              {Number(date.slice(8, 10))}
            </button>
          );
        })}
      </div>

      {mode === "spread" ? (
        <div className={styles.calendarStatus}>
          <span>
            {range === null
              ? "Pick a start day."
              : range.end === null
                ? `Start ${formatShortDate(range.start)} — pick an end day.`
                : `Start ${formatShortDate(range.start)} — End ${formatShortDate(
                    range.end,
                  )} · ${rangeDays} day${rangeDays === 1 ? "" : "s"}`}
          </span>
          {range !== null ? (
            <button
              type="button"
              className={styles.calendarClear}
              onClick={() => onChangeRange(null)}
            >
              Clear
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function firstOfMonth(isoDate: string): string {
  return `${isoDate.slice(0, 7)}-01`;
}

function buildMonthCells(month: string): string[] {
  const first = `${month.slice(0, 7)}-01`;
  const [year, monthNumber] = isoParts(first);
  const offset = new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay();
  return Array.from({ length: 42 }, (_, index) =>
    addDaysToDate(first, index - offset),
  );
}

function monthDayCount(start: string, end: string): number {
  const [startYear, startMonth, startDay] = isoParts(start);
  const [endYear, endMonth, endDay] = isoParts(end);
  return Math.round(
    (Date.UTC(endYear, endMonth - 1, endDay) -
      Date.UTC(startYear, startMonth - 1, startDay)) /
      86_400_000,
  ) + 1;
}

function formatShortDate(isoDate: string): string {
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(parseDate(isoDate));
}

function formatFullDate(isoDate: string): string {
  return new Intl.DateTimeFormat("en", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(parseDate(isoDate));
}

function parseDate(isoDate: string): Date {
  const [year, month, day] = isoParts(isoDate);
  return new Date(Date.UTC(year, month - 1, day));
}
