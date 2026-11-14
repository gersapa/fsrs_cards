/**
 * Navigation model for the Review panel's summary/gate/card hierarchy.
 *
 * The panel shows a summary first, then an optional Next card gate, then the
 * card. Escape walks one level up; it never leaves the card once the answer is
 * showing, and an open menu/dialog fully owns the key.
 */

export type ReviewView = "summary" | "gate" | "card";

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
  if (view === "card") {
    return "gate";
  }
  return view === "gate" ? "summary" : "summary";
}

/** The view to render: the summary wins, then the gate, then the card. */
export function reviewViewFor(options: {
  summaryOpen: boolean;
  gateActive: boolean;
}): ReviewView {
  if (options.summaryOpen) {
    return "summary";
  }
  return options.gateActive ? "gate" : "card";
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
