/**
 * DOM side of the inline formatting toolbar: turn a rendered selection back
 * into a range in the Markdown source that produced it, and describe which
 * formats already cover the selection.
 *
 * CardMarkdown annotates every source-faithful text node with
 * `data-md-start` / `data-md-end` (see `sourceOffsets.ts`). Selections that
 * touch unannotated text, ignored elements, or more than one block are
 * rejected; the caller then keeps the formatting menu hidden.
 */

import {
  highlightColorFromClass,
  wordRangeInText,
  type HighlightColor,
  type InlineFormat,
  type InlineFormatState,
  type SourceRange,
} from "./inlineFormat";

export interface CardMarkdownFormatTarget {
  apply(format: InlineFormat, active: InlineFormatState): Promise<void> | void;
  /** Replace the selected source range with a literal symbol. */
  replace(text: string): Promise<void> | void;
}

/** A collapsed caret resolved inside rendered editable text. */
export interface CaretRect {
  left: number;
  top: number;
  height: number;
}

export interface CaretHistoryRestore {
  /** Restored rendered source content when the edit came from this view. */
  content: string | null;
  /** Restored caret offset in the rendered source, when known. */
  offset: number | null;
}

export interface CardMarkdownCaretTarget {
  /** Insert literal text at the source offset and save. */
  insert(text: string): boolean;
  /** Type printable text at the caret and save. */
  type?(text: string): boolean;
  /** Delete a rendered character range from the raw source and save. */
  delete(range: SourceRange, direction?: "backspace" | "delete"): boolean;
  /** Delete an adjacent rendered word range from the raw source and save. */
  deleteWord?(range: SourceRange): boolean;
  /** Undo the latest inline edit for this card/document, if any. */
  undo?(): CaretHistoryRestore | null;
  /** Redo the next inline edit for this card/document, if any. */
  redo?(): CaretHistoryRestore | null;
}

export interface CardMarkdownCaretRequest {
  /** Anchor for the symbol palette, just below the caret. */
  x: number;
  y: number;
  target: CardMarkdownCaretTarget;
}

export interface CardMarkdownSelectionMenuRequest {
  x: number;
  y: number;
  text: string;
  rect: DOMRect;
  active: InlineFormatState;
  /** Apply and save one format to the current selection. */
  apply: (format: InlineFormat) => Promise<void>;
  /** Replace the current selection with a literal symbol and save. */
  replace: (text: string) => Promise<void>;
}

export interface CardMarkdownFormatting {
  /**
   * Resolve a selection in this CardMarkdown's `content` to an editable
   * target, or return `null` to hide the formatting menu.
   */
  resolve(request: {
    content: string;
    start: number;
    end: number;
  }): CardMarkdownFormatTarget | null;
  /**
   * Optional composed context menu: right-clicking a formattable selection
   * offers the format controls alongside the surface's own selection actions.
   * Return `true` when the host opened its menu.
   */
  onSelectionContextMenu?(
    request: CardMarkdownSelectionMenuRequest,
  ): boolean;
  /**
   * Resolve a collapsed click position to an editable source offset.
   * Returns `null` when the click is outside source-faithful text.
   */
  resolveCaret?(request: {
    content: string;
    offset: number;
  }): CardMarkdownCaretTarget | null;
  /**
   * CSS z-index for the caret marker portal; defaults to the context-menu
   * layer when omitted.
   */
  caretLayerZIndex?: number;
  /**
   * Called when a right-click with a collapsed caret asks for its symbol
   * palette. Return `true` when the host opened the palette.
   */
  onCaretRequest?(request: CardMarkdownCaretRequest): boolean;
}

export interface ResolvedInlineSelection {
  /** Offsets in the annotated render source. */
  start: number;
  end: number;
  active: InlineFormatState;
  rect: DOMRect;
}

/** DOM text point behind a placed caret, kept for Backspace/Delete. */
export interface InlineCaretPoint {
  node: Text;
  offset: number;
}

export interface ResolvedInlineCaret {
  /** Offset in the annotated render source. */
  offset: number;
  rect: CaretRect;
  point: InlineCaretPoint;
}

export type InlineCaretDeletionDirection = "backspace" | "delete";

const IGNORED_SELECTOR = [
  "a",
  "button",
  "input",
  "textarea",
  "select",
  "option",
  "code",
  "pre",
  "img",
  "svg",
  "audio",
  "video",
  "iframe",
  ".katex",
  "[contenteditable='true']",
  "[data-inline-format-ignore]",
].join(", ");

