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

/**
 * Directional note-type rules shared by the Notes editor and the Browser.
 *
 * New notes may start on any type, but a saved Multiple Choice note cannot
 * leave the Multiple Choice family, and Image Occlusion cannot change type.
 * The backend applies the same rules; this copy keeps the picker's blocked
 * targets explainable before a request.
 */
export function noteTypeChangeBlocked(
  sourceType: NoteTypeOut,
  targetType: NoteTypeOut,
): string | null {
  if (
    (sourceType.kind === "image_occlusion" ||
      targetType.kind === "image_occlusion") &&
    sourceType.kind !== targetType.kind
  ) {
    return "Image Occlusion notes cannot change note type.";
  }
  if (
    sourceType.kind === "multiple_choice" &&
    targetType.kind !== "multiple_choice"
  ) {
    return "Multiple Choice notes can only change between Multiple Choice variants.";
  }
  if (
    sourceType.kind === "multiple_choice" &&
    sourceType.allows_multiple_correct &&
    !targetType.allows_multiple_correct
  ) {
    return "A multi-answer Multiple Choice note cannot change to a single-answer type.";
  }
  return null;
}
