/**
 * Inline text formatting for rendered card text and document bodies.
 *
 * The source of truth is Markdown. Formatting buttons wrap or unwrap the raw
 * source range in the small HTML subset the card sanitizer already allows, so
 * no `contentEditable` surface or rich-text model is involved (ADR 0265).
 * Everything here is pure so the selection rules are easy to test.
 */

export const HIGHLIGHT_COLORS = [
  "red",
  "orange",
  "yellow",
  "green",
  "blue",
] as const;

export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

export const HIGHLIGHT_CLASSES: Record<HighlightColor, string> = {
  red: "hl-red",
  orange: "hl-orange",
  yellow: "hl-yellow",
  green: "hl-green",
  blue: "hl-blue",
};

export type InlineFormatStyle =
  | "bold"
  | "italic"
  | "underline"
  | "strike"
  | "superscript"
  | "subscript";
export type InlineFormat = InlineFormatStyle | `highlight:${HighlightColor}`;

export interface InlineFormatState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  superscript: boolean;
  subscript: boolean;
  highlight: HighlightColor | null;
}

export const EMPTY_INLINE_FORMAT_STATE: InlineFormatState = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  superscript: false,
  subscript: false,
  highlight: null,
};

/** Common study symbols offered below the highlight swatches. */
export const INLINE_SYMBOLS = [
  { symbol: "↑", label: "Up arrow (increase)" },
  { symbol: "↓", label: "Down arrow (decrease)" },
  { symbol: "→", label: "Right arrow" },
  { symbol: "←", label: "Left arrow" },
  { symbol: "±", label: "Plus-minus" },
  { symbol: "×", label: "Multiply" },
  { symbol: "÷", label: "Divide" },
  { symbol: "≈", label: "Approximately equal" },
  { symbol: "≠", label: "Not equal" },
  { symbol: "≤", label: "Less than or equal" },
  { symbol: "≥", label: "Greater than or equal" },
  { symbol: "°", label: "Degree" },
  { symbol: "µ", label: "Micro" },
  { symbol: "Δ", label: "Delta" },
  { symbol: "α", label: "Alpha" },
  { symbol: "β", label: "Beta" },
  { symbol: "✓", label: "Check mark" },
  { symbol: "✗", label: "Cross mark" },
] as const;

export interface SourceRange {
  start: number;
  end: number;
}

export function highlightFormat(color: HighlightColor): InlineFormat {
  return `highlight:${color}`;
}

export function highlightColorOf(
  format: InlineFormat,
): HighlightColor | null {
  if (!format.startsWith("highlight:")) {
    return null;
  }
  const color = format.slice("highlight:".length);
  return (HIGHLIGHT_COLORS as readonly string[]).includes(color)
    ? (color as HighlightColor)
    : null;
}

export function highlightColorFromClass(
  className: string | null | undefined,
): HighlightColor | null {
  if (!className) {
    return null;
  }
  for (const token of className.split(/\s+/)) {
    for (const color of HIGHLIGHT_COLORS) {
      if (token === HIGHLIGHT_CLASSES[color]) {
        return color;
      }
    }
  }
  return null;
}

/** The HTML wrapper written for a format. */
export function inlineFormatTags(format: InlineFormat): {
  open: string;
  close: string;
} {
  switch (format) {
    case "bold":
      return { open: "<b>", close: "</b>" };
    case "italic":
      return { open: "<i>", close: "</i>" };
    case "underline":
      return { open: "<u>", close: "</u>" };
    case "strike":
      return { open: "<s>", close: "</s>" };
    case "superscript":
      return { open: "<sup>", close: "</sup>" };
    case "subscript":
      return { open: "<sub>", close: "</sub>" };
    default: {
      const color = highlightColorOf(format);
      return {
        open:
          color === null
            ? "<mark>"
            : `<mark class="${HIGHLIGHT_CLASSES[color]}">`,
        close: "</mark>",
      };
    }
  }
}

type ManagedKind = InlineFormatStyle | "highlight";

