/**
 * Pure range edits behind the document editor toolbar.
 *
 * Documents use the same Markdown and safe-HTML vocabulary as note fields, so
 * the toolbar reuses the note editor's wrapping and line-transform rules. Each
 * helper returns the range replacement and resulting selection so the panel
 * can apply it through the field editor as one undoable transaction.
 */

import { trimSelectionWhitespace } from "../../media/editorMedia";

export type DocumentMarkdownField = "body" | "summary";

export interface DocumentEditShortcutInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
  editableTarget?: boolean;
  overlayOpen?: boolean;
}

/**
 * Plain **E** while a document is being read switches it to edit mode. Modifier
 * chords, key repeat, IME composition, text-entry targets, and open overlays
 * keep the key for themselves.
 */
export function isDocumentEditShortcut(
  input: DocumentEditShortcutInput,
): boolean {
  if (
    input.defaultPrevented ||
    input.repeat ||
    input.isComposing ||
    input.ctrlKey ||
    input.metaKey ||
    input.altKey ||
    input.shiftKey ||
    input.editableTarget ||
    input.overlayOpen
  ) {
    return false;
  }
  return input.key.toLowerCase() === "e";
}

export interface DocumentTextEdit {
  from: number;
  to: number;
  insert: string;
  selectionStart: number;
  selectionEnd: number;
}

function clampRange(
  value: string,
  rawStart: number,
  rawEnd: number,
): { start: number; end: number } {
  const start = Math.max(0, Math.min(rawStart, value.length));
  const end = Math.max(start, Math.min(rawEnd, value.length));
  return { start, end };
}

/** Wrap the selection (or insert a placeholder) in Markdown/HTML markers. */
export function wrapSelectionEdit(
  value: string,
  rawStart: number,
  rawEnd: number,
  prefix: string,
  suffix: string,
  placeholder: string,
): DocumentTextEdit {
  const { start, end } = trimSelectionWhitespace(value, rawStart, rawEnd);
  const selected = value.slice(start, end);
  const inner = selected || placeholder;
  const insert = `${prefix}${inner}${suffix}`;
  const innerStart = start + prefix.length;
  if (selected) {
    const caret = innerStart + inner.length;
    return {
      from: start,
      to: end,
      insert,
      selectionStart: caret,
      selectionEnd: caret,
    };
  }
  return {
    from: start,
    to: end,
    insert,
    selectionStart: innerStart,
    selectionEnd: innerStart + inner.length,
  };
}

/** Transform every line touched by the selection; the caret lands at the end. */
export function lineTransformEdit(
  value: string,
  rawStart: number,
  rawEnd: number,
  transform: (lines: string[]) => string[],
): DocumentTextEdit {
  const { start, end } = clampRange(value, rawStart, rawEnd);
  const blockStart = start === 0 ? 0 : value.lastIndexOf("\n", start - 1) + 1;
  const lineEnd = value.indexOf("\n", end);
  const blockStop = lineEnd === -1 ? value.length : lineEnd;
  const block = value.slice(blockStart, blockStop);
  const nextBlock = transform(block.split("\n")).join("\n");
  const caret = blockStart + nextBlock.length;
  return {
    from: blockStart,
    to: blockStop,
    insert: nextBlock,
    selectionStart: caret,
    selectionEnd: caret,
  };
}

export function prefixLinesEdit(
  value: string,
  rawStart: number,
  rawEnd: number,
  makePrefix: (index: number) => string,
): DocumentTextEdit {
  return lineTransformEdit(value, rawStart, rawEnd, (lines) =>
    lines.map((line, index) => `${makePrefix(index)}${line}`),
  );
}

export function indentLinesEdit(
  value: string,
  rawStart: number,
  rawEnd: number,
  spaces: number,
): DocumentTextEdit {
  return lineTransformEdit(value, rawStart, rawEnd, (lines) =>
    lines.map((line) =>
      spaces > 0
        ? `${"  ".repeat(spaces)}${line}`
        : line.replace(/^ {0,2}/, ""),
    ),
  );
}

/** Wrap selected lines in a block element padded with Markdown blank lines. */
export function wrapLinesBlockEdit(
  value: string,
  rawStart: number,
  rawEnd: number,
  open: string,
  close: string,
): DocumentTextEdit {
  return lineTransformEdit(value, rawStart, rawEnd, (lines) => [
    "",
    open,
    "",
    ...lines,
    "",
    close,
    "",
  ]);
}
