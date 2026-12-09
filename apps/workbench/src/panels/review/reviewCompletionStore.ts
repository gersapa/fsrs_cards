/**
 * The set that just completed.
 *
 * The workbench keeps one central pane: leaving Review for the Overview can
 * close and later recreate the Review pane with a new id. The completion screen
 * must survive that round trip, so the finished set lives in one shell slot.
 * Only one set can complete at a time; a new study clears it.
 */

import type { SessionStateOut } from "@fsrs-cards/api-client";

let lastCompleted: SessionStateOut | null = null;

export function readReviewCompletion(): SessionStateOut | null {
  return lastCompleted;
}

export function writeReviewCompletion(state: SessionStateOut | null): void {
  lastCompleted = state;
}

/** Test helper: forget the completed set. */
export function resetReviewCompletions(): void {
  lastCompleted = null;
}