interface ManagedElement {
  tagName: string;
  format: ManagedKind;
  color: HighlightColor | null;
  openStart: number;
  openEnd: number;
  closeStart: number;
  closeEnd: number;
}

const STYLE_BY_TAG: Record<string, InlineFormatStyle> = {
  b: "bold",
  strong: "bold",
  i: "italic",
  em: "italic",
  u: "underline",
  s: "strike",
  del: "strike",
  strike: "strike",
  sup: "superscript",
  sub: "subscript",
};

const HIGHLIGHT_TAGS = new Set(["mark", "span"]);

const TAG_PATTERN = /<(\/?)([a-zA-Z][\w-]*)([^<>]*?)(\/?)>/g;

function classAttribute(tag: string): string {
  const match = /\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
  return match?.[1] ?? match?.[2] ?? "";
}

function isSelfClosing(tag: string): boolean {
  return /\/\s*>$/.test(tag) || /^(?:br|hr|img|input|meta|link|source)$/i.test(tag);
}

/**
 * Matches formatting elements that the inline toolbar manages. Pairs are kept
 * by tag name; malformed or unclosed tags are simply ignored.
 */
function scanManagedElements(source: string): ManagedElement[] {
  const elements: ManagedElement[] = [];
  const openStacks = new Map<
    string,
    Array<{
      managed: Omit<ManagedElement, "closeStart" | "closeEnd"> | null;
    }>
  >();
  TAG_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TAG_PATTERN.exec(source)) !== null) {
    const closing = match[1] === "/";
    const tagName = (match[2] ?? "").toLowerCase();
    const rawTag = match[0];
    if (!closing && match[4] === "/") {
      continue;
    }
    if (!closing) {
      let stack = openStacks.get(tagName);
      if (!stack) {
        stack = [];
        openStacks.set(tagName, stack);
      }
      if (isSelfClosing(rawTag)) {
        continue;
      }
      let managed: Omit<ManagedElement, "closeStart" | "closeEnd"> | null =
        null;
      const style = STYLE_BY_TAG[tagName];
      if (style !== undefined) {
        managed = {
          tagName,
          format: style,
          color: null,
          openStart: match.index,
          openEnd: match.index + rawTag.length,
        };
      } else if (HIGHLIGHT_TAGS.has(tagName)) {
        const color = highlightColorFromClass(classAttribute(rawTag));
        if (color !== null || tagName === "mark") {
          managed = {
            tagName,
            format: "highlight",
            color,
            openStart: match.index,
            openEnd: match.index + rawTag.length,
          };
        }
      }
      stack.push({ managed });
      continue;
    }
    const stack = openStacks.get(tagName);
    const entry = stack?.pop();
    if (!entry?.managed) {
      continue;
    }
    elements.push({
      ...entry.managed,
      closeStart: match.index,
      closeEnd: match.index + rawTag.length,
    });
  }
  return elements;
}

function matchesFormat(element: ManagedElement, format: InlineFormat): boolean {
  const color = highlightColorOf(format);
  if (color !== null) {
    return element.format === "highlight";
  }
  return element.format === (format as InlineFormatStyle);
}

function removeElementTags(source: string, element: ManagedElement): string {
  return (
    source.slice(0, element.openStart) +
    source.slice(element.openEnd, element.closeStart) +
    source.slice(element.closeEnd)
  );
}

function replaceHighlightTags(
  source: string,
  element: ManagedElement,
  color: HighlightColor,
): string {
  const open = `<${element.tagName} class="${HIGHLIGHT_CLASSES[color]}">`;
  return (
    source.slice(0, element.openStart) +
    open +
    source.slice(element.openEnd)
  );
}

const MARKDOWN_DELIMITERS: Record<
  InlineFormatStyle,
  readonly string[]
> = {
  bold: ["**", "__"],
  italic: ["*", "_"],
  underline: [],
  strike: ["~~"],
  superscript: [],
  subscript: [],
};

