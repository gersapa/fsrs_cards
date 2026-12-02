/**
 * Navigation model for the Review panel's summary/card hierarchy.
 *
 * The panel shows a summary first, then the card. Escape on the question side
 * returns to the summary; Escape on the answer side returns to the question
 * side; Escape after a grade returns to the summary without cancelling the
 * grade. Escape on the summary or over an overlay does nothing.
 */

export type ReviewView = "summary" | "card";

export type ReviewEscapeAction = "summary" | "cancel" | "none" | "exit-peek";

export interface EscapeContext {
  /** A menu, dialog, or floating window is open and owns Escape. */
  overlayOpen: boolean;
  /** A grade is written and waiting on Next card; Escape leaves it for the summary. */
  paused: boolean;
  /** The answer side is showing. */
  revealed: boolean;
  /** An earlier graded card is on screen; Escape returns to the live card. */
  peeking?: boolean;
}

/**
 * What Escape does in the current view. A read-only past card goes back to the
 * current card first. The question side goes back to the pre-flight summary;
 * the answer side cancels the repetition and returns to the question side; the
 * graded pause leaves the written grade alone and goes back to the summary.
 * Overlays and the summary keep the key.
 */
export function escapeActionFor(
  view: ReviewView,
  context: EscapeContext,
): ReviewEscapeAction {
  if (view !== "card" || context.overlayOpen) {
    return "none";
  }
  if (context.peeking) {
    return "exit-peek";
  }
  if (context.paused) {
    return "summary";
  }
  return context.revealed ? "cancel" : "summary";
}

/** The view to render: the summary wins, then the card. */
export function reviewViewFor(options: { summaryOpen: boolean }): ReviewView {
  return options.summaryOpen ? "summary" : "card";
}

/**
 * The summary is shown on mount and whenever the panel becomes the active
 * pane. Data reloads while it is already active do not re-show it.
 */
export function shouldShowSummaryOnActivation(
  wasActive: boolean,
  active: boolean,
): boolean {
  return active && !wasActive;
}
