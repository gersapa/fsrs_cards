/** Build a GitHub-style review heatmap from the Overview API day list. */

export interface HeatmapDayInput {
  day: string;
  count: number;
}

export interface HeatmapCell {
  day: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface HeatmapWeek {
  key: string;
  cells: Array<HeatmapCell | null>;
  /** Month abbreviation shown above this week, or null when unchanged. */
  monthLabel: string | null;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export const HEATMAP_SPAN_DAYS = 365;

export function parseDay(value: string): Date {
  const [year = 0, month = 1, day = 1] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function formatDay(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

/** Five buckets: empty plus four green levels, like the Review Heatmap. */
export function heatLevel(
  count: number,
  maxCount: number,
): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) {
    return 0;
  }
  if (maxCount <= 1) {
    return 4;
  }
  const ratio = count / maxCount;
  if (ratio <= 0.25) {
    return 1;
  }
  if (ratio <= 0.5) {
    return 2;
  }
  if (ratio <= 0.75) {
    return 3;
  }
  return 4;
}

/**
 * Lay the last year out in Sunday-first week columns. Cells outside the
 * requested span are null so month padding keeps the weekday rows aligned.
 */
export function buildHeatmapWeeks(
  days: readonly HeatmapDayInput[],
  today: string,
  maxCount: number,
  spanDays = HEATMAP_SPAN_DAYS,
): HeatmapWeek[] {
  const end = parseDay(today);
  const start = addDays(end, -(spanDays - 1));
  const counts = new Map(days.map((day) => [day.day, day.count]));
  const weeks: HeatmapWeek[] = [];
  let cursor = addDays(start, -start.getDay());
  let previousMonth: number | null = null;

  while (cursor <= end) {
    const cells: Array<HeatmapCell | null> = [];
    let firstInSpan: Date | null = null;
    for (let index = 0; index < 7; index += 1) {
      const date = addDays(cursor, index);
      if (date < start || date > end) {
        cells.push(null);
        continue;
      }
      if (firstInSpan === null) {
        firstInSpan = date;
      }
      const key = formatDay(date);
      const count = counts.get(key) ?? 0;
      cells.push({ day: key, count, level: heatLevel(count, maxCount) });
    }
    let monthLabel: string | null = null;
    if (firstInSpan !== null && firstInSpan.getMonth() !== previousMonth) {
      monthLabel = MONTHS[firstInSpan.getMonth()] ?? null;
      previousMonth = firstInSpan.getMonth();
    }
    weeks.push({ key: formatDay(cursor), cells, monthLabel });
    cursor = addDays(cursor, 7);
  }
  return weeks;
}
