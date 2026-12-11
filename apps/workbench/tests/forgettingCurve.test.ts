import { describe, expect, it } from "vitest";
import type { ForgettingCurveOut } from "@fsrs-cards/api-client";

import {
  adaptiveCurveRange,
  buildCurveGeometry,
  curveAriaLabel,
  curveCaption,
  curveRangeLabel,
  curveTargetOffset,
  curveTooltipRows,
  curveYMin,
  formatCurveElapsed,
  formatCurveTick,
  nearestCurvePoint,
} from "../src/shell/forgettingCurve";

const DAY = 86_400;

function curve(): ForgettingCurveOut {
  return {
    card_id: "card-1",
    range: "all",
    mode: "first",
    now: "2026-12-10T12:00:00Z",
    domain_start: "2026-12-01T00:00:00Z",
    domain_end: "2026-12-11T00:00:00Z",
    forecast_end: "2026-12-11T00:00:00Z",
    due: "2026-12-10T18:00:00Z",
    points: [
      {
        at: "2026-12-01T00:00:00Z",
        retrievability: 1,
        stability: 5,
        difficulty: 5,
        elapsed_seconds: 0,
        segment: 0,
        phase: "past",
        utc_offset_minutes: 0,
      },
      {
        at: "2026-12-05T00:00:00Z",
        retrievability: 0.8,
        stability: 5,
        difficulty: 5,
        elapsed_seconds: 4 * DAY,
        segment: 0,
        phase: "past",
        utc_offset_minutes: 0,
      },
      {
        at: "2026-12-05T00:00:00Z",
        retrievability: 1,
        stability: 8,
        difficulty: 6,
        elapsed_seconds: 0,
        segment: 1,
        phase: "past",
        utc_offset_minutes: 0,
      },
      {
        at: "2026-12-10T12:00:00Z",
        retrievability: 0.9,
        stability: 8,
        difficulty: 6,
        elapsed_seconds: 5.5 * DAY,
        segment: 1,
        phase: "past",
        utc_offset_minutes: 0,
      },
      {
        at: "2026-12-11T00:00:00Z",
        retrievability: 0.85,
        stability: 8,
        difficulty: 6,
        elapsed_seconds: 6 * DAY,
        segment: 1,
        phase: "future",
        utc_offset_minutes: 0,
      },
    ],
    reviews: [
      {
        sequence: 0,
        review_time: "2026-12-01T00:00:00Z",
        rating: 3,
        retrievability_before: null,
        stability_after: 5,
        difficulty_after: 5,
        utc_offset_minutes: 0,
      },
      {
        sequence: 1,
        review_time: "2026-12-05T00:00:00Z",
        rating: 3,
        retrievability_before: 0.8,
        stability_after: 8,
        difficulty_after: 6,
        utc_offset_minutes: 0,
      },
    ],
    truncated: false,
  };
}

describe("adaptiveCurveRange", () => {
  it("follows the card age thresholds", () => {
    const now = Date.parse("2026-12-10T00:00:00Z");
    expect(adaptiveCurveRange("2026-12-04T00:00:00Z", now)).toBe("week");
    expect(adaptiveCurveRange("2026-12-02T00:00:00Z", now)).toBe("month");
    expect(adaptiveCurveRange("2026-11-01T00:00:00Z", now)).toBe("year");
    expect(adaptiveCurveRange("2025-01-01T00:00:00Z", now)).toBe("all");
    expect(adaptiveCurveRange(null, now)).toBe("all");
  });
});

describe("range labels", () => {
  it("switches between first and last wording", () => {
    expect(curveRangeLabel("week", "first")).toBe("First week");
    expect(curveRangeLabel("week", "last")).toBe("Last week");
    expect(curveRangeLabel("all", "last")).toBe("All time");
    expect(curveCaption("month", "last")).toBe("Last month ending now");
    expect(curveCaption("month", "first")).toBe(
      "First month since the first review",
    );
    expect(curveCaption("all", "first")).toBe("All time");
  });
});

