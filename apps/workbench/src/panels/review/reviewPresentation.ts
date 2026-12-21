/**
 * Review presentation modes are session-only UI state.
 *
 * Focus fills the app window with the Review pane; Theater keeps the pane
 * inside a floating window. Neither mode touches the Dockview layout, the
 * card, the queue, or the session. The shell store can hand the active mode to
 * the Overview summary and back without passing through Normal.
 */
import type {
  StudyPresentation,
  StudyPresentationMode,
} from "../../shell/studyPresentation";

export type ReviewPresentation = StudyPresentation;

/** The two modes a shortcut or header button can request. */
export type ReviewPresentationMode = StudyPresentationMode;

/** Pressing the active mode's key returns to normal; the other mode switches. */
export function togglePresentation(
  current: ReviewPresentation,
  mode: ReviewPresentationMode,
): ReviewPresentation {
  return current === mode ? "normal" : mode;
}
