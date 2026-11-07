import type { NoteTypeOut } from "@fsrs-cards/api-client";

/** Positional note-type mapping shared by the editor and its tests. */

export function emptyFieldsFor(
  type: NoteTypeOut | undefined,
): Record<string, string> {
  const empty: Record<string, string> = {};
  for (const field of type?.fields ?? []) {
    empty[field.name] = "";
  }
  return empty;
}

/**
 * Map a note's values onto another note type by field ordinal: target field i
 * takes source field i. Extra target fields stay empty; extra source values are
 * dropped. The editor stages the change locally and warns before Save.
 */
export function mapFieldsPositionally(
  sourceType: NoteTypeOut | undefined,
  targetType: NoteTypeOut,
  sourceFields: Record<string, string>,
): Record<string, string> {
  const sourceNames = (sourceType?.fields ?? []).map((field) => field.name);
  const mapped = emptyFieldsFor(targetType);
  targetType.fields.forEach((field, index) => {
    const sourceName = sourceNames[index];
    mapped[field.name] =
      sourceName === undefined ? "" : sourceFields[sourceName] ?? "";
  });
  return mapped;
}

/** Non-empty source values that have no target ordinal and will be dropped. */
export function droppedPositionalValues(
  sourceType: NoteTypeOut | undefined,
  targetType: NoteTypeOut,
  sourceFields: Record<string, string>,
): string[] {
  const names = (sourceType?.fields ?? []).map((field) => field.name);
  return names
    .slice(targetType.fields.length)
    .filter((name) => (sourceFields[name] ?? "").trim() !== "");
}