describe("geometry", () => {
  it("keeps Anki's y floor and target offset", () => {
    expect(curveYMin(curve().points)).toBe(76);
    expect(curveTargetOffset(76, 0.9)).toBeCloseTo(0.5833, 3);
    expect(curveTargetOffset(76, null)).toBeNull();
  });

  it("splits runs at now and draws review spikes", () => {
    const geometry = buildCurveGeometry(curve(), 0.9, 600, 220);
    expect(geometry.empty).toBe(false);
    expect(geometry.runs).toHaveLength(3);
    const future = geometry.runs.filter((run) => run.phase === "future");
    expect(future).toHaveLength(1);
    expect(future[0]!.coords).toHaveLength(2);
    expect(future[0]!.coords[0]).toEqual(
      geometry.runs.find((run) => run.phase === "past" && run.segment === 1)!
        .coords.at(-1),
    );

    expect(geometry.spikes).toHaveLength(1);
    expect(geometry.spikes[0]!.y0).toBeGreaterThan(geometry.spikes[0]!.y1);
    expect(geometry.targetY).not.toBeNull();
    expect(geometry.dueX).not.toBeNull();
    expect(geometry.nowX).not.toBeNull();
  });

  it("collapses y-axis levels that round to the same label", () => {
    const flat = curve();
    flat.points = flat.points.map((point) => ({
      ...point,
      retrievability: 1,
    }));

    const geometry = buildCurveGeometry(flat, 0.9, 600, 220);
    const labels = geometry.yTicks.map((tick) => tick.label);

    expect(labels.length).toBeGreaterThan(0);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("finds the nearest point and prefers the later sample on a tie", () => {
    const points = curve().points;
    const tie = nearestCurvePoint(points, Date.parse("2026-12-05T01:00:00Z"));
    expect(tie?.segment).toBe(1);
    expect(tie?.retrievability).toBe(1);
    const later = nearestCurvePoint(points, Date.parse("2026-12-11T00:00:00Z"));
    expect(later?.phase).toBe("future");
  });
});

describe("formatting", () => {
  it("formats elapsed time at every scale", () => {
    expect(formatCurveElapsed(30)).toBe("30s");
    expect(formatCurveElapsed(90)).toBe("1.5m");
    expect(formatCurveElapsed(5_400)).toBe("1.5h");
    expect(formatCurveElapsed(15.75 * DAY)).toBe("15.75 days");
  });

  it("labels ticks by span", () => {
    expect(
      formatCurveTick("2026-12-05T00:00:00Z", 0, 6 * DAY * 1_000),
    ).toBe("12.05");
    expect(
      formatCurveTick("2026-12-05T00:00:00Z", 0, 200 * DAY * 1_000),
    ).toBe("Dec 2026");
    expect(
      formatCurveTick("2026-12-05T00:00:00Z", 0, 900 * DAY * 1_000),
    ).toBe("2026");
    expect(
      formatCurveTick("2026-12-05T06:30:00Z", 0, DAY * 1_000),
    ).toBe("06:30");
  });

  it("includes difficulty in the tooltip rows", () => {
    const rows = curveTooltipRows(curve().points[3]!);
    expect(rows.map((row) => row.label)).toEqual([
      "Date",
      "Elapsed",
      "Retrievability",
      "Stability",
      "Difficulty",
    ]);
    expect(rows[0]!.value).toBe("2026.12.10 12:00:00");
    expect(rows[3]!.value).toBe("8.00 days");
    expect(rows[4]!.value).toBe("6.00");
  });

  it("describes the chart for assistive technology", () => {
    expect(curveAriaLabel(curve(), 0.9)).toContain("2 reviews");
    expect(curveAriaLabel(curve(), 0.9)).toContain("desired retention 90%");
  });
});