/** Remove a matching Markdown delimiter pair that wraps the selection exactly. */
function unwrapExactMarkdown(
  source: string,
  range: SourceRange,
  format: InlineFormatStyle,
): string | null {
  const delimiterChar = (delimiter: string) => delimiter[0] as string;
  for (const delimiter of MARKDOWN_DELIMITERS[format]) {
    const length = delimiter.length;
    const openStart = range.start - length;
    const closeEnd = range.end + length;
    if (openStart < 0 || closeEnd > source.length) {
      continue;
    }
    if (
      source.slice(openStart, range.start) !== delimiter ||
      source.slice(range.end, closeEnd) !== delimiter
    ) {
      continue;
    }
    // A run like `***` or `___` mixes emphasis; leave it to the no-op path.
    const char = delimiterChar(delimiter);
    if (
      source[openStart - 1] === char ||
      source[closeEnd] === char
    ) {
      continue;
    }
    return (
      source.slice(0, openStart) +
      source.slice(range.start, range.end) +
      source.slice(closeEnd)
    );
  }
  return null;
}

function isSameFormatActive(
  format: InlineFormat,
  active: InlineFormatState,
): boolean {
  const color = highlightColorOf(format);
  if (color !== null) {
    return active.highlight !== null;
  }
  return active[format as InlineFormatStyle];
}

/**
 * Apply a format to a raw Markdown source range.
 *
 * Returns the new source, or `null` when the selection cannot be formatted or
 * the click is a no-op (partial overlap, duplicate nesting, unremovable
 * existing formatting). `active` comes from the rendered DOM; it lets a second
 * click on text formatted with Markdown emphasis (`**bold**`) stay a no-op
 * instead of nesting another wrapper.
 */
export function applyInlineFormat(
  source: string,
  range: SourceRange,
  format: InlineFormat,
  active: InlineFormatState = EMPTY_INLINE_FORMAT_STATE,
): string | null {
  const { start, end } = range;
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end > source.length ||
    start >= end
  ) {
    return null;
  }
  if (source.slice(start, end).trim() === "") {
    return null;
  }

  const elements = scanManagedElements(source);
  const color = highlightColorOf(format);

  // 1. Exact inner match: unwrap, or switch a highlight color in place.
  const exact = elements
    .filter(
      (element) =>
        element.openEnd === start &&
        element.closeStart === end &&
        matchesFormat(element, format),
    )
    .sort((left, right) => right.openStart - left.openStart)[0];
  if (exact) {
    if (color !== null && exact.color !== color) {
      return replaceHighlightTags(source, exact, color);
    }
    return removeElementTags(source, exact);
  }

  if (color === null) {
    const unwrapped = unwrapExactMarkdown(
      source,
      range,
      format as InlineFormatStyle,
    );
    if (unwrapped !== null) {
      return unwrapped;
    }
  }

  // 2. Already covered by the same format: do not nest a duplicate.
  if (isSameFormatActive(format, active)) {
    return null;
  }

  // 3. Reject partial overlaps; allow nesting inside other formats and
  // wrapping ranges that contain complete elements.
  for (const element of elements) {
    const disjoint = end <= element.openStart || start >= element.closeEnd;
    if (disjoint) {
      continue;
    }
    const inside =
      start >= element.openEnd && end <= element.closeStart;
    const contains =
      start <= element.openStart && end >= element.closeEnd;
    if (inside) {
      if (matchesFormat(element, format)) {
        return null;
      }
      continue;
    }
    if (contains) {
      continue;
    }
    return null;
  }

  const tags = inlineFormatTags(format);
  return (
    source.slice(0, start) +
    tags.open +
    source.slice(start, end) +
    tags.close +
    source.slice(end)
  );
}

/**
 * Replace a selected source range with literal text (a study symbol).
 *
 * Ranges that cut through a managed HTML tag boundary are rejected; text
 * inside a wrapper keeps the wrapper, and a range that contains a whole
 * element replaces it entirely.
 */