const BLOCK_SELECTOR =
  "p, li, td, th, h1, h2, h3, h4, h5, h6, blockquote";

const HIGHLIGHT_SELECTOR =
  "mark, .hl-red, .hl-orange, .hl-yellow, .hl-green, .hl-blue";

function closestWithin(
  element: Element | null,
  selector: string,
  root: HTMLElement,
): Element | null {
  if (element === null) {
    return null;
  }
  const match = element.closest(selector);
  if (match === null || !root.contains(match)) {
    return null;
  }
  return match;
}

/** How much of `node` the DOM range selects, in character offsets. */
function selectedCharsInNode(
  doc: Document,
  node: Text,
  range: Range,
): { startChar: number; endChar: number } | null {
  if (node.data.length === 0) {
    return null;
  }
  let startChar: number;
  const startCmp = range.comparePoint(node, 0);
  if (startCmp === 1) {
    return null;
  }
  if (startCmp === 0) {
    startChar = 0;
  } else if (range.startContainer === node) {
    startChar = range.startOffset;
  } else {
    try {
      const probe = doc.createRange();
      probe.setStart(node, 0);
      probe.setEnd(range.startContainer, range.startOffset);
      startChar = probe.toString().length;
    } catch {
      return null;
    }
    if (startChar > node.data.length) {
      return null;
    }
  }

  let endChar: number;
  const endCmp = range.comparePoint(node, node.data.length);
  if (endCmp === -1) {
    return null;
  }
  if (endCmp === 0) {
    endChar = node.data.length;
  } else if (range.endContainer === node) {
    endChar = range.endOffset;
  } else {
    try {
      const probe = doc.createRange();
      probe.setStart(range.endContainer, range.endOffset);
      probe.setEnd(node, node.data.length);
      endChar = node.data.length - probe.toString().length;
    } catch {
      return null;
    }
  }

  if (endChar <= startChar) {
    return null;
  }
  return { startChar, endChar };
}

function activeFormatsForNodes(
  root: HTMLElement,
  nodes: readonly Text[],
): InlineFormatState {
  let bold = true;
  let italic = true;
  let underline = true;
  let strike = true;
  let superscript = true;
  let subscript = true;
  let highlight: HighlightColor | null = null;
  let highlightSeen = false;
  for (const node of nodes) {
    const parent = node.parentElement;
    if (parent === null) {
      bold = false;
      italic = false;
      underline = false;
      strike = false;
      superscript = false;
      subscript = false;
      continue;
    }
    if (closestWithin(parent, "b, strong", root) === null) {
      bold = false;
    }
    if (closestWithin(parent, "i, em", root) === null) {
      italic = false;
    }
    if (closestWithin(parent, "u", root) === null) {
      underline = false;
    }
    if (closestWithin(parent, "s, del, strike", root) === null) {
      strike = false;
    }
    if (closestWithin(parent, "sup", root) === null) {
      superscript = false;
    }
    if (closestWithin(parent, "sub", root) === null) {
      subscript = false;
    }
    let color: HighlightColor | null = null;
    const mark = closestWithin(parent, HIGHLIGHT_SELECTOR, root);
    if (mark !== null) {
      color = highlightColorFromClass(mark.getAttribute("class"));
    }
    if (!highlightSeen) {
      highlight = color;
      highlightSeen = true;
    } else if (highlight !== color) {
      highlight = null;
    }
  }
  return {
    bold,
    italic,
    underline,
    strike,
    superscript,
    subscript,
    highlight,
  };
}

/**
 * Clip a DOM selection to the part inside `root`. Chromium triple-click can
 * extend a paragraph selection past its container to the start of the next
 * text node elsewhere in the page; the shared ancestor then sits outside the
 * rendered Markdown root even though the selected line is inside it.
 */
export function clipRangeToRoot(
  root: HTMLElement,
  range: Range,
): Range | null {
  if (range.collapsed) {
    return null;
  }
  if (root.contains(range.commonAncestorContainer)) {
    return range;
  }
  if (!range.intersectsNode(root)) {
    return null;
  }
  const doc = root.ownerDocument;
  const rootStart = doc.createRange();
  rootStart.setStart(root, 0);
  rootStart.collapse(true);
  const rootEnd = doc.createRange();
  rootEnd.setStart(root, root.childNodes.length);
  rootEnd.collapse(true);
  const clipped = doc.createRange();
  if (range.compareBoundaryPoints(Range.START_TO_START, rootStart) < 0) {
    clipped.setStart(root, 0);
  } else {
    clipped.setStart(range.startContainer, range.startOffset);
  }
  if (range.compareBoundaryPoints(Range.END_TO_END, rootEnd) > 0) {
    clipped.setEnd(root, root.childNodes.length);
  } else {
    clipped.setEnd(range.endContainer, range.endOffset);
  }
  return clipped.collapsed ? null : clipped;
}

