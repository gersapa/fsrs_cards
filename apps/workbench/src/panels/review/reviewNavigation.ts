/**
 * Navigation model for the Review panel's card hierarchy.
 *
 * Review no longer has a pre-flight summary. The answer side cancels back to
 * the question side; the question side abandons the repetition and leaves for
 * the Overview; a grade waiting on Next card applies its held queue and leaves
 * for the Overview as well. Escape over an overlay or a past card is handled
 * first.
 */

export type ReviewEscapeAction =
  | "none"
  | "cancel"
  | "exit-peek"
  | "exit-guest"
  | "overview";

export interface EscapeContext {
  /** A menu, dialog, or floating window is open and owns Escape. */
  overlayOpen: boolean;
  /** A grade is written and waiting on Next card. */
  paused: boolean;
  /** The answer side is showing. */
  revealed: boolean;
  /** A guest review batch is running over the held live card. */
  guest?: boolean;
  /** An earlier graded card is on screen; Escape returns to the live card. */
  peeking?: boolean;
}

/**
 * What Escape does in the current view. A past card goes back to the current
 * card first; then a guest batch finishes; the answer side cancels the
 * repetition and returns to the question side; the question side and the
 * graded pause leave for the Overview.
 */
export function escapeActionFor(
  context: EscapeContext,
): ReviewEscapeAction {
  if (context.overlayOpen) {
    return "none";
  }
  if (context.peeking) {
    return "exit-peek";
  }
  if (context.guest) {
    return "exit-guest";
  }
  if (context.paused) {
    return "overview";
  }
  return context.revealed ? "cancel" : "overview";
}
