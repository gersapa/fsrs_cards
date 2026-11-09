import type { NoteTypeOut, NoteTypeFieldOut } from "@fsrs-cards/api-client";

import { clozeFieldNameOf, clozeOrdinals } from "./preview";

/** Pure helpers behind the Fast Add quick note-type selector and cloze input. */

export function orderedQuickAddFields(
  type: NoteTypeOut,
): NoteTypeFieldOut[] {
  return [...type.fields].sort((left, right) => left.ordinal - right.ordinal);
}

/**
 * Fast Add authors the first two fields of a basic note (any later fields must
 * be optional) and cloze notes whose template field it can fill while every
 * other field is optional. Everything else stays in the full editor.
 */
export function isQuickAddCompatible(type: NoteTypeOut): boolean {
  const fields = orderedQuickAddFields(type);
  if (type.kind === "cloze") {
    const clozeField = clozeFieldNameOf(type);
    return (
      fields.some((field) => field.name === clozeField) &&
      fields.every((field) => field.name === clozeField || !field.required)
    );
  }
  if (type.kind !== "basic" || fields.length === 0) {
    return false;
  }
  // Fast Add authors the first two fields (question and answer). Extra fields
  // are left empty, so they must not be required for the note to be valid.
  return fields.slice(2).every((field) => !field.required);
}

export function quickAddClozeField(type: NoteTypeOut): string {
  return clozeFieldNameOf(type);
}

export function hasClozeDeletion(text: string): boolean {
  return clozeOrdinals(text).length > 0;
}

/** One past the highest existing `{{cN::` ordinal, or 1. */
export function nextClozeOrdinal(text: string): number {
  const ordinals = clozeOrdinals(text);
  return (ordinals[ordinals.length - 1] ?? 0) + 1;
}

export interface ClozeInsertion {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

/**
 * Wrap the selected text in `{{cN::…}}`. With no selection, insert
 * `{{cN::text}}` and select the placeholder so typing replaces it.
 */
export function insertClozeDeletion(
  value: string,
  start: number,
  end: number,
  ordinal: number = nextClozeOrdinal(value),
): ClozeInsertion {
  const length = value.length;
  const from = Math.max(0, Math.min(start, length));
  const to = Math.max(from, Math.min(end, length));
  const selected = value.slice(from, to);
  const inner = selected || "text";
  const marker = `{{c${ordinal}::${inner}}}`;
  const nextValue = `${value.slice(0, from)}${marker}${value.slice(to)}`;
  const innerStart = from + 5 + String(ordinal).length;
  const innerEnd = innerStart + inner.length;
  return {
    value: nextValue,
    selectionStart: selected ? innerEnd : innerStart,
    selectionEnd: innerEnd,
  };
}

/**
 * Types the Fast Add selector offers.
 *
 * A type must be marked and authorable by Fast Add. When nothing visible is
 * marked at all, every authorable type is offered so capture is never blocked
 * (legacy libraries that materialized Basic or Cloze before the option).
 * Marking only incompatible types is an explicit choice and yields an empty
 * selector, which the dialog reports as a blocker.
 */
export function quickAddTypes(types: readonly NoteTypeOut[]): NoteTypeOut[] {
  const marked = types.filter((type) => type.quick_add);
  if (marked.length > 0) {
    return marked.filter(isQuickAddCompatible);
  }
  return types.filter(isQuickAddCompatible);
}

export function resolveQuickAddType(
  types: readonly NoteTypeOut[],
  preferredId: string | null,
): NoteTypeOut | null {
  const available = quickAddTypes(types);
  return (
    available.find((type) => type.note_type_id === preferredId) ??
    available.find((type) => type.kind === "basic") ??
    available[0] ??
    null
  );
}
