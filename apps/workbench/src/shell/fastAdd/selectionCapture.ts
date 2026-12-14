/**
 * Selected study text for Quick Add.
 *
 * Only rendered text a learner reads is a capture source: Review card sides
 * already carry `data-card-side`, and the assistant marks its reply body with
 * `data-quick-note-selection`. Anything the user is typing in, links, buttons,
 * media, dialogs, and menus keep their native behavior.
 */

/** Marks a rendered reply body outside Review as a Quick Add capture source. */
export const QUICK_NOTE_SELECTION_ATTRIBUTE = "data-quick-note-selection";

const SOURCE_SELECTOR = `[data-card-side], [${QUICK_NOTE_SELECTION_ATTRIBUTE}]`;

const IGNORED_SELECTOR = [
  "a",
  "button",
  "input",
  "textarea",
  "select",
  "audio",
  "video",
  "img",
  "[contenteditable='true']",
  "[role='dialog']",
  "[role='menu']",
].join(",");

/** Long selections are cut at a word boundary; the dialog says so. */
export const MAX_SELECTION_LENGTH = 2000;

export interface QuickNoteText {
  text: string;
  truncated: boolean;
}

export interface QuickNoteSelection extends QuickNoteText {
  /** The selection's viewport rectangle, for placing a context menu. */
  rect: DOMRect;
}

const ZERO_WIDTH = /[​﻿]/g;
const NON_BREAKING_SPACE = / /g;
const TRAILING_LINE_SPACE = /[ \t]+$/u;
const LEADING_LINE_SPACE = /^[ \t]+/u;
const INLINE_SPACE_RUN = /[ \t]+/gu;

/**
 * Tidy rendered text without flattening its paragraph structure: template
 * indentation, non-breaking spaces, and long caption gaps become clean prose.
 */
export function normalizeQuickNoteSelection(raw: string): QuickNoteText {
  const normalized = raw
    .replace(/\r\n?/g, "\n")
    .replace(ZERO_WIDTH, "")
    .replace(NON_BREAKING_SPACE, " ")
    .split("\n")
    .map((line) =>
      line
        .replace(LEADING_LINE_SPACE, "")
        .replace(TRAILING_LINE_SPACE, "")
        .replace(INLINE_SPACE_RUN, " "),
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (normalized.length <= MAX_SELECTION_LENGTH) {
    return { text: normalized, truncated: false };
  }
  const head = normalized.slice(0, MAX_SELECTION_LENGTH);
  const boundary = Math.max(head.lastIndexOf(" "), head.lastIndexOf("\n"));
  const text =
    boundary > MAX_SELECTION_LENGTH - 120
      ? head.slice(0, boundary)
      : head;
  return { text: text.trimEnd(), truncated: true };
}

/**
 * The current selection when it lives inside one readable source (and inside
 * `within`, when a caller wants one card side or one assistant reply).
 */
export function quickNoteSelectionFrom(
  doc: Document,
  within?: Element | null,
): QuickNoteSelection | null {
  const selection = doc.getSelection();
  if (
    selection === null ||
    selection.isCollapsed ||
    selection.rangeCount === 0
  ) {
    return null;
  }
  const range = selection.getRangeAt(0);
  if (within && !within.contains(range.commonAncestorContainer)) {
    return null;
  }
  const ancestor = range.commonAncestorContainer;
  const element =
    ancestor.nodeType === Node.ELEMENT_NODE
      ? (ancestor as Element)
      : ancestor.parentElement;
  if (element === null || element.closest(SOURCE_SELECTOR) === null) {
    return null;
  }
  if (element.closest(IGNORED_SELECTOR) !== null) {
    return null;
  }
  const prepared = normalizeQuickNoteSelection(selection.toString());
  if (prepared.text === "") {
    return null;
  }
  return { ...prepared, rect: range.getBoundingClientRect() };
}

/** The current selection from anywhere in a document's readable sources. */
export function quickNoteSelectionFromDocument(
  doc: Document,
): QuickNoteSelection | null {
  return quickNoteSelectionFrom(doc);
}