export function replaceInlineSelection(
  source: string,
  range: SourceRange,
  text: string,
): string | null {
  const { start, end } = range;
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end > source.length ||
    start >= end
  ) {
    return null;
  }
  if (text === "" || source.slice(start, end).trim() === "") {
    return null;
  }
  for (const element of scanManagedElements(source)) {
    const disjoint = end <= element.openStart || start >= element.closeEnd;
    const inside = start >= element.openEnd && end <= element.closeStart;
    const contains = start <= element.openStart && end >= element.closeEnd;
    if (disjoint || inside || contains) {
      continue;
    }
    return null;
  }
  return source.slice(0, start) + text + source.slice(end);
}

/**
 * Whether a raw source offset can receive inserted literal text without
 * landing inside a managed HTML tag.
 */
export function isInlineInsertOffset(
  source: string,
  offset: number,
): boolean {
  if (!Number.isInteger(offset) || offset < 0 || offset > source.length) {
    return false;
  }
  for (const element of scanManagedElements(source)) {
    if (
      (offset > element.openStart && offset < element.openEnd) ||
      (offset > element.closeStart && offset < element.closeEnd)
    ) {
      return false;
    }
  }
  return true;
}

/** Insert literal text at a raw source offset (a caret placement). */
export function insertInlineText(
  source: string,
  offset: number,
  text: string,
): string | null {
  if (text === "" || !isInlineInsertOffset(source, offset)) {
    return null;
  }
  return source.slice(0, offset) + text + source.slice(offset);
}

/**
 * The character range of the adjacent word (including skipped whitespace) in
 * one rendered text run. Pure so word deletion rules are unit-testable.
 */
export function wordRangeInText(
  data: string,
  offset: number,
  direction: "backspace" | "delete",
): SourceRange | null {
  const length = data.length;
  if (!Number.isInteger(offset) || offset < 0 || offset > length) {
    return null;
  }
  const isSpace = (char: string) => /\s/u.test(char);
  if (direction === "backspace") {
    if (offset <= 0) {
      return null;
    }
    let start = offset;
    while (start > 0 && isSpace(data[start - 1] ?? "")) {
      start -= 1;
    }
    while (start > 0 && !isSpace(data[start - 1] ?? "")) {
      start -= 1;
    }
    return start < offset ? { start, end: offset } : null;
  }
  if (offset >= length) {
    return null;
  }
  let end = offset;
  while (end < length && isSpace(data[end] ?? "")) {
    end += 1;
  }
  while (end < length && !isSpace(data[end] ?? "")) {
    end += 1;
  }
  return end > offset ? { start: offset, end } : null;
}

/**
 * Delete a raw source range (one rendered character) from Markdown.
 * Ranges touching a managed HTML tag boundary are rejected so markup stays
 * whole; deleting a character inside a wrapper keeps the wrapper.
 */
export function deleteInlineRange(
  source: string,
  range: SourceRange,
): string | null {
  const { start, end } = range;
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end > source.length ||
    start >= end
  ) {
    return null;
  }
  for (const element of scanManagedElements(source)) {
    if (
      (start < element.openEnd && end > element.openStart) ||
      (start < element.closeEnd && end > element.closeStart)
    ) {
      return null;
    }
  }
  return source.slice(0, start) + source.slice(end);
}

