import type { NoteTypeFieldOut, NoteTypeOut } from "@fsrs-cards/api-client";

import { clozeFieldNameOf } from "./preview";
import { nextClozeOrdinal } from "./quickAdd";

/**
 * Capture shortcuts shared by Fast Add and the note editor.
 *
 * `==answer==` and `==answer|hint==` are sugar for Anki's native
 * `{{cN::answer}}` / `{{cN::answer::hint}}`; the parser always returns the
 * native form, so storage and rendering never learn a second syntax.
 *
 * `question::answer` (including a line containing only `::`) splits into the
 * first two fields. A `::` inside a native cloze marker, a code span, a fenced
 * block, a link, or a URL is left alone, as is an escaped `\::`. When both
 * shortcuts appear, the cloze sugar wins and `::` stays literal.
 */

export interface CaptureSyntaxOptions {
  /** Convert eligible `==...==` pairs to native cloze markers. */
  cloze?: boolean;
  /** Split the first eligible top-level `::`. */
  split?: boolean;
  /** Caret position in the input, translated through any conversion. */
  cursor?: number | null;
}

export interface CaptureClozeInfo {
  count: number;
  ordinals: number[];
}

export interface CaptureSyntaxResult {
  /** The value to store in the source field (the front side after a split). */
  text: string;
  changed: boolean;
  cloze: CaptureClozeInfo | null;
  split: { front: string; back: string } | null;
  /** An eligible cloze pair exists, even when conversion is disabled. */
  detectedCloze: boolean;
  /** An eligible `::` separator exists, even when splitting is disabled. */
  detectedSplit: boolean;
  /** Caret in `text`, or null when no caret was supplied. */
  cursor: number | null;
}

interface TextRange {
  start: number;
  end: number;
}

interface ClozeMatch extends TextRange {
  answer: string;
  hint: string;
}

