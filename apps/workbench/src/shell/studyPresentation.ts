/**
 * Session-only Focus/Theater presentation for the study panels.
 *
 * Only one panel owns the presentation at a time. Review and the Overview
 * summary can hand the mode to each other without passing through Normal, so
 * pausing on the summary keeps the Focus surface or Theater window alive.
 * Nothing is written to the layout, profile storage, the backend, or the
 * session; a reload starts from Normal.
 */
import { useCallback, useSyncExternalStore } from "react";

export type StudyPresentation = "normal" | "focus" | "theater";

/** The two modes a shortcut, button, or handoff can request. */
export type StudyPresentationMode = Exclude<StudyPresentation, "normal">;

interface PresentationState {
  panelId: string;
  mode: StudyPresentationMode;
}

let state: PresentationState | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeStudyPresentation(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The mode this panel owns, or "normal" for every other panel. */
export function readStudyPresentationMode(panelId: string): StudyPresentation {
  return state?.panelId === panelId ? state.mode : "normal";
}

/** Remember a panel's mode; "normal" clears the owner. */
export function rememberStudyPresentationMode(
  panelId: string,
  mode: StudyPresentation,
): void {
  if (mode === "normal") {
    if (state?.panelId !== panelId) {
      return;
    }
    state = null;
    emit();
    return;
  }
  if (state?.panelId === panelId && state.mode === mode) {
    return;
  }
  state = { panelId, mode };
  emit();
}

/**
 * Move the active presentation to the study panel taking over. A request from
 * a panel that no longer owns the mode (or after the user already left it) is
 * ignored, leaving the target in Normal.
 */
export function handOffStudyPresentation(
  toPanelId: string,
  mode: StudyPresentationMode,
): void {
  if (state === null || state.mode !== mode) {
    return;
  }
  if (state.panelId === toPanelId) {
    return;
  }
  state = { panelId: toPanelId, mode };
  emit();
}

/** Test helper: forget the current owner and mode. */
export function resetStudyPresentation(): void {
  if (state === null) {
    return;
  }
  state = null;
  emit();
}

/**
 * The panel's effective mode and setter. An inactive panel always renders
 * normally; its mode comes back when it is active again.
 */
export function useStudyPresentation(
  panelId: string,
  active: boolean | undefined,
): [
  StudyPresentation,
  (next: StudyPresentation | ((current: StudyPresentation) => StudyPresentation)) => void,
] {
  const stored = useSyncExternalStore<StudyPresentation>(
    subscribeStudyPresentation,
    () => readStudyPresentationMode(panelId),
    () => "normal",
  );
  const setMode = useCallback(
    (
      next: StudyPresentation | ((current: StudyPresentation) => StudyPresentation),
    ) => {
      const current = readStudyPresentationMode(panelId);
      const mode = typeof next === "function" ? next(current) : next;
      rememberStudyPresentationMode(panelId, mode);
    },
    [panelId],
  );
  return [active === true ? stored : "normal", setMode];
}
