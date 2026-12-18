/**
 * Review keyboard shortcut resolution.
 *
 * Alt+B buries the current card on every face of a repetition: the question
 * side, the answer side, and the graded Next-card pause. Alt+C (or
 * Ctrl/Cmd+Alt+C) copies the whole card. The panel owns both actions; this
 * model only decides whether a key event is the chord and whether the focused
 * target keeps the key.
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

export type ReviewHistoryShortcut = "older" | "newer";

export interface ReviewHistoryShortcutInput {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  altGraph?: boolean;
  target?: Element | null;
  /** An earlier graded card is on screen. */
  peeking: boolean;
  /** The live card's answer side is showing. */
  revealed: boolean;
  /** A grade is waiting on the Next card pause. */
  paused: boolean;
  ratingKeys: Record<number, string>;
}

/**
 * ArrowLeft walks older and ArrowRight walks newer; right from the newest past
 * card returns to the live card. An arrow configured as a rating key keeps its
 * rating meaning on the live answer side, mirroring the E/O/T precedence.
 */
export function resolveReviewHistoryShortcut(
  input: ReviewHistoryShortcutInput,
): ReviewHistoryShortcut | null {
  if (input.repeat || input.isComposing || input.altGraph) {
    return null;
  }
  if (
    input.altKey ||
    input.ctrlKey ||
    input.metaKey ||
    input.shiftKey
  ) {
    return null;
  }
  const direction: ReviewHistoryShortcut | null =
    input.key === "ArrowLeft"
      ? "older"
      : input.key === "ArrowRight"
        ? "newer"
        : null;
  if (direction === null) {
    return null;
  }
  if (input.target?.closest(KEEPS_KEY) != null) {
    return null;
  }
  if (direction === "newer" && !input.peeking) {
    return null;
  }
  if (!input.peeking && input.revealed && !input.paused) {
    const key = input.key.toLowerCase();
    const taken = [1, 2, 3, 4].some(
      (rating) => (input.ratingKeys[rating] ?? "").toLowerCase() === key,
    );
    if (taken) {
      return null;
    }
  }
  return direction;
}

export interface ReviewCopyShortcutInput {
  key: string;
  /** Physical key, used when `key` is layout-specific (AltGr reports a character). */
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
  /** Reported by the event but intentionally not a rejection; see below. */
  altGraph?: boolean;
  /** The focused element, when the event has one. */
  target?: Element | null;
}

/** Targets that own the keyboard: typing, media playback, dialogs, and menus. */
const COPY_KEEPS_KEY =
  "input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='dialog'], [role='menu'], [role='menubar']";

/**
 * True when the event is Alt+C (or Ctrl/Cmd+Alt+C) and no focused surface
 * keeps the chord.
 *
 * Alt+C is the working chord: Windows/WebView2 consumes Ctrl+Alt+C before the
 * page sees it. Ctrl/Cmd+Alt+C stays accepted where the host delivers it.
 * AltGraph is deliberately not a rejection; the text-entry targets above are
 * excluded, so a real AltGr character still reaches the typed-answer input.
 * The physical key is the fallback because AltGr layouts report a character
 * instead of `c`.
 */
export function resolveReviewCopyShortcut(
  input: ReviewCopyShortcutInput,
): boolean {
  if (input.repeat || input.isComposing || input.defaultPrevented) {
    return false;
  }
  if (input.shiftKey || !input.altKey) {
    return false;
  }
  if (input.key.toLowerCase() !== "c" && input.code !== "KeyC") {
    return false;
  }
  return input.target?.closest(COPY_KEEPS_KEY) == null;
}

export type ReviewScrollTarget =
  | "top"
  | "bottom"
  | "page-up"
  | "page-down"
  | "line-up"
  | "line-down";

/** Targets that own the scroll keys: text entry, media, dialogs, menus, and tabs. */
const SCROLL_KEEPS_KEY =
  "input, textarea, select, audio, video, [contenteditable]:not([contenteditable='false']), [role='dialog'], [role='menu'], [role='menubar']";

export interface ReviewScrollShortcutInput {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  altGraph?: boolean;
  defaultPrevented?: boolean;
  /** The focused element, when the event has one. */
  target?: Element | null;
  /** An earlier graded card is on screen. */
  peeking?: boolean;
  /** The live card's answer side is showing. */
  revealed?: boolean;
  /** A grade is waiting on the Next card pause. */
  paused?: boolean;
  ratingKeys?: Record<number, string>;
}

/**
 * Home jumps to the top of the card on screen and End to its bottom; PageUp
 * and PageDown scroll it by a page, and ArrowUp/ArrowDown scroll it a line at
 * a time, repeated while the key is held. Typing and media surfaces keep the
 * keys for caret movement and playback, as do open dialogs and menus that
 * navigate their own items. An arrow configured as a rating key keeps its
 * rating meaning on the live answer side, mirroring the history arrows.
 */
export function resolveReviewScrollShortcut(
  input: ReviewScrollShortcutInput,
): ReviewScrollTarget | null {
  if (input.isComposing || input.altGraph || input.defaultPrevented) {
    return null;
  }
  if (input.altKey || input.ctrlKey || input.metaKey || input.shiftKey) {
    return null;
  }
  const target: ReviewScrollTarget | null =
    input.key === "Home"
      ? "top"
      : input.key === "End"
        ? "bottom"
        : input.key === "PageUp"
          ? "page-up"
          : input.key === "PageDown"
            ? "page-down"
            : input.key === "ArrowUp"
              ? "line-up"
              : input.key === "ArrowDown"
                ? "line-down"
                : null;
  if (target === null) {
    return null;
  }
  if (input.target?.closest(SCROLL_KEEPS_KEY) != null) {
    return null;
  }
  if (
    (target === "line-up" || target === "line-down") &&
    !input.peeking &&
    input.revealed &&
    !input.paused
  ) {
    const key = input.key.toLowerCase();
    const taken = [1, 2, 3, 4].some(
      (rating) => (input.ratingKeys?.[rating] ?? "").toLowerCase() === key,
    );
    if (taken) {
      return null;
    }
  }
  return target;
}
