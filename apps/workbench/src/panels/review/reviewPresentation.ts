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
 * Escape inside a presentation mode follows the same card hierarchy, but a
 * would-be Overview return becomes "leave the mode" so Focus/Theater back out
 * one step first. The next Escape leaves for the Overview.
 */
export function presentationEscapeActionFor(
  context: EscapeContext,
): PresentationEscapeAction {
  const action = escapeActionFor(context);
  return action === "overview" ? "exit-presentation" : action;
}
