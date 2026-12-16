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
  type HighlightColor,
  type InlineFormat,
  type InlineFormatState,
} from "./inlineFormat";

export interface CardMarkdownFormatTarget {
  apply(format: InlineFormat, active: InlineFormatState): Promise<void> | void;
}

export interface CardMarkdownSelectionMenuRequest {
  x: number;
  y: number;
  text: string;
  rect: DOMRect;
  active: InlineFormatState;
  /** Apply and save one format to the current selection. */
  apply: (format: InlineFormat) => Promise<void>;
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
}

export interface ResolvedInlineSelection {
  /** Offsets in the annotated render source. */
  start: number;
  end: number;
  active: InlineFormatState;
  rect: DOMRect;
}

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
  let highlight: HighlightColor | null = null;
  let highlightSeen = false;
  for (const node of nodes) {
    const parent = node.parentElement;
    if (parent === null) {
      bold = false;
      italic = false;
      underline = false;
      strike = false;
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
  return { bold, italic, underline, strike, highlight };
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
