/**
 * Pure calendar and window math for the exam planner.
 *
 * Every date here is a study-day label (YYYY-MM-DD) in the browser's local
 * calendar. Nothing in this module applies the server's day-start rule to a
 * stored instant; the only instant it produces is the plan start, aligned to
 * the saved day-start hour so the optimizer resolves the intended study day.
 */

export const WEEKDAY_LABELS = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

export const MAX_DAILY_ATTEMPTS = 10_000;
export const MAX_PLANNING_HORIZON_DAYS = 366;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DATE_TIME = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2}))?/;

export function isIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (match === null) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function isoParts(isoDate: string): [number, number, number] {
  const match = ISO_DATE.exec(isoDate);
  if (match === null) {
    return [1970, 1, 1];
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Add calendar days to a study-day label, without a timezone conversion. */
export function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoParts(isoDate);
  return new Date(Date.UTC(year, month - 1, day + days))
    .toISOString()
    .slice(0, 10);
}

/** Whole calendar days from one study-day label to another. */
export function daysBetween(start: string, end: string): number {
  const [startYear, startMonth, startDay] = isoParts(start);
  const [endYear, endMonth, endDay] = isoParts(end);
  return Math.round(
    (Date.UTC(endYear, endMonth - 1, endDay) -
      Date.UTC(startYear, startMonth - 1, startDay)) /
      86_400_000,
  );
}

/** Weekday of a study-day label, Sunday = 0. */
export function weekdayOf(isoDate: string): number {
  const [year, month, day] = isoParts(isoDate);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** The browser-local calendar date of an instant. */
export function localDateValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function localTodayISO(now: Date = new Date()): string {
  return localDateValue(now);
}

/**
 * The study-day label of a local datetime input.
 *
 * An instant before the saved day-start hour belongs to the previous study
 * day, because the study day begins at that hour. A value without a time is
 * treated as the date itself.
 */
export function studyDayOfLocalInput(
  value: string,
  dayStartHour: number,
): string | null {
  const match = LOCAL_DATE_TIME.exec(value.trim());
  if (match === null) {
    return null;
  }
  const day = match[1];
  if (day === undefined || !isIsoDate(day)) {
    return null;
  }
  if (match[2] === undefined) {
    return day;
  }
  return Number(match[2]) < dayStartHour ? addDays(day, -1) : day;
}

/**
 * The instant to send as ``plan_start_at`` for a chosen start day.
 *
 * The day-start boundary is used for a future day; for today, the later of the
 * boundary and now is used so the first day is never scheduled in the past.
 */
export function planStartInstant(
  startDay: string,
  dayStartHour: number,
  now: Date = new Date(),
): string | null {
  if (!isIsoDate(startDay)) {
    return null;
  }
  const [year, month, day] = isoParts(startDay);
  const boundary = new Date(year, month - 1, day, dayStartHour, 0, 0, 0);
  const chosen = boundary.getTime() > now.getTime() ? boundary : now;
  return chosen.toISOString();
}

export function formatDay(isoDate: string): string {
  const [year, month, day] = isoParts(isoDate);
  return new Intl.DateTimeFormat("en", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function formatShortDay(isoDate: string): string {
  const [year, month, day] = isoParts(isoDate);
  return new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function formatMonthLabel(isoDate: string): string {
  const [year, month] = isoParts(isoDate);
  return new Intl.DateTimeFormat("en", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

/** Every study day from ``startDay`` up to the day before the exam day. */
export function windowDays(startDay: string, examDay: string): string[] {
  const span = daysBetween(startDay, examDay);
  if (span <= 0) {
    return [];
  }
  const days: string[] = [];
  for (let offset = 0; offset < span; offset += 1) {
    days.push(addDays(startDay, offset));
  }
  return days;
}

function asSet(days: ReadonlySet<string> | readonly string[]): Set<string> {
  return days instanceof Set ? new Set(days) : new Set(days);
}

export function effectiveStudyDays(
  startDay: string,
  examDay: string,
  offDays: ReadonlySet<string> | readonly string[] = [],
): string[] {
  const off = asSet(offDays);
  return windowDays(startDay, examDay).filter((day) => !off.has(day));
}

export interface WindowSummary {
  studyDays: number;
  offDays: number;
  spanDays: number;
}

export function summarizeWindow(
  startDay: string,
  examDay: string,
  offDays: ReadonlySet<string> | readonly string[] = [],
): WindowSummary {
  const days = windowDays(startDay, examDay);
  const off = asSet(offDays);
  let offCount = 0;
  for (const day of days) {
    if (off.has(day)) {
      offCount += 1;
    }
  }
  return {
    studyDays: days.length - offCount,
    offDays: offCount,
    spanDays: days.length,
  };
}

export interface WindowValidation {
  startDay: string;
  examDay: string | null;
  todayDay: string;
  errors: string[];
}

export function validateWindow(
  startDay: string,
  examAt: string,
  todayDay: string,
  dayStartHour: number,
): WindowValidation {
  const errors: string[] = [];
  if (!isIsoDate(startDay)) {
    errors.push("Choose a revision start date.");
  }
  const examDay = studyDayOfLocalInput(examAt, dayStartHour);
  if (examDay === null) {
    errors.push("Choose a valid exam date and time.");
  } else if (errors.length === 0) {
    if (startDay >= examDay) {
      errors.push("The revision start must be before the exam day.");
    } else if (
      daysBetween(startDay, examDay) > MAX_PLANNING_HORIZON_DAYS
    ) {
      errors.push("The revision window can span at most 12 months.");
    }
  }
  if (errors.length === 0 && startDay < todayDay) {
    errors.push("The revision start cannot be in the past.");
  }
  return { startDay, examDay, todayDay, errors };
}

export type CellPosition = "before" | "window" | "exam" | "after";

export interface CalendarCell {
  date: string;
  weekday: number;
  position: CellPosition;
  isStart: boolean;
  isOff: boolean;
}

export interface CalendarWeek {
  start: string;
  monthLabel: string | null;
  cells: CalendarCell[];
}

function containsFirstOfMonth(weekStart: string): string | null {
  for (let offset = 0; offset < 7; offset += 1) {
    const date = addDays(weekStart, offset);
    if (date.slice(8, 10) === "01") {
      return date;
    }
  }
  return null;
}

/** Week columns from the Sunday on or before the start to the exam week. */
export function buildCalendarWeeks(
  startDay: string,
  examDay: string,
  offDays: ReadonlySet<string> | readonly string[] = [],
): CalendarWeek[] {
  if (!isIsoDate(startDay) || !isIsoDate(examDay) || startDay >= examDay) {
    return [];
  }
  const off = asSet(offDays);
  const firstWeek = addDays(startDay, -weekdayOf(startDay));
  const lastWeek = addDays(examDay, 6 - weekdayOf(examDay));
  const weeks: CalendarWeek[] = [];
  const labelledMonths = new Set<string>();

  let firstWeekLabel: string | null = null;
  if (containsFirstOfMonth(firstWeek) === null) {
    firstWeekLabel = formatMonthLabel(startDay);
    labelledMonths.add(startDay.slice(0, 7));
  }

  let weekStart = firstWeek;
  let index = 0;
  while (weekStart <= lastWeek) {
    let monthLabel: string | null = index === 0 ? firstWeekLabel : null;
    if (monthLabel === null) {
      const first = containsFirstOfMonth(weekStart);
      if (first !== null) {
        const monthKey = first.slice(0, 7);
        if (!labelledMonths.has(monthKey)) {
          labelledMonths.add(monthKey);
          monthLabel = formatMonthLabel(first);
        }
      }
    }
    const cells: CalendarCell[] = [];
    for (let offset = 0; offset < 7; offset += 1) {
      const date = addDays(weekStart, offset);
      const position: CellPosition =
        date === examDay
          ? "exam"
          : date >= startDay && date < examDay
            ? "window"
            : date < startDay
              ? "before"
              : "after";
      cells.push({
        date,
        weekday: weekdayOf(date),
        position,
        isStart: date === startDay,
        isOff: position === "window" && off.has(date),
      });
    }
    weeks.push({ start: weekStart, monthLabel, cells });
    weekStart = addDays(weekStart, 7);
    index += 1;
  }
  return weeks;
}

/** Mark both weekend days off inside the window. */
export function weekendsOff(
  startDay: string,
  examDay: string,
  current: ReadonlySet<string>,
): Set<string> {
  const next = new Set(current);
  for (const day of windowDays(startDay, examDay)) {
    const weekday = weekdayOf(day);
    if (weekday === 0 || weekday === 6) {
      next.add(day);
    }
  }
  return next;
}

export function toggleWeekday(
  startDay: string,
  examDay: string,
  current: ReadonlySet<string>,
  weekday: number,
  off: boolean,
): Set<string> {
  const next = new Set(current);
  for (const day of windowDays(startDay, examDay)) {
    if (weekdayOf(day) === weekday) {
      if (off) {
        next.add(day);
      } else {
        next.delete(day);
      }
    }
  }
  return next;
}

export function invertOffDays(
  startDay: string,
  examDay: string,
  current: ReadonlySet<string>,
): Set<string> {
  const next = new Set<string>();
  for (const day of windowDays(startDay, examDay)) {
    if (!current.has(day)) {
      next.add(day);
    }
  }
  return next;
}

/** Study days touched by a shift-click range, inclusive. */
export function rangeDays(first: string, second: string): string[] {
  const start = first <= second ? first : second;
  const end = first <= second ? second : first;
  return windowDays(start, addDays(end, 1));
}

export type ParsedCap =
  | { ok: true; value: number | null }
  | { ok: false; error: string };

export function parseCap(value: string, label: string): ParsedCap {
  const trimmed = value.trim();
  if (trimmed === "") {
    return { ok: true, value: null };
  }
  if (!/^\d+$/.test(trimmed)) {
    return {
      ok: false,
      error: `${label} must be a whole number between 0 and ${MAX_DAILY_ATTEMPTS}.`,
    };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed > MAX_DAILY_ATTEMPTS) {
    return {
      ok: false,
      error: `${label} must be a whole number between 0 and ${MAX_DAILY_ATTEMPTS}.`,
    };
  }
  return { ok: true, value: parsed };
}

export interface CapPlanInput {
  effectiveDays: readonly string[];
  dailyCap: string;
  weekdayCaps?: readonly string[];
  dayCaps?: Readonly<Record<string, string>>;
}

export type CapPlan =
  | {
      ok: true;
      dailyCap: number | null;
      map: Record<string, number> | null;
    }
  | { ok: false; error: string };

/**
 * Resolve the scalar cap, weekday defaults, and per-day overrides into the
 * complete day-to-cap map the optimizer requires.
 *
 * The map is only sent when a weekday or day cap is actually set. Every
 * effective study day then receives an entry, so the user never has to cover
 * the window by hand.
 */
export function buildCapPlan(input: CapPlanInput): CapPlan {
  const daily = parseCap(input.dailyCap, "Daily attempt cap");
  if (!daily.ok) {
    return daily;
  }
  const weekdayValues: (number | null)[] = [];
  for (let index = 0; index < WEEKDAY_LABELS.length; index += 1) {
    const parsed = parseCap(
      input.weekdayCaps?.[index] ?? "",
      `${WEEKDAY_LABELS[index]} cap`,
    );
    if (!parsed.ok) {
      return parsed;
    }
    weekdayValues.push(parsed.value);
  }
  const effective = new Set(input.effectiveDays);
  const overrides = new Map<string, number>();
  for (const day of input.effectiveDays) {
    const raw = input.dayCaps?.[day];
    if (raw === undefined || raw.trim() === "") {
      continue;
    }
    const parsed = parseCap(raw, `Day cap for ${formatDay(day)}`);
    if (!parsed.ok) {
      return parsed;
    }
    if (parsed.value !== null) {
      overrides.set(day, parsed.value);
    }
  }
  const usesMap =
    weekdayValues.some((value) => value !== null) || overrides.size > 0;
  if (!usesMap) {
    return { ok: true, dailyCap: daily.value, map: null };
  }
  if (daily.value === null) {
    return {
      ok: false,
      error:
        "Set a daily attempt cap to use weekday caps or a day cap.",
    };
  }
  const map: Record<string, number> = {};
  for (const day of input.effectiveDays) {
    if (!effective.has(day)) {
      continue;
    }
    map[day] =
      overrides.get(day) ??
      weekdayValues[weekdayOf(day)] ??
      daily.value;
  }
  return { ok: true, dailyCap: null, map: Object.fromEntries(
    Object.entries(map).sort(([left], [right]) => (left < right ? -1 : 1)),
  ) };
}

/** Fit the heatmap cells to the available pane width. */
export function computeCellSize(width: number, weekCount: number): number {
  const labelWidth = 30;
  const gap = 3;
  if (weekCount <= 0) {
    return 18;
  }
  const available = Math.max(0, width - labelWidth);
  const size = Math.floor(
    (available - gap * (weekCount - 1)) / weekCount,
  );
  return Math.min(40, Math.max(14, size));
}
