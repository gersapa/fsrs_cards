/**
 * Empty and completed Review states.
 *
 * The pre-flight summary is gone, so Review shows either a short empty message
 * (nothing was due when it opened) or an end screen after the last card.
 */

import type { SessionStateOut } from "@fsrs-cards/api-client";

import type { AdHocReviewMode } from "../../shell/adHocReview";
import type { ReviewScope } from "../../shell/reviewScope";

export interface AdHocSummary {
  label: string;
  mode: AdHocReviewMode;
}

/** The message shown when the queue is empty and no card was graded this run. */
export function emptyReviewMessage(
  mode: "session" | "stream",
  state: SessionStateOut | null,
  deckScope: ReviewScope,
  adHoc?: AdHocSummary | null,
): string {
  if (adHoc) {
    if (adHoc.mode === "cram") {
      return "No cards in this Cram scope.";
    }
    if (adHoc.mode === "forced") {
      return "No cards match this forced review.";
    }
    return "Nothing is due in this scope. Try Forced review to include learning not reviewed today and all new cards.";
  }
  if (mode === "stream") {
    return deckScope.deckId
      ? `Nothing is due in ${deckScope.label}.`
      : "Nothing is due today.";
  }
  if (state) {
    return state.counts.remaining > 0
      ? `This session is ${state.session.status} with ${state.counts.remaining} planned cards.`
      : "No cards are left in this session.";
  }
  return "Nothing is due today.";
}

/**
 * True when the queue emptied after real work, so the end screen should show
 * instead of the empty-start message. Sessions count a completed set; the
 * sessionless stream and ad-hoc reviews count the grades in this run.
 */
export function reviewCompleted(
  mode: "session" | "stream",
  state: SessionStateOut | null,
  reviewedInRun: number,
): boolean {
  if (mode === "session") {
    return (
      state !== null &&
      state.counts.remaining === 0 &&
      state.counts.reviewed > 0
    );
  }
  return reviewedInRun > 0;
}
