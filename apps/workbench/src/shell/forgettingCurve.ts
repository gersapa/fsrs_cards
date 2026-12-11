/**
 * Pure presentation model for the Review history forgetting curve.
 *
 * The backend samples the curve through `fsrs_core`; this module only turns
 * those points into scales, runs, tick labels, and tooltip text. It contains
 * no FSRS math and is unit-tested without a DOM.
 */

import type {
  CurveMode,
  CurveRange,
  ForgettingCurveOut,
  ForgettingCurvePointOut,
  ForgettingCurveReviewOut,
} from "@fsrs-cards/api-client";

import {
  formatHistoryMemory,
  formatHistoryRetrievability,
  historyDateTimeParts,
} from "./reviewHistory";

export type CurvePhase = ForgettingCurvePointOut["phase"];

const DAY_MS = 86_400_000;
const MONTH_NAMES = [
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

export interface CurveTooltipRow {
  label: string;
  value: string;
}

export interface CurveRun {
  segment: number;
  phase: CurvePhase;
  coords: Array<[number, number]>;
}

export interface CurveSpike {
  x: number;
  y0: number;
  y1: number;
}

export interface CurveTick {
  position: number;
  label: string;
}

export interface CurveGeometry {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  yMin: number;
  yTicks: CurveTick[];
  xTicks: CurveTick[];
  runs: CurveRun[];
  spikes: CurveSpike[];
  targetY: number | null;
  dueX: number | null;
  nowX: number | null;
  empty: boolean;
  x: (atMs: number) => number;
  y: (percent: number) => number;
}

/**
 * Anki adapts the initial range to the card's age: a card younger than a week
 * opens on First week, then Month, Year, and finally All time.
 */
export function adaptiveCurveRange(
  firstReviewAt: string | null | undefined,
  nowMs: number,
): CurveRange {
  if (!firstReviewAt) {
    return "all";
  }
  const firstMs = Date.parse(firstReviewAt);
  if (!Number.isFinite(firstMs)) {
    return "all";
  }
  const spanDays = Math.max(0, nowMs - firstMs) / DAY_MS;
  if (spanDays <= 7) {
    return "week";
  }
  if (spanDays <= 30) {
    return "month";
  }
  if (spanDays <= 365) {
    return "year";
  }
  return "all";
}

export function curveRangeLabel(range: CurveRange, mode: CurveMode): string {
  const prefix = mode === "last" ? "Last" : "First";
  switch (range) {
    case "week":
      return `${prefix} week`;
    case "month":
      return `${prefix} month`;
    case "year":
      return `${prefix} year`;
    default:
      return "All time";
  }
}

export function curveCaption(range: CurveRange, mode: CurveMode): string {
  if (range === "all") {
    return "All time";
  }
  return mode === "last"
    ? `${curveRangeLabel(range, mode)} ending now`
    : `${curveRangeLabel(range, mode)} since the first review`;
}

/**
 * Anki keeps the last 20% of the curve's minimum in view, so a low dip does not
 * flatten the scale. The result is a percentage floor from 0 to 100.
 */
export function curveYMin(points: ForgettingCurvePointOut[]): number {
  if (points.length === 0) {
    return 0;
  }
  const minPercent = Math.min(
    ...points.map((point) => point.retrievability * 100),
  );
  return Math.max(0, 100 - 1.2 * (100 - minPercent));
}

/** Where the target color sits along a bottom-to-top gradient, 0..1. */
export function curveTargetOffset(
  yMin: number,
  retention: number | null,
): number | null {
  if (retention === null || !Number.isFinite(retention)) {
    return null;
  }
  const span = 100 - yMin;
  if (span <= 0) {
    return null;
  }
  return Math.min(1, Math.max(0, (retention * 100 - yMin) / span));
}

export function formatCurveElapsed(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return "—";
  }
  if (seconds < 60) {
    return `${Math.round(seconds)}s`;
  }
  if (seconds < 3_600) {
    return `${(seconds / 60).toFixed(1)}m`;
  }
  if (seconds < DAY_MS / 1_000) {
    return `${(seconds / 3_600).toFixed(1)}h`;
  }
  return `${(seconds / (DAY_MS / 1_000)).toFixed(2)} days`;
}

