/**
 * Review presentation modes are session-only UI state.
 *
 * Focus fills the app window with the existing Review pane; Theater keeps the
 * pane exactly where it is and darkens everything around it. Neither mode
 * touches the Dockview layout, the card, the queue, or the session.
 */
import {
  escapeActionFor,
  type EscapeContext,
  type ReviewEscapeAction,
  type ReviewView,
} from "./reviewNavigation";

export type ReviewPresentation = "normal" | "focus" | "theater";

/** The two modes a shortcut or header button can request. */
export type ReviewPresentationMode = Exclude<ReviewPresentation, "normal">;

export type PresentationEscapeAction =
  | ReviewEscapeAction
  | "exit-presentation";

/** Pressing the active mode's key returns to normal; the other mode switches. */
export function togglePresentation(
  current: ReviewPresentation,
  mode: ReviewPresentationMode,
): ReviewPresentation {
  return current === mode ? "normal" : mode;
}

/**
 * Escape inside a presentation mode follows the same card hierarchy as ADR
 * 0199, then uses the summary's otherwise-idle Escape to leave the mode.
 */
export function presentationEscapeActionFor(
  view: ReviewView,
  context: EscapeContext,
): PresentationEscapeAction {
  const action = escapeActionFor(view, context);
  if (
    action === "none" &&
    view === "summary" &&
    !context.overlayOpen &&
    !context.paused
  ) {
    return "exit-presentation";
  }
  return action;
}
