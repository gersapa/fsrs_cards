import type { CardStatsOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  buildReviewStats,
  formatCorrectPercentage,
  formatStabilityDays,
} from "../src/panels/review/reviewStats";

const preview = {
  retrievability: 0.8106,
  effective_desired_retention: 0.9,
  retention_source: "preset",
};

const reviewedCard = {
  state: 2,
  due: "2026-12-19T09:00:00Z",
  reps: 6,
  lapses: 0,
  stability: 10.2,
  difficulty: 4.25,
};

function stats(overrides: Partial<CardStatsOut> = {}): CardStatsOut {
  return {
    review_state_count: 5,
    correct_review_count: 5,
    postponement_count: 0,
    measured_count: 9,
    fastest_duration_ms: 0,
    slowest_duration_ms: 14_000,
    average_duration_ms: 4_220,
    total_duration_ms: 38_000,
    scheduled_interval_seconds: 864_000,
    ...overrides,
  };
}

describe("Review stats model", () => {
  it("renders a reviewed card", () => {
    const view = buildReviewStats(reviewedCard, preview, stats());

    expect(view.retrievabilityValue).toBe("81.06");
    expect(view.retrievabilityUnit).toBe("%");
    expect(view.stability).toBe("10.2 d");
    expect(view.difficulty).toBe("4.3");
    expect(view.desiredRetention).toBe("90% (preset)");
    expect(view.interval).toBe("10 days");
    expect(view.reviews).toBe("5");
    expect(view.lapses).toBe("0");
    expect(view.reps).toBe("6");
    expect(view.postponed).toBe("0");
    expect(view.correct).toBe("100%");
    expect(view.average).toBe("4.2s");
    expect(view.fastest).toBe("0.0s");
    expect(view.slowest).toBe("14.0s");
    expect(view.total).toBe("38.0s");
    expect(view.measuredNote).toBe("Average over 9 measured attempts.");
  });

  it("uses dashes for a new card instead of zeroes", () => {
    const view = buildReviewStats(
      {
        state: 0,
        due: "2026-12-09T09:00:00Z",
        reps: 0,
        lapses: 0,
        stability: null,
        difficulty: null,
      },
      { ...preview, retrievability: 0 },
      stats({
        review_state_count: 0,
        correct_review_count: 0,
        measured_count: 0,
        fastest_duration_ms: null,
        slowest_duration_ms: null,
        average_duration_ms: null,
        total_duration_ms: 0,
        scheduled_interval_seconds: null,
      }),
    );

    expect(view.retrievabilityValue).toBe("—");
    expect(view.retrievabilityUnit).toBe("");
    expect(view.stability).toBe("—");
    expect(view.difficulty).toBe("—");
    expect(view.due).toBe("New");
    expect(view.interval).toBe("—");
    expect(view.reviews).toBe("0");
    expect(view.correct).toBe("—");
    expect(view.average).toBe("—");
    expect(view.fastest).toBe("—");
    expect(view.slowest).toBe("—");
    expect(view.total).toBe("—");
    expect(view.measuredNote).toBe("No measured attempts.");
  });

  it("keeps a measured zero distinct from missing data", () => {
    const view = buildReviewStats(
      reviewedCard,
      preview,
      stats({
        measured_count: 1,
        fastest_duration_ms: 0,
        slowest_duration_ms: 0,
        average_duration_ms: 0,
        total_duration_ms: 0,
      }),
    );

    expect(view.fastest).toBe("0.0s");
    expect(view.slowest).toBe("0.0s");
    expect(view.average).toBe("0.0s");
    expect(view.total).toBe("0.0s");
  });

  it("shows missing stats as dashes without hiding card counts", () => {
    const view = buildReviewStats(
      { ...reviewedCard, reps: 6, lapses: 1 },
      preview,
      null,
    );

    expect(view.reviews).toBe("—");
    expect(view.postponed).toBe("—");
    expect(view.interval).toBe("—");
    expect(view.correct).toBe("—");
    expect(view.reps).toBe("6");
    expect(view.lapses).toBe("1");
  });

  it("rounds the correct percentage and separates reviews from reps", () => {
    const view = buildReviewStats(
      { ...reviewedCard, reps: 9 },
      preview,
      stats({ review_state_count: 3, correct_review_count: 2 }),
    );

    expect(view.reviews).toBe("3");
    expect(view.reps).toBe("9");
    expect(view.correct).toBe("67%");
  });

  it("formats stability and correct percentages at their boundaries", () => {
    expect(formatStabilityDays(null)).toBe("—");
    expect(formatStabilityDays(10)).toBe("10 d");
    expect(formatStabilityDays(30.4)).toBe("1 mo");
    expect(formatStabilityDays(365)).toBe("1 y");
    expect(formatCorrectPercentage(0, 0)).toBe("—");
    expect(formatCorrectPercentage(1, 3)).toBe("33%");
  });
});
