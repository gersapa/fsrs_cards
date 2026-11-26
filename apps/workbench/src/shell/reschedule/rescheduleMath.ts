/**
 * Pure reschedule math for the shared Reschedule dialog.
 *
 * The dialog works with study-day labels (YYYY-MM-DD) supplied by the server.
 * It never converts a UTC instant or applies the day-start rule; all arithmetic
 * here is calendar-day arithmetic on those labels.
 */

export type RescheduleOutcome = "postponed" | "advanced" | "unchanged";

export interface RescheduleCard {
  cardId: string;
  state: number;
  dueDay: string;
  daysUntilDue: number;
  importanceTier: "a" | "b" | "c";
}

const IMPORTANCE_RANK: Record<RescheduleCard["importanceTier"], number> = {
  a: 3,
  b: 2,
  c: 1,
};

export interface RescheduleBody {
  days?: number;
  date?: string;
}

export interface RescheduleChange {
  cardId: string;
  body: RescheduleBody;
  predicted: RescheduleOutcome;
}

export type RescheduleConfig =
  | { mode: "one-day"; source: "days"; days: number }
  | { mode: "one-day"; source: "calendar"; date: string }
  | { mode: "spread"; source: "days"; startDays: number; rangeDays: number }
  | { mode: "spread"; source: "calendar"; startDate: string; rangeDays: number };

const UNIT_DAYS: Record<string, number> = {
  d: 1,
  w: 7,
  m: 30,
  y: 365,
};

/**
 * Parse a short reschedule duration into a whole number of days.
 *
 * Accepts `d`, `w`, `m`, `y`, decimals, optional spaces between components,
 * and a bare number as days. Months are 30 days and years 365 days. Returns
 * null when the whole string is not a valid duration.
 */
export function parseRescheduleDuration(input: string): number | null {
  const trimmed = input.trim().toLowerCase();
  if (trimmed === "") {
    return null;
  }
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return Math.round(Number(trimmed));
  }
  const tokens = trimmed.match(/(\d+(?:\.\d+)?)\s*([dwmy])/g);
  if (tokens === null || tokens.length === 0) {
    return null;
  }
  if (tokens.join("").replace(/\s+/g, "") !== trimmed.replace(/\s+/g, "")) {
    return null;
  }
  let total = 0;
  for (const token of tokens) {
    const match = /^(\d+(?:\.\d+)?)\s*([dwmy])$/.exec(token);
    if (match === null) {
      return null;
    }
    const [, amount, unit] = match;
    const daysPerUnit = unit === undefined ? undefined : UNIT_DAYS[unit];
    if (amount === undefined || daysPerUnit === undefined) {
      return null;
    }
    total += Number(amount) * daysPerUnit;
  }
  if (!Number.isFinite(total)) {
    return null;
  }
  return Math.round(total);
}

/** Short human status such as "due today", "overdue by 5 days", "not due for 2 weeks". */
export function formatRelativeDue(daysUntilDue: number): string {
  if (daysUntilDue === 0) {
    return "due today";
  }
  const prefix = daysUntilDue > 0 ? "not due for" : "overdue by";
  return `${prefix} ${formatSpan(Math.abs(daysUntilDue))}`;
}

function formatSpan(days: number): string {
  if (days < 7) {
    return quantity(days, "day");
  }
  if (days < 30) {
    return quantity(days / 7, "week");
  }
  if (days < 365) {
    return quantity(days / 30, "month");
  }
  return quantity(days / 365, "year");
}