/**
 * Resolve a DOM selection to a source range in the annotated content, along
 * with the formats covering it and the rectangle to anchor the toolbar.
 */
export function resolveInlineSelection(
  root: HTMLElement,
  range: Range,
): ResolvedInlineSelection | null {
  if (range.collapsed || range.toString().trim() === "") {
    return null;
  }
  if (!root.contains(range.commonAncestorContainer)) {
    return null;
  }
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  const annotatedStarts: number[] = [];
  const annotatedEnds: number[] = [];
  let firstBlock: Element | null = null;

  let current = walker.nextNode();
  while (current !== null) {
    const node = current as Text;
    current = walker.nextNode();
    const chars = selectedCharsInNode(doc, node, range);
    if (chars === null) {
      continue;
    }
    const parent = node.parentElement;
    if (parent === null) {
      return null;
    }
    if (closestWithin(parent, IGNORED_SELECTOR, root) !== null) {
      return null;
    }
    const block = closestWithin(parent, BLOCK_SELECTOR, root);
    if (block === null) {
      return null;
    }
    if (firstBlock === null) {
      firstBlock = block;
    } else if (firstBlock !== block) {
      return null;
    }
    const host = closestWithin(parent, "[data-md-start][data-md-end]", root);
    if (host === null) {
      return null;
    }
    const startAttr = host.getAttribute("data-md-start");
    const endAttr = host.getAttribute("data-md-end");
    if (startAttr === null || endAttr === null) {
      return null;
    }
    const sourceStart = Number(startAttr);
    const sourceEnd = Number(endAttr);
    if (
      !Number.isInteger(sourceStart) ||
      !Number.isInteger(sourceEnd) ||
      sourceEnd - sourceStart !== node.data.length
    ) {
      return null;
    }
    nodes.push(node);
    annotatedStarts.push(sourceStart + chars.startChar);
    annotatedEnds.push(sourceStart + chars.endChar);
  }
  if (nodes.length === 0) {
    return null;
  }
  const start = annotatedStarts[0] ?? 0;
  const end = annotatedEnds[annotatedEnds.length - 1] ?? start;
  if (end <= start) {
    return null;
  }
  const active = activeFormatsForNodes(root, nodes);
  const rectCandidate = range.getBoundingClientRect();
  const rect =
    rectCandidate.width > 0 || rectCandidate.height > 0
      ? rectCandidate
      : (range.getClientRects()[0] ?? rectCandidate);
  return { start, end, active, rect };
}

/**
 * Whether a click landed on an interactive or non-text element that keeps its
 * own behavior (links, media, code, math, inputs).
 */
export function isInlineIgnoredTarget(
  target: EventTarget | null,
  root: HTMLElement,
): boolean {
  if (target === null || typeof target !== "object") {
    return false;
  }
  const element = target as Element;
  if (typeof element.closest !== "function" || !root.contains(element)) {
    return false;
  }
  return closestWithin(element, IGNORED_SELECTOR, root) !== null;
}

interface TextCaretPoint {
  node: Text;
  offset: number;
}

function textCaretAtPoint(
  doc: Document,
  x: number,
  y: number,
): TextCaretPoint | null {
  const probe = doc as Document & {
    caretPositionFromPoint?: (
      px: number,
      py: number,
    ) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (px: number, py: number) => Range | null;
  };
  let node: Node | null = null;
  let offset = -1;
  if (typeof probe.caretPositionFromPoint === "function") {
    const position = probe.caretPositionFromPoint(x, y);
    if (position !== null) {
      node = position.offsetNode;
      offset = position.offset;
    }
  }
  if (
    (node === null || offset < 0) &&
    typeof probe.caretRangeFromPoint === "function"
  ) {
    const range = probe.caretRangeFromPoint(x, y);
    if (range !== null) {
      node = range.startContainer;
      offset = range.startOffset;
    }
  }
  if (node === null || node.nodeType !== 3 || offset < 0) {
    return null;
  }
  return { node: node as Text, offset };
}

