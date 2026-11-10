/** Pure model helpers behind the read-only Simulation panel. */

import type {
  SimulationForecastOut,
  SimulationForecastRequest,
  SimulationRetentionOut,
  SimulationRetentionRequest,
} from "@fsrs-cards/api-client";

export type SimulationEngine = "schedule" | "upstream";
export type SimulationRatings = "good" | "profile";

export interface SimulationControls {
  horizonDays: number;
  ratings: SimulationRatings;
  engine: SimulationEngine;
  seed: number;
  replicates: number;
  deckId: string | null;
  query: string;
}

export const DEFAULT_SIMULATION_CONTROLS: SimulationControls = {
  horizonDays: 30,
  ratings: "good",
  engine: "schedule",
  seed: 42,
  replicates: 1,
  deckId: null,
  query: "",
};

export const SIMULATION_HORIZONS = [7, 30, 90, 180, 365] as const;
export const DEFAULT_RETENTIONS = [0.8, 0.85, 0.9, 0.95] as const;
export const DEFAULT_DAILY_BUDGET_MINUTES = 30;

export function forecastSignature(controls: SimulationControls): string {
  return JSON.stringify([
    controls.horizonDays,
    controls.ratings,
    controls.engine,
    controls.seed,
    controls.replicates,
    controls.deckId,
    controls.query.trim(),
  ]);
}

export function buildForecastRequest(
  controls: SimulationControls,
): SimulationForecastRequest {
  return {
    horizon_days: controls.horizonDays,
    ratings: controls.ratings,
    method: controls.engine,
    seed: controls.seed,
    replicates: controls.ratings === "profile" ? controls.replicates : 1,
    deck_id: controls.deckId,
    query: controls.query.trim(),
  };
}

export function buildRetentionRequest(
  controls: SimulationControls,
  retentions: readonly number[],
  dailyBudgetMinutes: number,
): SimulationRetentionRequest {
  return {
    retentions: [...retentions],
    horizon_days: controls.horizonDays,
    ratings: controls.ratings,
    seed: controls.seed,
    replicates: controls.ratings === "profile" ? controls.replicates : 1,
    deck_id: controls.deckId,
    query: controls.query.trim(),
    max_seconds_per_day: Math.max(1, dailyBudgetMinutes) * 60,
  };
}

export interface ForecastChart {
  labels: string[];
  labelEvery: number;
  newValues: number[];
  learningValues: number[];
  reviewValues: number[];
  staticDue: number[] | null;
  maxValue: number;
}

export function forecastChart(forecast: SimulationForecastOut): ForecastChart {
  const days = forecast.days;
  const labels = days.map((day) => day.date);
  const staticDue = days.some((day) => day.static_due !== null)
    ? days.map((day) => day.static_due ?? 0)
    : null;
  const maxValue = Math.max(
    1,
    ...days.map((day) => day.total_reviews),
    ...(staticDue ?? [0]),
  );
  return {
    labels,
    labelEvery: Math.max(1, Math.ceil(days.length / 12)),
    newValues: days.map((day) => day.new_introduced),
    learningValues: days.map((day) => day.learning_reviews),
    reviewValues: days.map((day) => day.review_reviews),
    staticDue,
    maxValue,
  };
}

export interface ForecastSummary {
  totalReviews: number;
  meanPerDay: number;
  peakPerDay: number;
  totalSeconds: number;
  overloadedDays: number;
  truncated: boolean;
  backlogAtEnd: number;
  pendingNewAtEnd: number;
}

export function summarizeForecast(
  forecast: SimulationForecastOut,
): ForecastSummary {
  return {
    totalReviews: forecast.total_reviews,
    meanPerDay: forecast.mean_reviews_per_day,
    peakPerDay: forecast.peak_reviews_per_day,
    totalSeconds: forecast.total_seconds,
    overloadedDays: forecast.overloaded_days.length,
    truncated: forecast.truncated,
    backlogAtEnd: forecast.backlog_at_end,
    pendingNewAtEnd: forecast.pending_new_at_end,
  };
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return "0m";
  }
  if (seconds < 60) {
    return `${Math.round(seconds)}s`;
  }
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder === 0 ? `${hours}h` : `${hours}h ${remainder}m`;
}

export function formatRetention(retention: number): string {
  return `${Math.round(retention * 100)}%`;
}

export function hasFeasibleRetention(result: SimulationRetentionOut): boolean {
  return result.points.some((point) => point.feasible);
}

export function retentionChartLabels(
  result: SimulationRetentionOut,
): string[] {
  return result.points.map((point) => formatRetention(point.retention));
}