export interface NoteFieldMatch {
  field: string;
  start: number;
  end: number;
}
const CLOZE_TOKEN = /\{\{c\d+::(.+?)(?:::(.+?))?\}\}/gs;
const CLOZE_MARKER = /\{\{c\d+::/;

interface VisibleRun {
  visibleStart: number;
  visibleEnd: number;
  rawStart: number;
}

/**
 * Map a range in rendered cloze text back to the raw cloze field value.
 *
 * The backend renders a cloze field by dropping `{{cN::…}}` markers (answers
 * stay visible, hints appear as `[hint]`, the active cloze as `[…]`). Walk
 * the raw field and the rendered string together, recording only verbatim
 * runs that edit safely: literal text outside clozes, an answer's inner text,
 * and a hint's inner text. Selections that touch brackets or cross a cloze
 * marker return `null`, so the menu never writes broken cloze syntax.
 */
export function mapClozeSelectionRange(
  fieldValue: string,
  rendered: string,
  range: SourceRange,
): SourceRange | null {
  const { start, end } = range;
  if (start < 0 || end > rendered.length || start >= end) {
    return null;
  }
  const runs = collectClozeVisibleRuns(fieldValue, rendered);
  if (runs === null) {
    return null;
  }
  for (const run of runs) {
    if (start >= run.visibleStart && end <= run.visibleEnd) {
      return {
        start: run.rawStart + (start - run.visibleStart),
        end: run.rawStart + (end - run.visibleStart),
      };
    }
  }
  return null;
}

/**
 * Map a collapsed caret in rendered cloze text back to a raw source offset.
 * A position covered by two different raw spots (for example the boundary
 * between a hidden marker and an adjacent run) is rejected.
 */
export function mapClozeCaretOffset(
  fieldValue: string,
  rendered: string,
  offset: number,
): number | null {
  if (offset < 0 || offset > rendered.length || !Number.isInteger(offset)) {
    return null;
  }
  const runs = collectClozeVisibleRuns(fieldValue, rendered);
  if (runs === null) {
    return null;
  }
  let mapped: number | null = null;
  for (const run of runs) {
    if (offset >= run.visibleStart && offset <= run.visibleEnd) {
      const raw = run.rawStart + (offset - run.visibleStart);
      if (mapped === null) {
        mapped = raw;
      } else if (mapped !== raw) {
        return null;
      }
    }
  }
  return mapped;
}

function collectClozeVisibleRuns(
  fieldValue: string,
  rendered: string,
): VisibleRun[] | null {
  const runs: VisibleRun[] = [];
  let cursor = 0;
  let pos = 0;
  CLOZE_TOKEN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CLOZE_TOKEN.exec(fieldValue)) !== null) {
    const literal = fieldValue.slice(cursor, match.index);
    if (literal !== "") {
      if (!rendered.startsWith(literal, pos)) {
        return null;
      }
      runs.push({
        visibleStart: pos,
        visibleEnd: pos + literal.length,
        rawStart: cursor,
      });
      pos += literal.length;
    }
    const answer = match[1] ?? "";
    const hint = match[2];
    const openLength = match[0].indexOf("::") + 2;
    const answerStart = match.index + openLength;
    const hintStart = answerStart + answer.length + 2;
    if (answer !== "" && rendered.startsWith(answer, pos)) {
      runs.push({
        visibleStart: pos,
        visibleEnd: pos + answer.length,
        rawStart: answerStart,
      });
      pos += answer.length;
    } else if (
      hint !== undefined &&
      rendered.startsWith(`[${hint}]`, pos)
    ) {
      if (hint !== "") {
        runs.push({
          visibleStart: pos + 1,
          visibleEnd: pos + 1 + hint.length,
          rawStart: hintStart,
        });
      }
      pos += hint.length + 2;
    } else if (rendered.startsWith("[...]", pos)) {
      pos += 5;
    } else {
      return null;
    }
    cursor = match.index + match[0].length;
  }
  const tail = fieldValue.slice(cursor);
  if (tail !== "") {
    if (!rendered.startsWith(tail, pos)) {
      return null;
    }
    runs.push({
      visibleStart: pos,
      visibleEnd: pos + tail.length,
      rawStart: cursor,
    });
  }
  return runs;
}

/**
 * Locate a rendered range in exactly one raw field copy (verbatim copies
 * only, without the transformed-output fallback). Whitespace ranges are
 * allowed so caret deletion can remove a space.
 */
function locateVerbatimRange(
  fields: Record<string, string>,
  segmentText: string,
  range: SourceRange,
): NoteFieldMatch | null {
  const { start, end } = range;
  if (start < 0 || end > segmentText.length || start >= end) {
    return null;
  }
  const copies: NoteFieldMatch[] = [];
  for (const [field, value] of Object.entries(fields)) {
    if (value.length === 0) {
      continue;
    }
    let from = 0;
    while (from <= segmentText.length) {
      const index = segmentText.indexOf(value, from);
      if (index === -1) {
        break;
      }
      if (index <= start && end <= index + value.length) {
        copies.push({
          field,
          start: start - index,
          end: end - index,
        });
      }
      from = index + 1;
    }
  }
  if (copies.length === 0) {
    return null;
  }
  const first = copies[0];
  if (
    first !== undefined &&
    copies.every(
      (copy) =>
        copy.field === first.field &&
        copy.start === first.start &&
        copy.end === first.end,
    )
  ) {
    return first;
  }
  return null;
}