function caretRectFor(
  doc: Document,
  node: Text,
  offset: number,
  fallbackX: number,
  fallbackY: number,
): CaretRect {
  let left = fallbackX;
  let top = fallbackY;
  let height = 18;
  const length = node.data.length;
  if (length > 0) {
    const range = doc.createRange();
    try {
      if (offset < length) {
        range.setStart(node, offset);
        range.setEnd(node, offset + 1);
      } else {
        range.setStart(node, offset - 1);
        range.setEnd(node, offset);
      }
      const rect = range.getBoundingClientRect();
      if (rect.height > 0) {
        height = rect.height;
        top = rect.top;
        left = offset < length ? rect.left : rect.right;
      }
    } catch {
      // Fall back to the click point and a default line height.
    }
  }
  return { left, top, height };
}

/**
 * Resolve a collapsed click point inside an editable `CardMarkdown` to a
 * source offset in the annotated render source, plus a caret rectangle.
 */
export function resolveInlineCaret(
  root: HTMLElement,
  x: number,
  y: number,
): ResolvedInlineCaret | null {
  const doc = root.ownerDocument;
  const point = textCaretAtPoint(doc, x, y);
  if (point === null || !root.contains(point.node)) {
    return null;
  }
  const parent = point.node.parentElement;
  if (parent === null) {
    return null;
  }
  if (closestWithin(parent, IGNORED_SELECTOR, root) !== null) {
    return null;
  }
  if (closestWithin(parent, BLOCK_SELECTOR, root) === null) {
    return null;
  }
  const host = closestWithin(parent, "[data-md-start][data-md-end]", root);
  if (host === null) {
    return null;
  }
  const startAttr = host.getAttribute("data-md-start");
  const endAttr = host.getAttribute("data-md-end");
  if (startAttr === null || endAttr === null) {
    return null;
  }
  const sourceStart = Number(startAttr);
  const sourceEnd = Number(endAttr);
  if (
    !Number.isInteger(sourceStart) ||
    !Number.isInteger(sourceEnd) ||
    sourceEnd - sourceStart !== point.node.data.length
  ) {
    return null;
  }
  const offset = Math.max(
    0,
    Math.min(point.node.data.length, Math.trunc(point.offset)),
  );
  return {
    offset: sourceStart + offset,
    rect: caretRectFor(doc, point.node, offset, x, y),
    point: { node: point.node, offset },
  };
}

/** Resolve a rendered source offset back to a live DOM caret point. */
export function resolveInlineCaretAtOffset(
  root: HTMLElement,
  sourceOffset: number,
): ResolvedInlineCaret | null {
  if (!Number.isInteger(sourceOffset) || sourceOffset < 0) {
    return null;
  }
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let current = walker.nextNode();
  while (current !== null) {
    const node = current as Text;
    current = walker.nextNode();
    const parent = node.parentElement;
    if (parent === null) {
      continue;
    }
    if (closestWithin(parent, IGNORED_SELECTOR, root) !== null) {
      continue;
    }
    if (closestWithin(parent, BLOCK_SELECTOR, root) === null) {
      continue;
    }
    const host = closestWithin(parent, "[data-md-start][data-md-end]", root);
    if (host === null) {
      continue;
    }
    const startAttr = host.getAttribute("data-md-start");
    const endAttr = host.getAttribute("data-md-end");
    if (startAttr === null || endAttr === null) {
      continue;
    }
    const sourceStart = Number(startAttr);
    const sourceEnd = Number(endAttr);
    if (
      !Number.isInteger(sourceStart) ||
      !Number.isInteger(sourceEnd) ||
      sourceEnd - sourceStart !== node.data.length
    ) {
      continue;
    }
    if (sourceOffset < sourceStart || sourceOffset > sourceEnd) {
      continue;
    }
    const offset = sourceOffset - sourceStart;
    return {
      offset: sourceOffset,
      rect: caretRectFor(doc, node, offset, 0, 0),
      point: { node, offset },
    };
  }
  return null;
}

function annotatedRangeForSlice(
  root: HTMLElement,
  node: Text,
  startChar: number,
  endChar: number,
): SourceRange | null {
  const parent = node.parentElement;
  if (parent === null) {
    return null;
  }
  if (closestWithin(parent, IGNORED_SELECTOR, root) !== null) {
    return null;
  }
  const host = closestWithin(parent, "[data-md-start][data-md-end]", root);
  if (host === null) {
    return null;
  }
  const startAttr = host.getAttribute("data-md-start");
  const endAttr = host.getAttribute("data-md-end");
  if (startAttr === null || endAttr === null) {
    return null;
  }
  const sourceStart = Number(startAttr);
  const sourceEnd = Number(endAttr);
  if (
    !Number.isInteger(sourceStart) ||
    !Number.isInteger(sourceEnd) ||
    sourceEnd - sourceStart !== node.data.length ||
    startChar < 0 ||
    endChar > node.data.length ||
    startChar >= endChar
  ) {
    return null;
  }
  return { start: sourceStart + startChar, end: sourceStart + endChar };
}