export function formatCurveStability(days: number): string {
  return Number.isFinite(days) ? `${days.toFixed(2)} days` : "—";
}

export function formatCurveTick(
  at: string,
  utcOffsetMinutes: number,
  spanMs: number,
): string {
  const parsed = Date.parse(at);
  if (!Number.isFinite(parsed)) {
    return "";
  }
  const shifted = new Date(parsed + utcOffsetMinutes * 60_000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hours = String(shifted.getUTCHours()).padStart(2, "0");
  const minutes = String(shifted.getUTCMinutes()).padStart(2, "0");
  if (spanMs > 730 * DAY_MS) {
    return String(year);
  }
  if (spanMs > 90 * DAY_MS) {
    return `${MONTH_NAMES[month - 1]} ${year}`;
  }
  if (spanMs > 2 * DAY_MS) {
    return `${String(month).padStart(2, "0")}.${String(day).padStart(2, "0")}`;
  }
  return `${hours}:${minutes}`;
}

export function formatCurveDate(
  at: string,
  utcOffsetMinutes: number,
): string {
  const parts = historyDateTimeParts(at, utcOffsetMinutes);
  return parts === null ? at : `${parts.date} ${parts.time}`;
}

export function curveTooltipRows(
  point: ForgettingCurvePointOut,
): CurveTooltipRow[] {
  return [
    { label: "Date", value: formatCurveDate(point.at, point.utc_offset_minutes) },
    { label: "Elapsed", value: formatCurveElapsed(point.elapsed_seconds) },
    {
      label: "Retrievability",
      value: formatHistoryRetrievability(point.retrievability),
    },
    { label: "Stability", value: formatCurveStability(point.stability) },
    { label: "Difficulty", value: formatHistoryMemory(point.difficulty) },
  ];
}

export function curveAriaLabel(
  curve: ForgettingCurveOut,
  retention: number | null,
): string {
  const parts: string[] = ["Forgetting curve"];
  if (curve.domain_start && curve.domain_end) {
    const offset = curve.points[0]?.utc_offset_minutes ?? 0;
    parts.push(
      `from ${formatCurveDate(curve.domain_start, offset)} to ${formatCurveDate(
        curve.domain_end,
        offset,
      )}`,
    );
  }
  if (curve.reviews.length > 0) {
    parts.push(
      `${curve.reviews.length} ${curve.reviews.length === 1 ? "review" : "reviews"}`,
    );
  }
  if (retention !== null && Number.isFinite(retention)) {
    parts.push(`desired retention ${Math.round(retention * 100)}%`);
  }
  return `${parts.join(", ")}.`;
}

/** The point nearest a hovered instant; ties prefer the later sample. */
export function nearestCurvePoint(
  points: ForgettingCurvePointOut[],
  atMs: number,
): ForgettingCurvePointOut | null {
  if (points.length === 0) {
    return null;
  }
  let low = 0;
  let high = points.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (Date.parse(points[middle]!.at) < atMs) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  const later = points[low]!;
  const earlier = points[Math.max(0, low - 1)]!;
  const laterDistance = Math.abs(Date.parse(later.at) - atMs);
  const earlierDistance = Math.abs(Date.parse(earlier.at) - atMs);
  return earlierDistance < laterDistance ? earlier : later;
}

function groupRuns(
  points: ForgettingCurvePointOut[],
  x: (atMs: number) => number,
  y: (percent: number) => number,
): CurveRun[] {
  const bySegment = new Map<number, ForgettingCurvePointOut[]>();
  for (const point of points) {
    const list = bySegment.get(point.segment) ?? [];
    list.push(point);
    bySegment.set(point.segment, list);
  }
  const runs: CurveRun[] = [];
  for (const [segment, segmentPoints] of bySegment) {
    let phase = segmentPoints[0]!.phase;
    let current: ForgettingCurvePointOut[] = [];
    const flush = () => {
      if (current.length > 0) {
        runs.push({
          segment,
          phase,
          coords: current.map((point) => [
            x(Date.parse(point.at)),
            y(point.retrievability * 100),
          ]),
        });
      }
    };
    for (const point of segmentPoints) {
      if (point.phase !== phase) {
        flush();
        const last = current[current.length - 1];
        current = last ? [last] : [];
        phase = point.phase;
      }
      current.push(point);
    }
    flush();
  }
  return runs;
}

function spikeLines(
  reviews: ForgettingCurveReviewOut[],
  domainStartMs: number,
  domainEndMs: number,
  x: (atMs: number) => number,
  y: (percent: number) => number,
): CurveSpike[] {
  return reviews
    .filter((review) => {
      const at = Date.parse(review.review_time);
      return (
        review.retrievability_before !== null &&
        at >= domainStartMs &&
        at <= domainEndMs
      );
    })
    .map((review) => ({
      x: x(Date.parse(review.review_time)),
      y0: y((review.retrievability_before ?? 0) * 100),
      y1: y(100),
    }));
}

export function buildCurveGeometry(
  curve: ForgettingCurveOut,
  retention: number | null,
  width = 600,
  height = 220,
): CurveGeometry {
  const left = 42;
  const right = width - 16;
  const top = 14;
  const bottom = height - 30;
  const startMs = curve.domain_start ? Date.parse(curve.domain_start) : NaN;
  const endMs = curve.domain_end ? Date.parse(curve.domain_end) : NaN;
  const spanMs =
    Number.isFinite(startMs) && Number.isFinite(endMs) ? endMs - startMs : 0;
  const empty = curve.points.length === 0 || !Number.isFinite(startMs);

  const x = (atMs: number) => {
    if (!Number.isFinite(startMs) || spanMs <= 0) {
      return (left + right) / 2;
    }
    return left + ((atMs - startMs) / spanMs) * (right - left);
  };
  const yMin = Math.min(99, curveYMin(curve.points));
  const y = (percent: number) => {
    const span = 100 - yMin;
    if (span <= 0) {
      return top;
    }
    return bottom - ((percent - yMin) / span) * (bottom - top);
  };

  const yTicks = empty
    ? []
    : (() => {
        const ticks: CurveTick[] = [];
        const seenPercents = new Set<number>();
        for (const fraction of [0, 25, 50, 75, 100]) {
          const percent = Math.round(yMin + (fraction * (100 - yMin)) / 100);
          // A near-100% floor rounds every level to the same label; keep one.
          if (seenPercents.has(percent)) {
            continue;
          }
          seenPercents.add(percent);
          ticks.push({ position: y(percent), label: `${percent}%` });
        }
        return ticks;
      })();
  const offset = curve.points[0]?.utc_offset_minutes ?? 0;
  const xTicks = empty
    ? []
    : spanMs <= 0
      ? [
          {
            position: (left + right) / 2,
            label: formatCurveTick(curve.domain_start!, offset, 0),
          },
        ]
      : Array.from({ length: 5 }, (_value, index) => {
          const atMs = startMs + (spanMs * index) / 4;
          return {
            position: x(atMs),
            label: formatCurveTick(new Date(atMs).toISOString(), offset, spanMs),
          };
        });

  const targetPercent =
    retention === null || !Number.isFinite(retention)
      ? null
      : Math.min(100, Math.max(yMin, retention * 100));
  const dueMs = curve.due ? Date.parse(curve.due) : NaN;
  const nowMs = Date.parse(curve.now);

  return {
    width,
    height,
    left,
    right,
    top,
    bottom,
    yMin,
    yTicks,
    xTicks,
    runs: empty ? [] : groupRuns(curve.points, x, y),
    spikes: empty
      ? []
      : spikeLines(curve.reviews, startMs, endMs, x, y),
    targetY: targetPercent === null ? null : y(targetPercent),
    dueX:
      Number.isFinite(dueMs) && dueMs >= startMs && dueMs <= endMs
        ? x(dueMs)
        : null,
    nowX:
      Number.isFinite(nowMs) && nowMs >= startMs && nowMs <= endMs
        ? x(nowMs)
        : null,
    empty,
    x,
    y,
  };
}
