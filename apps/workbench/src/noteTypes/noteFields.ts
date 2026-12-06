/**
 * Recognise the note fields that render as dedicated card blocks.
 *
 * Mirrors `modules/content/note_fields.py`: the presentation role is inferred
 * from the field name so no stored role or per-template binding is needed.
 * Only exact aliases match; a renamed field loses the treatment by design.
 */

export type NoteFieldRole = "user" | "ai";

export const USER_NOTE_KIND = "user_note";
export const AI_NOTE_KIND = "ai_note";
export const NOTE_FIELD_KINDS: ReadonlySet<string> = new Set([
  USER_NOTE_KIND,
  AI_NOTE_KIND,
]);
export const NOTE_FIELD_LABELS: Record<NoteFieldRole, string> = {
  user: "User note",
  ai: "AI note",
};

const USER_NOTE_NAMES: ReadonlySet<string> = new Set([
  "user note",
  "user notes",
]);
const AI_NOTE_NAMES: ReadonlySet<string> = new Set([
  "ai note",
  "ai notes",
  "agent note",
  "agent notes",
]);

/** Fold case, Unicode width, and the separators field names mix freely. */
export function normalizeNoteFieldName(name: string): string {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function noteFieldRole(name: string): NoteFieldRole | null {
  const normalized = normalizeNoteFieldName(name);
  if (USER_NOTE_NAMES.has(normalized)) {
    return "user";
  }
  if (AI_NOTE_NAMES.has(normalized)) {
    return "ai";
  }
  return null;
}

/** The render-run kind for a note field, or null for an ordinary field. */
export function noteFieldKind(
  name: string,
): typeof USER_NOTE_KIND | typeof AI_NOTE_KIND | null {
  const role = noteFieldRole(name);
  if (role === "user") {
    return USER_NOTE_KIND;
  }
  if (role === "ai") {
    return AI_NOTE_KIND;
  }
  return null;
}