const CLOZE_SUGAR_PATTERN = /==(?=\S)((?:(?!==)[^\n])+?)==/g;
const FIELD_TOKEN_PATTERN = /\{\{[\s\S]*?\}\}/g;
const INLINE_CODE_PATTERN = /(`+)([^\n]*?)\1/g;
const MARKDOWN_LINK_PATTERN = /!?\[[^\]]*\]\([^)\n]*\)/g;
const REFERENCE_LINK_PATTERN = /\[[^\]]*\]\[[^\]]*\]/g;
const AUTOLINK_PATTERN = /<[^>\n]+>/g;
const SCHEME_URL_PATTERN = /\b[a-z][a-z0-9+.-]*:\/\/[^\s<>()]+/gi;
const NAMED_URL_PATTERN = /\b(?:mailto|media|urn):[^\s<>()]+/gi;
const WWW_URL_PATTERN = /\bwww\.[^\s<>()]+/gi;
const IPV6_PATTERN = /\[[0-9a-fA-F:]+\]/g;

function addMatches(
  text: string,
  pattern: RegExp,
  ranges: TextRange[],
): void {
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    ranges.push({ start, end: start + match[0].length });
  }
}

function addFencedCodeRanges(text: string, ranges: TextRange[]): void {
  let offset = 0;
  let open: { marker: string; start: number } | null = null;
  for (const line of text.split("\n")) {
    const trimmed = line.trimStart();
    if (open !== null) {
      const marker = open.marker[0] ?? "`";
      if (new RegExp(`^${marker}{${open.marker.length},}\\s*$`).test(trimmed)) {
        ranges.push({ start: open.start, end: offset + line.length });
        open = null;
      }
    } else {
      const match = /^(`{3,}|~{3,})/.exec(trimmed);
      if (match !== null) {
        open = { marker: match[1] ?? "", start: offset };
      }
    }
    offset += line.length + 1;
  }
  if (open !== null) {
    ranges.push({ start: open.start, end: text.length });
  }
}

function protectedRanges(text: string): TextRange[] {
  const ranges: TextRange[] = [];
  addMatches(text, FIELD_TOKEN_PATTERN, ranges);
  addMatches(text, INLINE_CODE_PATTERN, ranges);
  addMatches(text, MARKDOWN_LINK_PATTERN, ranges);
  addMatches(text, REFERENCE_LINK_PATTERN, ranges);
  addMatches(text, AUTOLINK_PATTERN, ranges);
  addMatches(text, SCHEME_URL_PATTERN, ranges);
  addMatches(text, NAMED_URL_PATTERN, ranges);
  addMatches(text, WWW_URL_PATTERN, ranges);
  addMatches(text, IPV6_PATTERN, ranges);
  addFencedCodeRanges(text, ranges);
  return ranges;
}

function overlapsRanges(
  start: number,
  end: number,
  ranges: readonly TextRange[],
): boolean {
  return ranges.some((range) => start < range.end && end > range.start);
}

function isEscaped(text: string, index: number): boolean {
  let count = 0;
  for (let cursor = index - 1; cursor >= 0 && text[cursor] === "\\"; cursor -= 1) {
    count += 1;
  }
  return count % 2 === 1;
}

function findClozeMatches(
  text: string,
  ranges: readonly TextRange[],
): ClozeMatch[] {
  const matches: ClozeMatch[] = [];
  for (const match of text.matchAll(CLOZE_SUGAR_PATTERN)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (isEscaped(text, start) || text[end - 3] === "\\") {
      continue;
    }
    if (overlapsRanges(start, end, ranges)) {
      continue;
    }
    const inner = match[1] ?? "";
    if (inner.trim() === "" || /\s$/.test(inner)) {
      continue;
    }
    const pipe = inner.indexOf("|");
    const answer = (pipe === -1 ? inner : inner.slice(0, pipe)).trim();
    if (answer === "") {
      continue;
    }
    const hint = pipe === -1 ? "" : inner.slice(pipe + 1).trim();
    matches.push({ start, end, answer, hint });
  }
  return matches;
}

function findSplitIndex(
  text: string,
  ranges: readonly TextRange[],
): number | null {
  let index = text.indexOf("::");
  while (index !== -1) {
    const clean =
      !isEscaped(text, index) &&
      text[index - 1] !== ":" &&
      text[index + 2] !== ":" &&
      !overlapsRanges(index, index + 2, ranges);
    if (clean) {
      return index;
    }
    index = text.indexOf("::", index + 2);
  }
  return null;
}

function translateCursor(
  cursor: number | null,
  matches: readonly ClozeMatch[],
  replacements: readonly string[],
): number | null {
  if (cursor === null) {
    return null;
  }
  let shift = 0;
  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index];
    const replacement = replacements[index];
    if (match === undefined || replacement === undefined) {
      break;
    }
    if (cursor > match.end) {
      shift += replacement.length - (match.end - match.start);
      continue;
    }
    if (cursor >= match.start) {
      return match.start + shift + replacement.length;
    }
    return cursor + shift;
  }
  return cursor + shift;
}

function convertCloze(
  text: string,
  matches: readonly ClozeMatch[],
  cursor: number | null,
): { text: string; cursor: number | null; ordinals: number[] } {
  const firstOrdinal = nextClozeOrdinal(text);
  const ordinals = matches.map((_match, index) => firstOrdinal + index);
  const replacements = matches.map((match, index) => {
    const ordinal = ordinals[index] ?? firstOrdinal;
    const hint = match.hint === "" ? "" : `::${match.hint}`;
    return `{{c${ordinal}::${match.answer}${hint}}}`;
  });
  let output = "";
  let last = 0;
  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index];
    const replacement = replacements[index];
    if (match === undefined || replacement === undefined) {
      continue;
    }
    output += text.slice(last, match.start);
    output += replacement;
    last = match.end;
  }
  output += text.slice(last);
  return {
    text: output,
    cursor: translateCursor(cursor, matches, replacements),
    ordinals,
  };
}

export function parseCaptureSyntax(
  value: string,
  options: CaptureSyntaxOptions = {},
): CaptureSyntaxResult {
  const cursor = options.cursor ?? null;
  const ranges = protectedRanges(value);
  const clozeMatches = findClozeMatches(value, ranges);
  const splitIndex = findSplitIndex(value, ranges);
  const detectedCloze = clozeMatches.length > 0;
  const detectedSplit = splitIndex !== null;

  if (detectedCloze) {
    if (options.cloze === false) {
      return {
        text: value,
        changed: false,
        cloze: null,
        split: null,
        detectedCloze,
        detectedSplit,
        cursor,
      };
    }
    const converted = convertCloze(value, clozeMatches, cursor);
    return {
      text: converted.text,
      changed: converted.text !== value,
      cloze: { count: converted.ordinals.length, ordinals: converted.ordinals },
      split: null,
      detectedCloze,
      detectedSplit,
      cursor: converted.cursor,
    };
  }

  if (splitIndex !== null && options.split !== false) {
    const front = value.slice(0, splitIndex).trim();
    const back = value.slice(splitIndex + 2).trim();
    if (front !== "" && back !== "") {
      return {
        text: front,
        changed: front !== value,
        cloze: null,
        split: { front, back },
        detectedCloze,
        detectedSplit,
        cursor: cursor === null ? null : Math.min(cursor, front.length),
      };
    }
  }

  return {
    text: value,
    changed: false,
    cloze: null,
    split: null,
    detectedCloze,
    detectedSplit,
    cursor,
  };
}

/** Capture shortcuts author the basic question/answer and cloze text shapes. */
export function isCaptureShortcutType(
  type: NoteTypeOut | null | undefined,
): boolean {
  return type?.kind === "basic" || type?.kind === "cloze";
}

export function orderedNoteTypeFields(
  type: NoteTypeOut,
): NoteTypeFieldOut[] {
  return [...type.fields].sort(
    (left, right) => left.ordinal - right.ordinal,
  );
}

/** The field that receives the question/front text and capture shortcuts. */
export function primaryCaptureFieldName(
  type: NoteTypeOut | null | undefined,
): string | null {
  if (!type) {
    return null;
  }
  if (type.kind === "cloze") {
    return clozeFieldNameOf(type);
  }
  return orderedNoteTypeFields(type)[0]?.name ?? null;
}

/** The field that receives the answer/back text after a `::` split. */
export function secondaryCaptureFieldName(
  type: NoteTypeOut | null | undefined,
): string | null {
  if (!type || type.kind === "cloze") {
    return null;
  }
  return orderedNoteTypeFields(type)[1]?.name ?? null;
}

/**
 * The cloze type a capture should use. The built-in `cloze` key wins so a
 * library with several cloze clones has one predictable target.
 */
export function captureClozeType(
  types: readonly NoteTypeOut[],
  current: NoteTypeOut | null | undefined,
): NoteTypeOut | null {
  if (current?.kind === "cloze") {
    return current;
  }
  const candidates = types.filter((type) => type.kind === "cloze");
  return (
    candidates.find((type) => type.key === "cloze") ??
    candidates[0] ??
    null
  );
}