function quantity(value: number, unit: string): string {
  const rounded = Math.round(value * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${text} ${unit}${rounded === 1 ? "" : "s"}`;
}

/** Numeric year, month, and day of an ISO study-day label. */
export function isoParts(isoDate: string): [number, number, number] {
  const [year, month, day] = isoDate.split("-").map(Number);
  return [year ?? 0, month ?? 1, day ?? 1];
}

/** Add calendar days to an ISO study-day label, without timezone conversion. */
export function addDaysToDate(isoDate: string, days: number): string {
  const [year, month, day] = isoParts(isoDate);
  const value = new Date(Date.UTC(year, month - 1, day + days));
  return value.toISOString().slice(0, 10);
}

/** Whole calendar days from one ISO study-day label to another. */
export function daysBetweenDates(start: string, end: string): number {
  const [startYear, startMonth, startDay] = isoParts(start);
  const [endYear, endMonth, endDay] = isoParts(end);
  return Math.round(
    (Date.UTC(endYear, endMonth - 1, endDay) -
      Date.UTC(startYear, startMonth - 1, startDay)) /
      86_400_000,
  );
}

/**
 * The server-computed study-day today, derived from a browser or session row:
 * `dueDay - daysUntilDue`. This is label arithmetic, not a timezone rule.
 */
export function todayDayForCards(cards: RescheduleCard[]): string {
  const first = cards[0];
  if (first === undefined) {
    return new Date().toISOString().slice(0, 10);
  }
  return addDaysToDate(first.dueDay, -first.daysUntilDue);
}

export function classifyReschedule(
  daysUntilDue: number,
  targetOffset: number,
): RescheduleOutcome {
  if (targetOffset > daysUntilDue) {
    return "postponed";
  }
  if (targetOffset < daysUntilDue) {
    return "advanced";
  }
  return "unchanged";
}

/**
 * Spread cards evenly across an inclusive range.
 *
 * Tier a first gets the earliest days; ties fall back to the earlier due
 * day and then card id for determinism. The first card lands on the range
 * start, the last on the range end, and the rest are spaced between them.
 */
export function spreadTargets(
  cards: RescheduleCard[],
  startOffset: number,
  rangeDays: number,
): Map<string, number> {
  const days = Math.max(1, Math.trunc(rangeDays));
  const ordered = [...cards].sort((left, right) => {
    if (left.importanceTier !== right.importanceTier) {
      return (
        IMPORTANCE_RANK[right.importanceTier] -
        IMPORTANCE_RANK[left.importanceTier]
      );
    }
    if (left.dueDay !== right.dueDay) {
      return left.dueDay < right.dueDay ? -1 : 1;
    }
    return left.cardId < right.cardId ? -1 : left.cardId > right.cardId ? 1 : 0;
  });
  const targets = new Map<string, number>();
  ordered.forEach((card, index) => {
    const offset =
      ordered.length === 1
        ? 0
        : Math.round((index * (days - 1)) / (ordered.length - 1));
    targets.set(card.cardId, startOffset + offset);
  });
  return targets;
}

export function buildRescheduleChanges(
  cards: RescheduleCard[],
  todayDay: string,
  config: RescheduleConfig,
): RescheduleChange[] {
  const eligible = cards.filter((card) => card.state !== 0);
  if (eligible.length === 0) {
    return [];
  }
  if (config.mode === "one-day") {
    const offset =
      config.source === "days"
        ? config.days
        : daysBetweenDates(todayDay, config.date);
    const body: RescheduleBody =
      config.source === "days" ? { days: config.days } : { date: config.date };
    return eligible.map((card) => ({
      cardId: card.cardId,
      body,
      predicted: classifyReschedule(card.daysUntilDue, offset),
    }));
  }
  const startOffset =
    config.source === "days"
      ? config.startDays
      : daysBetweenDates(todayDay, config.startDate);
  const targets = spreadTargets(eligible, startOffset, config.rangeDays);
  return eligible.map((card) => {
    const offset = targets.get(card.cardId) ?? startOffset;
    const body: RescheduleBody =
      config.source === "days"
        ? { days: offset }
        : { date: addDaysToDate(todayDay, offset) };
    return {
      cardId: card.cardId,
      body,
      predicted: classifyReschedule(card.daysUntilDue, offset),
    };
  });
}

export function summarizeChanges(
  changes: RescheduleChange[],
): Record<RescheduleOutcome, number> {
  const summary: Record<RescheduleOutcome, number> = {
    postponed: 0,
    advanced: 0,
    unchanged: 0,
  };
  for (const change of changes) {
    summary[change.predicted] += 1;
  }
  return summary;
}
