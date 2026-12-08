/**
 * Session-only memory of each Review pane's presentation mode.
 *
 * Opening another pane from Review (the Notes editor, Browse, …) replaces the
 * Review panel in its group, so `ReviewPanel` unmounts. The mode lives here,
 * keyed by the stable `PanelInstance.id`, so returning to the same Review pane
 * restores Focus or Theater. Nothing is written to the layout, profile storage,
 * the backend, or the session, and a reload starts from Normal.
 */
import type { ReviewPresentation } from "./reviewPresentation";

const modes = new Map<string, ReviewPresentation>();

/** The mode this Review pane had, or "normal" for a pane never switched. */
export function readReviewPresentationMode(
  panelId: string,
): ReviewPresentation {
  return modes.get(panelId) ?? "normal";
}

/** Remember a pane's mode; "normal" clears the entry. */
export function rememberReviewPresentationMode(
  panelId: string,
  mode: ReviewPresentation,
): void {
  if (mode === "normal") {
    modes.delete(panelId);
    return;
  }
  modes.set(panelId, mode);
}

/** Test helper: forget every remembered mode. */
export function resetReviewPresentationSession(): void {
  modes.clear();
}