function previousCodePointStart(data: string, offset: number): number {
  if (offset >= 2) {
    const unit = data.charCodeAt(offset - 1);
    const leading = data.charCodeAt(offset - 2);
    if (
      unit >= 0xdc00 &&
      unit <= 0xdfff &&
      leading >= 0xd800 &&
      leading <= 0xdbff
    ) {
      return offset - 2;
    }
  }
  return offset - 1;
}

function nextCodePointEnd(data: string, offset: number): number {
  const unit = data.charCodeAt(offset);
  if (unit >= 0xd800 && unit <= 0xdbff && offset + 1 < data.length) {
    const trailing = data.charCodeAt(offset + 1);
    if (trailing >= 0xdc00 && trailing <= 0xdfff) {
      return offset + 2;
    }
  }
  return offset + 1;
}

function adjacentTextNode(
  block: Element,
  node: Text,
  direction: InlineCaretDeletionDirection,
): Text | null {
  const doc = node.ownerDocument;
  const walker = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  walker.currentNode = node;
  let candidate =
    direction === "backspace" ? walker.previousNode() : walker.nextNode();
  while (candidate !== null) {
    const text = candidate as Text;
    if (text.data.length > 0) {
      return text;
    }
    candidate =
      direction === "backspace" ? walker.previousNode() : walker.nextNode();
  }
  return null;
}

/**
 * The source range of the rendered character adjacent to a caret in the
 * requested direction. Returns `null` at block edges or when the neighbor is
 * unannotated/ignored markup, so deletion never corrupts syntax.
 */
export function resolveInlineCaretDeletion(
  root: HTMLElement,
  point: InlineCaretPoint,
  direction: InlineCaretDeletionDirection,
): SourceRange | null {
  const node = point.node;
  if (!root.contains(node)) {
    return null;
  }
  const parent = node.parentElement;
  if (parent === null) {
    return null;
  }
  if (closestWithin(parent, IGNORED_SELECTOR, root) !== null) {
    return null;
  }
  const block = closestWithin(parent, BLOCK_SELECTOR, root);
  if (block === null) {
    return null;
  }
  const length = node.data.length;
  const offset = Math.max(0, Math.min(length, Math.trunc(point.offset)));
  if (direction === "backspace") {
    if (offset > 0) {
      return annotatedRangeForSlice(
        root,
        node,
        previousCodePointStart(node.data, offset),
        offset,
      );
    }
    const previous = adjacentTextNode(block, node, direction);
    if (previous === null) {
      return null;
    }
    return annotatedRangeForSlice(
      root,
      previous,
      previousCodePointStart(previous.data, previous.data.length),
      previous.data.length,
    );
  }
  if (offset < length) {
    return annotatedRangeForSlice(
      root,
      node,
      offset,
      nextCodePointEnd(node.data, offset),
    );
  }
  const next = adjacentTextNode(block, node, direction);
  if (next === null) {
    return null;
  }
  return annotatedRangeForSlice(
    root,
    next,
    0,
    nextCodePointEnd(next.data, 0),
  );
}

/**
 * The rendered source range of the adjacent word (with surrounding
 * whitespace) inside one annotated text node. Crossing a wrapper or an
 * unannotated boundary returns `null`, keeping markup untouched.
 */
export function resolveInlineCaretWordDeletion(
  root: HTMLElement,
  point: InlineCaretPoint,
  direction: InlineCaretDeletionDirection,
): SourceRange | null {
  const node = point.node;
  if (!root.contains(node)) {
    return null;
  }
  const parent = node.parentElement;
  if (parent === null) {
    return null;
  }
  if (closestWithin(parent, IGNORED_SELECTOR, root) !== null) {
    return null;
  }
  const offset = Math.max(
    0,
    Math.min(node.data.length, Math.trunc(point.offset)),
  );
  const word = wordRangeInText(node.data, offset, direction);
  if (word === null) {
    return null;
  }
  return annotatedRangeForSlice(root, node, word.start, word.end);
}
