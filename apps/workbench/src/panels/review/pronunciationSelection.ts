/**
 * DOM helpers for speaking card text in Review.
 *
 * Selection is always resolved against rendered text inside one card side;
 * links, form controls, and media elements keep their native behaviour.
 */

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
  "[data-pronunciation-ignore]",
].join(",");

export interface CardSelection {
  text: string;
  rect: DOMRect;
}

export function isIgnoredPronunciationTarget(
  target: EventTarget | null,
): boolean {
  return (
    target instanceof Element && target.closest(IGNORED_SELECTOR) !== null
  );
}

/** The selected text when it lives inside exactly one card side. */
export function cardSelection(
  root: HTMLElement,
): CardSelection | null {
  const doc = root.ownerDocument;
  const selection = doc.getSelection();
  if (
    selection === null ||
    selection.isCollapsed ||
    selection.rangeCount === 0
  ) {
    return null;
  }
  const range = selection.getRangeAt(0);
  const ancestor = range.commonAncestorContainer;
  const element =
    ancestor.nodeType === Node.ELEMENT_NODE
      ? (ancestor as Element)
      : ancestor.parentElement;
  if (element === null || !root.contains(element)) {
    return null;
  }
  const side = element.closest("[data-card-side]");
  if (side === null || !root.contains(side)) {
    return null;
  }
  if (element.closest(IGNORED_SELECTOR) !== null) {
    return null;
  }
  const text = selection.toString().trim();
  if (text.length === 0) {
    return null;
  }
  return { text, rect: range.getBoundingClientRect() };
}

/** The word under a pointer, resolved from the rendered text node. */
export function wordAtPoint(
  root: HTMLElement,
  clientX: number,
  clientY: number,
): string | null {
  const doc = root.ownerDocument;
  const point = caretRange(doc, clientX, clientY);
  if (point === null) {
    return null;
  }
  const node = point.startContainer;
  if (node.nodeType !== Node.TEXT_NODE) {
    return null;
  }
  const element = node.parentElement;
  if (
    element === null ||
    !root.contains(element) ||
    element.closest("[data-card-side]") === null ||
    element.closest(IGNORED_SELECTOR) !== null
  ) {
    return null;
  }
  const content = (node as Text).data;
  const offset = point.startOffset;
  const segmenter = new Intl.Segmenter(undefined, {
    granularity: "word",
  });
  for (const segment of segmenter.segment(content)) {
    const end = segment.index + segment.segment.length;
    if (offset < segment.index || offset > end) {
      continue;
    }
    const word = segment.segment.trim();
    if (word.length > 0 && /[\p{L}\p{N}]/u.test(word)) {
      return word;
    }
    return null;
  }
  return null;
}

function caretRange(
  doc: Document,
  x: number,
  y: number,
): Range | null {
  if (typeof doc.caretRangeFromPoint === "function") {
    return doc.caretRangeFromPoint(x, y);
  }
  const position = doc.caretPositionFromPoint?.(x, y);
  if (!position) {
    return null;
  }
  const range = doc.createRange();
  range.setStart(position.offsetNode, position.offset);
  range.collapse(true);
  return range;
}
