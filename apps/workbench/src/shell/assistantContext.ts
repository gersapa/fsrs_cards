/**
 * Context attached to an assistant turn: the card the learner is reviewing, or
 * the set they selected in Browse. Only IDs and a label are published by other
 * panels; the assistant fetches the content by ID under the library-read
 * consent. The type is shared by the event bus, conversation storage, and the
 * assistant panel without importing panel code.
 */

export const MAX_CONTEXT_NOTES = 50;
export const MAX_CONTEXT_FIELD_CHARS = 4_000;
export const MAX_CONTEXT_SNAPSHOT_CHARS = 8_000;
export const MAX_CONTEXT_LABEL_CHARS = 120;
export const MAX_CONTEXT_QUERY_CHARS = 500;

export type AssistantContext =
  | {
      kind: "review_card";
      noteId: string;
      cardId: string;
      deckId: string | null;
      label: string;
      /** Note fields fetched at send time; never part of the event payload. */
      snapshot?: string;
    }
  | {
      kind: "browse_selection";
      noteIds: string[];
      query: string;
      label: string;
    };

export interface AssistantOpenRequest {
  prompt: string;
  context: AssistantContext | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function trimmed(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== ""
    ? value.trim().slice(0, MAX_CONTEXT_LABEL_CHARS)
    : null;
}

/** Accept only well-formed context from storage or an event. */
export function normalizeAssistantContext(
  value: unknown,
): AssistantContext | null {
  if (!isRecord(value)) {
    return null;
  }
  if (value.kind === "review_card") {
    const noteId = trimmed(value.noteId);
    const cardId = trimmed(value.cardId);
    const label = trimmed(value.label);
    if (!noteId || !cardId || !label) {
      return null;
    }
    const deckId =
      typeof value.deckId === "string" && value.deckId.trim() !== ""
        ? value.deckId.trim()
        : null;
    const snapshot =
      typeof value.snapshot === "string" && value.snapshot.trim() !== ""
        ? value.snapshot.slice(0, MAX_CONTEXT_SNAPSHOT_CHARS)
        : undefined;
    return {
      kind: "review_card",
      noteId,
      cardId,
      deckId,
      label,
      ...(snapshot ? { snapshot } : {}),
    };
  }
  if (value.kind === "browse_selection") {
    const label = trimmed(value.label);
    if (!label || !Array.isArray(value.noteIds)) {
      return null;
    }
    const noteIds = [
      ...new Set(
        value.noteIds
          .filter((id): id is string => typeof id === "string")
          .map((id) => id.trim())
          .filter((id) => id !== ""),
      ),
    ].slice(0, MAX_CONTEXT_NOTES);
    const query =
      typeof value.query === "string"
        ? value.query.trim().slice(0, MAX_CONTEXT_QUERY_CHARS)
        : "";
    if (noteIds.length === 0 && query === "") {
      return null;
    }
    return {
      kind: "browse_selection",
      noteIds,
      query,
      label,
    };
  }
  return null;
}

export function contextKindLabel(context: AssistantContext): string {
  return context.kind === "review_card" ? "Current card" : "Browse selection";
}

/** A short, transcript-safe description of what was attached. */
export function contextSummary(context: AssistantContext): string {
  return `${contextKindLabel(context)}: ${context.label}`;
}

/** Render the context as a prompt block sent to the provider. */
export function buildAssistantContextBlock(context: AssistantContext): string {
  const lines = [
    `--- Attached context: ${contextKindLabel(context).toLowerCase()} ---`,
    `Label: ${context.label}`,
  ];
  if (context.kind === "review_card") {
    lines.push(`Note ID: ${context.noteId}`, `Card ID: ${context.cardId}`);
    if (context.deckId) {
      lines.push(`Deck ID: ${context.deckId}`);
    }
    if (context.snapshot) {
      lines.push("", "Snapshot:", context.snapshot);
    }
  } else {
    if (context.noteIds.length > 0) {
      lines.push(
        `Selected notes: ${context.noteIds.length}`,
        `Note IDs: ${context.noteIds.join(", ")}`,
      );
    }
    if (context.query) {
      lines.push(`Active filter: ${context.query}`);
    }
  }
  lines.push("--- End context ---");
  return lines.join("\n");
}

/**
 * Turn a note read into a bounded snapshot. Each field is capped and the whole
 * snapshot is capped so a long note cannot flood the provider request.
 */
export function formatNoteSnapshot(note: {
  fields: Record<string, string>;
  tags?: string[];
  deck_id?: string | null;
}): string {
  const lines: string[] = [];
  if (note.deck_id) {
    lines.push(`Deck ID: ${note.deck_id}`);
  }
  if (note.tags && note.tags.length > 0) {
    lines.push(`Tags: ${note.tags.join(", ")}`);
  }
  for (const [name, value] of Object.entries(note.fields)) {
    if (value.trim() === "") {
      continue;
    }
    lines.push(`${name}: ${value.slice(0, MAX_CONTEXT_FIELD_CHARS)}`);
  }
  return lines.join("\n").slice(0, MAX_CONTEXT_SNAPSHOT_CHARS);
}