function locateClozeFieldRange(
  fields: Record<string, string>,
  rendered: string,
  range: SourceRange,
): NoteFieldMatch | null {
  const mapped: NoteFieldMatch[] = [];
  for (const [field, value] of Object.entries(fields)) {
    if (!CLOZE_MARKER.test(value)) {
      continue;
    }
    const raw = mapClozeSelectionRange(value, rendered, range);
    if (raw !== null) {
      mapped.push({ field, start: raw.start, end: raw.end });
    }
  }
  return mapped.length === 1 ? (mapped[0] ?? null) : null;
}

/** Locate a rendered range in its owning note field, cloze-aware and whitespace-safe. */
export function locateNoteFieldRange(
  fields: Record<string, string>,
  rendered: string,
  range: SourceRange,
): NoteFieldMatch | null {
  const direct = locateVerbatimRange(fields, rendered, range);
  if (direct !== null) {
    return direct;
  }
  return locateClozeFieldRange(fields, rendered, range);
}

/** Locate a rendered selection in its owning note field, cloze-aware. */
export function locateNoteFieldSelection(
  fields: Record<string, string>,
  rendered: string,
  range: SourceRange,
): NoteFieldMatch | null {
  const direct = locateSelectionInFields(fields, rendered, range);
  if (direct !== null) {
    return direct;
  }
  return locateClozeFieldRange(fields, rendered, range);
}

/**
 * Locate a rendered segment selection in exactly one raw note field.
 *
 * Review segments are expanded template text, not a single field; the selected
 * raw slice is matched verbatim against the note's fields. Zero matches
 * (template text, filtered values) or multiple matches (ambiguous repeated
 * fields) return `null` and the toolbar stays hidden.
 */
