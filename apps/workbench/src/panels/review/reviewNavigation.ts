/**
 * Navigation model for the Review panel's summary/card hierarchy.
 *
 * The panel shows a summary first, then the card. Escape walks one level up;
 * it never leaves the card once the answer is showing, and an open menu/dialog
 * fully owns the key.
 */

export type ReviewView = "summary" | "card";

export interface EscapeContext {
  /** The answer side is showing; Escape must not discard it. */
  revealed: boolean;
  /** A menu, dialog, or floating window is open and owns Escape. */
  overlayOpen: boolean;
}

/** Where Escape goes from the current view; the same view means "not handled". */
export function nextEscapeTarget(
  view: ReviewView,
  context: EscapeContext,
): ReviewView {
  if (context.overlayOpen || context.revealed) {
    return view;
  }
  return view === "card" ? "summary" : "summary";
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
