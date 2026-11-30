/**
 * Review keyboard shortcut resolution.
 *
 * Alt+B buries the current card on every face of a repetition: the question
 * side, the answer side, and the graded Next-card pause. The panel owns the
 * action; this model only decides whether a key event is the bury chord and
 * whether the focused target keeps the key.
 */

export interface ReviewBuryShortcutInput {
  key: string;
  /** Physical key, used when `key` is layout-specific (macOS Option+B is "∫"). */
  code?: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  /** An IME composition keeps every key. */
  isComposing?: boolean;
  /** AltGr reports Ctrl+Alt on many layouts. */
  altGraph?: boolean;
  /** The focused element, when the event has one. */
  target?: Element | null;
}

/** Targets that own the keyboard: typing, media playback, dialogs, and menus. */
const KEEPS_KEY =
  "input, textarea, select, audio, video, [contenteditable='true'], [role='dialog'], [role='menu']";

/** True when the event is Alt+B and no focused surface keeps the chord. */
export function resolveReviewBuryShortcut(
  input: ReviewBuryShortcutInput,
): boolean {
  if (input.repeat || input.isComposing || input.altGraph) {
    return false;
  }
  if (
    !input.altKey ||
    input.ctrlKey ||
    input.metaKey ||
    input.shiftKey
  ) {
    return false;
  }
  if (input.key.toLowerCase() !== "b" && input.code !== "KeyB") {
    return false;
  }
  return input.target?.closest(KEEPS_KEY) == null;
}