export function locateSelectionInFields(
  fields: Record<string, string>,
  segmentText: string,
  range: SourceRange,
): NoteFieldMatch | null {
  const { start, end } = range;
  if (start < 0 || end > segmentText.length || start >= end) {
    return null;
  }
  const selected = segmentText.slice(start, end);
  if (selected.trim() === "") {
    return null;
  }

  // Preferred path: a field's raw Markdown appears verbatim in the expanded
  // segment text. Translate the segment offsets through that copy, so repeated
  // words within one field still resolve to the exact occurrence.
  const copies: NoteFieldMatch[] = [];
  for (const [field, value] of Object.entries(fields)) {
    if (value.length === 0) {
      continue;
    }
    let from = 0;
    while (from <= segmentText.length) {
      const index = segmentText.indexOf(value, from);
      if (index === -1) {
        break;
      }
      if (index <= start && end <= index + value.length) {
        copies.push({
          field,
          start: start - index,
          end: end - index,
        });
      }
      from = index + 1;
    }
  }
  if (copies.length > 0) {
    const first = copies[0];
    if (
      first !== undefined &&
      copies.every(
        (copy) =>
          copy.field === first.field &&
          copy.start === first.start &&
          copy.end === first.end,
      )
    ) {
      return first;
    }
    return null;
  }

  // Fallback for transformed output (template filters, typographic rewrites):
  // accept the selected raw slice only when it occurs exactly once across all
  // fields.
  const matches: NoteFieldMatch[] = [];
  for (const [field, value] of Object.entries(fields)) {
    let from = 0;
    while (from <= value.length) {
      const index = value.indexOf(selected, from);
      if (index === -1) {
        break;
      }
      matches.push({ field, start: index, end: index + selected.length });
      if (matches.length > 1) {
        return null;
      }
      from = index + 1;
    }
  }
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

export interface NoteFieldCaret {
  field: string;
  offset: number;
}

/**
 * Locate a collapsed caret in a rendered note segment in its owning raw field.
 *
 * Verbatim field copies map straight through. Cloze field text (whose raw
 * field value carries `{{cN::…}}` markers) maps through the cloze visible-run
 * walk. Ambiguous or unannotated positions return `null`.
 */
export function locateNoteFieldCaret(
  fields: Record<string, string>,
  rendered: string,
  offset: number,
): NoteFieldCaret | null {
  if (!Number.isInteger(offset) || offset < 0 || offset > rendered.length) {
    return null;
  }

  const copies: NoteFieldCaret[] = [];
  for (const [field, value] of Object.entries(fields)) {
    if (value.length === 0) {
      continue;
    }
    let from = 0;
    while (from <= rendered.length) {
      const index = rendered.indexOf(value, from);
      if (index === -1) {
        break;
      }
      if (offset >= index && offset <= index + value.length) {
        copies.push({ field, offset: offset - index });
      }
      from = index + 1;
    }
  }
  if (copies.length > 0) {
    const first = copies[0];
    if (
      first !== undefined &&
      copies.every(
        (copy) =>
          copy.field === first.field && copy.offset === first.offset,
      ) &&
      isInlineInsertOffset(fields[first.field] ?? "", first.offset)
    ) {
      return first;
    }
    return null;
  }

  const mapped: NoteFieldCaret[] = [];
  for (const [field, value] of Object.entries(fields)) {
    if (!CLOZE_MARKER.test(value)) {
      continue;
    }
    const raw = mapClozeCaretOffset(value, rendered, offset);
    if (raw !== null && isInlineInsertOffset(value, raw)) {
      mapped.push({ field, offset: raw });
    }
  }
  if (mapped.length === 1) {
    return mapped[0] ?? null;
  }
  return null;
}

/** Insert literal text at a rendered segment caret and return its field value. */
export function insertNoteFieldText(
  fields: Record<string, string>,
  segmentText: string,
  offset: number,
  text: string,
): { field: string; value: string } | null {
  const located = locateNoteFieldCaret(fields, segmentText, offset);
  if (!located) {
    return null;
  }
  const source = fields[located.field] ?? "";
  const value = insertInlineText(source, located.offset, text);
  if (value === null) {
    return null;
  }
  return { field: located.field, value };
}

/** Format a Review segment selection and return the owning field's new value. */
export function applyNoteFieldFormat(
  fields: Record<string, string>,
  segmentText: string,
  range: SourceRange,
  format: InlineFormat,
  active?: InlineFormatState,
): { field: string; value: string } | null {
  const located = locateNoteFieldSelection(fields, segmentText, range);
  if (!located) {
    return null;
  }
  const source = fields[located.field] ?? "";
  const value = applyInlineFormat(
    source,
    { start: located.start, end: located.end },
    format,
    active,
  );
  if (value === null) {
    return null;
  }
  return { field: located.field, value };
}

/** Delete a rendered character range from a Review segment's note field. */
export function deleteNoteFieldRange(
  fields: Record<string, string>,
  segmentText: string,
  range: SourceRange,
): { field: string; value: string } | null {
  const located = locateNoteFieldRange(fields, segmentText, range);
  if (!located) {
    return null;
  }
  const source = fields[located.field] ?? "";
  const value = deleteInlineRange(source, {
    start: located.start,
    end: located.end,
  });
  if (value === null) {
    return null;
  }
  return { field: located.field, value };
}

/** Replace a Review segment selection with a symbol and return its field value. */
export function replaceNoteFieldSelection(
  fields: Record<string, string>,
  segmentText: string,
  range: SourceRange,
  text: string,
): { field: string; value: string } | null {
  const located = locateNoteFieldSelection(fields, segmentText, range);
  if (!located) {
    return null;
  }
  const source = fields[located.field] ?? "";
  const value = replaceInlineSelection(
    source,
    { start: located.start, end: located.end },
    text,
  );
  if (value === null) {
    return null;
  }
  return { field: located.field, value };
}
