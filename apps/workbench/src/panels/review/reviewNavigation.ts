/**
 * Navigation model for the Review panel's summary/card hierarchy.
 *
 * The panel shows a summary first, then the card. Escape on an unrated card
 * cancels the repetition and returns to its question side; Escape on the
 * summary, over an overlay, or after a grade does nothing.
 */

export type ReviewView = "summary" | "card";

export interface EscapeContext {
  /** A menu, dialog, or floating window is open and owns Escape. */
  overlayOpen: boolean;
  /** A grade is written and waiting on Next card; Escape must not restart it. */
  paused: boolean;
}

/** Whether Escape cancels the current, unrated repetition. */
export function shouldCancelRepetition(
  view: ReviewView,
  context: EscapeContext,
): boolean {
  return view === "card" && !context.overlayOpen && !context.paused;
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
