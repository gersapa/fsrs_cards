import type { RecycleBinEntryOut } from "@fsrs-cards/api-client";

export type RecycleBinKindFilter = "all" | "notes" | "cards" | "documents";

export type RecycleBinConfirm =
  | {
      kind: "purge";
      noteIds: string[];
      cardIds: string[];
      documentIds: string[];
    }
  | { kind: "empty"; notes: number; cards: number; documents: number };

export interface RecycleBinActions {
  noteIds: string[];
  cardIds: string[];
  documentIds: string[];
  restoreNoteIds: string[];
  restoreCardIds: string[];
  restoreDocumentIds: string[];
  blockedCount: number;
  canRestore: boolean;
  canPurge: boolean;
}

export function entryKey(entry: Pick<RecycleBinEntryOut, "kind" | "id">): string {
  return `${entry.kind}:${entry.id}`;
}

export function selectedEntries(
  entries: readonly RecycleBinEntryOut[],
  selected: readonly string[],
): RecycleBinEntryOut[] {
  const chosen = new Set(selected);
  return entries.filter((entry) => chosen.has(entryKey(entry)));
}

export function binActions(
  entries: readonly RecycleBinEntryOut[],
  selected: readonly string[],
): RecycleBinActions {
  const chosen = selectedEntries(entries, selected);
  const noteEntries = chosen.filter((entry) => entry.kind === "note");
  const cardEntries = chosen.filter((entry) => entry.kind === "card");
  const documentEntries = chosen.filter((entry) => entry.kind === "document");
  const restoreNoteIds = noteEntries
    .filter((entry) => entry.blocked_reason === null)
    .map((entry) => entry.id);
  const restoreCardIds = cardEntries
    .filter((entry) => entry.blocked_reason === null)
    .map((entry) => entry.id);
  const restoreDocumentIds = documentEntries
    .filter((entry) => entry.blocked_reason === null)
    .map((entry) => entry.id);
  return {
    noteIds: noteEntries.map((entry) => entry.id),
    cardIds: cardEntries.map((entry) => entry.id),
    documentIds: documentEntries.map((entry) => entry.id),
    restoreNoteIds,
    restoreCardIds,
    restoreDocumentIds,
    blockedCount:
      chosen.length -
      restoreNoteIds.length -
      restoreCardIds.length -
      restoreDocumentIds.length,
    canRestore:
      restoreNoteIds.length +
        restoreCardIds.length +
        restoreDocumentIds.length >
      0,
    canPurge: chosen.length > 0,
  };
}

function countParts(
  notes: number,
  cards: number,
  documents: number,
): string[] {
  const parts: string[] = [];
  if (notes > 0) {
    parts.push(`${notes} note${notes === 1 ? "" : "s"}`);
  }
  if (cards > 0) {
    parts.push(`${cards} card${cards === 1 ? "" : "s"}`);
  }
  if (documents > 0) {
    parts.push(`${documents} document${documents === 1 ? "" : "s"}`);
  }
  return parts;
}

function joinParts(parts: string[]): string {
  if (parts.length <= 1) {
    return parts.join("");
  }
  if (parts.length === 2) {
    return `${parts[0]} and ${parts[1]}`;
  }
  return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

export function purgeConfirmation(
  notes: number,
  cards: number,
  documents = 0,
): { title: string; message: string; confirmLabel: string } {
  const what = joinParts(countParts(notes, cards, documents));
  return {
    title: "Delete permanently?",
    message:
      `Permanently delete ${what || "the selected items"}? ` +
      "This also erases their review history, statistics, and session records. " +
      "This cannot be undone.",
    confirmLabel: "Delete permanently",
  };
}

export function emptyConfirmation(
  notes: number,
  cards: number,
  documents = 0,
): { title: string; message: string; confirmLabel: string } {
  const parts = countParts(notes, cards, documents);
  return {
    title: "Empty Recycle Bin?",
    message:
      `Permanently delete ${joinParts(parts) || "every item"}? ` +
      "This also erases their review history, statistics, and session records. " +
      "This cannot be undone.",
    confirmLabel: "Empty Recycle Bin",
  };
}

export function kindLabel(kind: RecycleBinEntryOut["kind"]): string {
  if (kind === "note") {
    return "Note";
  }
  if (kind === "card") {
    return "Card";
  }
  return "Document";
}

export function blockedLabel(reason: string | null): string | null {
  if (reason === "deck_deleted") {
    return "Restore blocked: its deck was deleted.";
  }
  if (reason === "template_removed") {
    return "Restore blocked: its card type was removed.";
  }
  if (reason === "note_deleted") {
    return "Restore blocked: its note is still in the bin.";
  }
  if (reason === "card_exists") {
    return "Restore blocked: the note already has a card of this type.";
  }
  return null;
}

export function deletedLabel(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function pruneSelection(
  entries: readonly RecycleBinEntryOut[],
  selected: readonly string[],
): string[] {
  const available = new Set(entries.map(entryKey));
  return selected.filter((key) => available.has(key));
}
