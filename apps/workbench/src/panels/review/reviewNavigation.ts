/**
 * Navigation model for the Review panel's summary/card hierarchy.
 *
 * The panel shows a summary first, then the card. Escape on the question side
 * returns to the summary; Escape on the answer side returns to the question
 * side. Escape on the summary, over an overlay, or after a grade does nothing.
 */

export type ReviewView = "summary" | "card";

export type ReviewEscapeAction = "summary" | "cancel" | "none";

export interface EscapeContext {
  /** A menu, dialog, or floating window is open and owns Escape. */
  overlayOpen: boolean;
  /** A grade is written and waiting on Next card; Escape must not restart it. */
  paused: boolean;
  /** The answer side is showing. */
  revealed: boolean;
}

/**
 * What Escape does in the current view. The question side goes back to the
 * pre-flight summary; the answer side cancels the repetition and returns to the
 * question side. Overlays and the graded pause keep the key.
 */
export function escapeActionFor(
  view: ReviewView,
  context: EscapeContext,
): ReviewEscapeAction {
  if (view !== "card" || context.overlayOpen || context.paused) {
    return "none";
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
