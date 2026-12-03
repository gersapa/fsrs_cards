import type { StepsStatsOut } from "@fsrs-cards/api-client";

import {
  KEEP_STEPS_BLANK_MESSAGE,
  MINIMUM_DATA_MESSAGE,
  NO_RELEARNING_STEPS_MESSAGE,
} from "./fsrsStatsText";

type Learning = StepsStatsOut["learning"];
type Relearning = StepsStatsOut["relearning"];

/** The add-on's table duration format. */
export function formatDelaySeconds(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) {
    return "N/A";
  }
  if (seconds < 60) {
    return `${Math.round(seconds)}s`;
  }
  if (seconds < 3600) {
    return `${(seconds / 60).toFixed(2)}m`;
  }
  if (seconds < 86400) {
    return `${(seconds / 3600).toFixed(2)}h`;
  }
  return `${(seconds / 86400).toFixed(2)}d`;
}

/** The add-on's recommendation duration format (rounded hours, then minutes). */
export function formatStepSeconds(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) {
    return "";
  }
  const hours = Math.round(seconds / 3600);
  const minutes = Math.round(seconds / 60);
  if (hours > 5) {
    return `${hours}h`;
  }
  if (minutes > 5) {
    return `${minutes}m`;
  }
  return `${Math.round(seconds)}s`;
}

export function formatPercent(value: number | null): string {
  return value === null || !Number.isFinite(value)
    ? "N/A"
    : `${(value * 100).toFixed(2)}%`;
}

export function formatHours(seconds: number): string {
  return `${(seconds / 3600).toFixed(1)} hours`;
}

export function formatCardsPerHour(value: number | null): string {
  return value === null || !Number.isFinite(value)
    ? "N/A"
    : `${value.toFixed(1)} cards/hour`;
}

export function formatLearningSteps(learning: Learning): string {
  if (learning.status === "insufficient") {
    return MINIMUM_DATA_MESSAGE;
  }
  if (learning.status === "blank") {
    return KEEP_STEPS_BLANK_MESSAGE;
  }
  return learning.steps_seconds.map((step) => formatStepSeconds(step)).join(" ");
}

export function formatRelearningStep(relearning: Relearning): string {
  if (relearning.status === "insufficient") {
    return MINIMUM_DATA_MESSAGE;
  }
  if (relearning.status === "not_needed") {
    return NO_RELEARNING_STEPS_MESSAGE;
  }
  return formatStepSeconds(relearning.step_seconds);
}
