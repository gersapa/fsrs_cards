import type {
  SimulationForecastOut,
  SimulationRetentionOut,
} from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  buildForecastRequest,
  buildRetentionRequest,
  DEFAULT_SIMULATION_CONTROLS,
  forecastChart,
  forecastSignature,
  formatDuration,
  hasFeasibleRetention,
  summarizeForecast,
  type SimulationControls,
} from "../src/panels/simulation/simulationModel";

function forecast(): SimulationForecastOut {
  return {
    method: "schedule",
    card_count: 3,
    horizon_days: 3,
    days: [
      {
        date: "2026-06-01",
        new_introduced: 2,
        learning_reviews: 1,
        review_reviews: 3,
        total_reviews: 4,
        estimated_seconds: 60,
        overdue_reviews: 0,
        overloaded: false,
        static_due: 5,
      },
      {
        date: "2026-06-02",
        new_introduced: 0,
        learning_reviews: 2,
        review_reviews: 1,
        total_reviews: 3,
        estimated_seconds: 45,
        overdue_reviews: 1,
        overloaded: true,
        static_due: 2,
      },
      {
        date: "2026-06-03",
        new_introduced: 1,
        learning_reviews: 0,
        review_reviews: 0,
        total_reviews: 1,
        estimated_seconds: 15,
        overdue_reviews: 0,
        overloaded: false,
        static_due: null,
      },
    ],
    total_reviews: 8,
    mean_reviews_per_day: 8 / 3,
    peak_reviews_per_day: 4,
    total_seconds: 120,
    overloaded_days: ["2026-06-02"],
    truncated: false,
    backlog_at_end: 0,
    pending_new_at_end: 0,
    schedule_length_days: 3,
    measured_retention: null,
    assumptions: {
      method: "schedule",
      ratings: "good",
      seed: 42,
      replicates: 1,
      review_hour_local: 4,
      fuzzing: false,
      daily_limits: true,
      new_card_order: "created_at_then_id",
      timezone_aware: true,
      upstream_ignores_limits: false,
      notes: [],
    },
  };
}

function retention(): SimulationRetentionOut {
  return {
    horizon_days: 90,
    points: [
      {
        retention: 0.8,
        mean_reviews_per_day: 10,
        peak_reviews_per_day: 20,
        total_reviews: 900,
        total_seconds: 1800,
        feasible: true,
      },
      {
        retention: 0.9,
        mean_reviews_per_day: 16,
        peak_reviews_per_day: 30,
        total_reviews: 1440,
        total_seconds: 3000,
        feasible: false,
      },
    ],
    recommended: {
      retention: 0.8,
      method: "grid",
      feasible: true,
      official_optimum: null,
      notes: [],
    },
    official_optimum: null,
  };
}

const controls: SimulationControls = {
  ...DEFAULT_SIMULATION_CONTROLS,
  horizonDays: 30,
  ratings: "profile",
  engine: "upstream",
  seed: 7,
  replicates: 2,
  deckId: "deck-1",
  query: "  tag:biology  ",
};

describe("simulationModel", () => {
  it("builds forecast and retention requests from controls", () => {
    expect(buildForecastRequest(controls)).toEqual({
      horizon_days: 30,
      ratings: "profile",
      method: "upstream",
      seed: 7,
      replicates: 2,
      deck_id: "deck-1",
      query: "tag:biology",
    });
    expect(
      buildForecastRequest({
        ...DEFAULT_SIMULATION_CONTROLS,
        ratings: "good",
        replicates: 5,
      }).replicates,
    ).toBe(1);
    expect(buildRetentionRequest(controls, [0.8, 0.9], 30)).toEqual({
      retentions: [0.8, 0.9],
      horizon_days: 30,
      ratings: "profile",
      seed: 7,
      replicates: 2,
      deck_id: "deck-1",
      query: "tag:biology",
      max_seconds_per_day: 1800,
    });
  });

  it("changes the signature when any scope control changes", () => {
    const base = forecastSignature(DEFAULT_SIMULATION_CONTROLS);
    expect(
      forecastSignature({ ...DEFAULT_SIMULATION_CONTROLS, horizonDays: 90 }),
    ).not.toBe(base);
    expect(
      forecastSignature({ ...DEFAULT_SIMULATION_CONTROLS, query: " tag:x " }),
    ).toBe(forecastSignature({ ...DEFAULT_SIMULATION_CONTROLS, query: "tag:x" }));
  });

  it("builds chart series, labels, and the static overlay", () => {
    const chart = forecastChart(forecast());
    expect(chart.labels).toEqual([
      "2026-06-01",
      "2026-06-02",
      "2026-06-03",
    ]);
    expect(chart.newValues).toEqual([2, 0, 1]);
    expect(chart.learningValues).toEqual([1, 2, 0]);
    expect(chart.reviewValues).toEqual([3, 1, 0]);
    expect(chart.staticDue).toEqual([5, 2, 0]);
    expect(chart.maxValue).toBe(5);
    expect(chart.labelEvery).toBe(1);
  });

  it("omits the static overlay when every day is null", () => {
    const value = forecast();
    value.days = value.days.map((day) => ({ ...day, static_due: null }));
    expect(forecastChart(value).staticDue).toBeNull();
  });

  it("summarizes totals and truncation", () => {
    expect(summarizeForecast(forecast())).toEqual({
      totalReviews: 8,
      meanPerDay: 8 / 3,
      peakPerDay: 4,
      totalSeconds: 120,
      overloadedDays: 1,
      truncated: false,
      backlogAtEnd: 0,
      pendingNewAtEnd: 0,
    });
  });

  it("formats durations", () => {
    expect(formatDuration(0)).toBe("0m");
    expect(formatDuration(45)).toBe("45s");
    expect(formatDuration(90)).toBe("2m");
    expect(formatDuration(3600)).toBe("1h");
    expect(formatDuration(3900)).toBe("1h 5m");
  });

  it("finds whether any retention point is feasible", () => {
    expect(hasFeasibleRetention(retention())).toBe(true);
    const infeasible = retention();
    infeasible.points = infeasible.points.map((point) => ({
      ...point,
      feasible: false,
    }));
    expect(hasFeasibleRetention(infeasible)).toBe(false);
  });
});
