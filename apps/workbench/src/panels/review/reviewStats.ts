import type { CardStatsOut } from "@fsrs-cards/api-client";

import {
  formatHistoryDuration,
  formatHistoryIntervalSeconds,
} from "../../shell/reviewHistory";

/** The card fields the stats sidebar reads. Keeps the model testable. */
export interface ReviewStatsCard {
  state: number;
  due: string;
  reps: number;
  lapses: number;
  stability: number | null;
  difficulty: number | null;
}

/** The preview fields the stats sidebar reads. */
export interface ReviewStatsPreview {
  retrievability: number;
  effective_desired_retention: number;
  retention_source: string;
}

export interface ReviewStatsView {
  retrievabilityValue: string;
  retrievabilityUnit: string;
  stability: string;
  difficulty: string;
  desiredRetention: string;
  due: string;
  interval: string;
  reviews: string;
  lapses: string;
  reps: string;
  postponed: string;
  correct: string;
  average: string;
  fastest: string;
  slowest: string;
  total: string;
  measuredNote: string;
}

function oneDecimal(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** FSRS stability, shortened to days, months, or years. */
export function formatStabilityDays(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "—";
  }
  if (value < 30) {
    return `${oneDecimal(value)} d`;
  }
  if (value < 365) {
    return `${oneDecimal(value / 30.4)} mo`;
  }
  return `${oneDecimal(value / 365)} y`;
}

export function formatDifficulty(value: number | null): string {
  return value === null || !Number.isFinite(value) ? "—" : oneDecimal(value);
}

export function formatDue(value: string, state: number): string {
  if (state === 0) {
    return "New";
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}

export function formatCorrectPercentage(
  correct: number,
  total: number,
): string {
  if (total <= 0) {
    return "—";
  }
  return `${Math.round((correct / total) * 100)}%`;
}

/**
 * Build the Review stats sidebar values. Missing data is always an em dash,
 * never a zero: a new card has no memory or performance values yet, and a
 * measured 0 ms review is still a real measurement.
 */
export function buildReviewStats(
  card: ReviewStatsCard,
  preview: ReviewStatsPreview | null,
  stats: CardStatsOut | null,
): ReviewStatsView {
  const reviewed = card.state !== 0;
  const retrievability =
    reviewed && preview !== null
      ? (preview.retrievability * 100).toFixed(2)
      : "—";
  const measured = stats !== null && stats.measured_count > 0;
  const measuredNote =
    stats !== null && stats.measured_count > 0
      ? `Average over ${stats.measured_count} measured attempt${
          stats.measured_count === 1 ? "" : "s"
        }.`
      : "No measured attempts.";

  return {
    retrievabilityValue: retrievability,
    retrievabilityUnit: retrievability === "—" ? "" : "%",
    stability: formatStabilityDays(card.stability),
    difficulty: formatDifficulty(card.difficulty),
    desiredRetention:
      preview === null
        ? "—"
        : `${Math.round(preview.effective_desired_retention * 100)}% (${preview.retention_source})`,
    due: formatDue(card.due, card.state),
    interval:
      stats === null
        ? "—"
        : formatHistoryIntervalSeconds(stats.scheduled_interval_seconds),
    reviews: stats === null ? "—" : String(stats.review_state_count),
    lapses: String(card.lapses),
    reps: String(card.reps),
    postponed: stats === null ? "—" : String(stats.postponement_count),
    correct:
      stats === null
        ? "—"
        : formatCorrectPercentage(
            stats.correct_review_count,
            stats.review_state_count,
          ),
    average: measured
      ? formatHistoryDuration(stats.average_duration_ms)
      : "—",
    fastest: measured
      ? formatHistoryDuration(stats.fastest_duration_ms)
      : "—",
    slowest: measured
      ? formatHistoryDuration(stats.slowest_duration_ms)
      : "—",
    total: measured ? formatHistoryDuration(stats.total_duration_ms) : "—",
    measuredNote,
  };
}
