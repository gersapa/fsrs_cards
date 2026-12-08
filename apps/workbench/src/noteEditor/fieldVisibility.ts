/**
 * The field list the editor actually renders, shared by the render pass and
 * the open-focus effect so the caret cannot target an unmounted field.
 */

import type { NoteTypeFieldOut } from "@fsrs-cards/api-client";

/** Fields hidden from the editor body because another control owns them. */
export function visibleFieldDefs(
  fields: readonly NoteTypeFieldOut[] | undefined,
  choiceCorrectField: string | null,
  occlusionFields: readonly string[],
): NoteTypeFieldOut[] {
  return (fields ?? []).filter(
    (field) =>
      field.name !== choiceCorrectField &&
      !occlusionFields.includes(field.name),
  );
}

/**
 * The field that receives the caret when the editor opens. Collapsed fields
 * have no mounted editor, and the image-occlusion mask editor hides the whole
 * text list.
 */
export function firstFocusableField(
  defs: readonly NoteTypeFieldOut[],
  options: {
    collapsed: Readonly<Record<string, boolean>>;
    hidden: boolean;
  },
): NoteTypeFieldOut | null {
  if (options.hidden) {
    return null;
  }
  return defs.find((field) => !options.collapsed[field.name]) ?? null;
}

/**
 * The field next to `currentName` in note-type order. Tab moves between field
 * text editors; the caller focuses the adjacent field's editor, or its
 * label/toggle when that field is collapsed. Hidden fields have no mounted
 * editor at all, and the edges have no neighbor.
 */
export function adjacentField(
  defs: readonly NoteTypeFieldOut[],
  options: { hidden: boolean },
  currentName: string,
  direction: 1 | -1,
): NoteTypeFieldOut | null {
  if (options.hidden) {
    return null;
  }
  const at = defs.findIndex((field) => field.name === currentName);
  if (at < 0) {
    return null;
  }
  return defs[at + direction] ?? null;
}
