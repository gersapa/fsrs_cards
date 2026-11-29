import type { RecycleBinEntryOut } from "@fsrs-cards/api-client";

export type RecycleBinKindFilter = "all" | "notes" | "cards";

export type RecycleBinConfirm =
  | { kind: "purge"; noteIds: string[]; cardIds: string[] }
  | { kind: "empty"; notes: number; cards: number };

export interface RecycleBinActions {
  noteIds: string[];
  cardIds: string[];
  restoreNoteIds: string[];
  restoreCardIds: string[];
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
  const restoreNoteIds = noteEntries
    .filter((entry) => entry.blocked_reason === null)
    .map((entry) => entry.id);
  const restoreCardIds = cardEntries
    .filter((entry) => entry.blocked_reason === null)
    .map((entry) => entry.id);
  return {
    noteIds: noteEntries.map((entry) => entry.id),
    cardIds: cardEntries.map((entry) => entry.id),
    restoreNoteIds,
    restoreCardIds,
    blockedCount: chosen.length - restoreNoteIds.length - restoreCardIds.length,
    canRestore: restoreNoteIds.length + restoreCardIds.length > 0,
    canPurge: chosen.length > 0,
  };
}

export function purgeConfirmation(
  notes: number,
  cards: number,
): { title: string; message: string; confirmLabel: string } {
  const parts: string[] = [];
  if (notes > 0) {
    parts.push(`${notes} note${notes === 1 ? "" : "s"}`);
  }
  if (cards > 0) {
    parts.push(`${cards} card${cards === 1 ? "" : "s"}`);
  }
  const what = parts.join(" and ");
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
): { title: string; message: string; confirmLabel: string } {
  const parts: string[] = [];
  if (notes > 0) {
    parts.push(`${notes} note${notes === 1 ? "" : "s"}`);
  }
  if (cards > 0) {
    parts.push(`${cards} card${cards === 1 ? "" : "s"}`);
  }
  return {
    title: "Empty Recycle Bin?",
    message:
      `Permanently delete ${parts.join(" and ") || "every item"}? ` +
      "This also erases their review history, statistics, and session records. " +
      "This cannot be undone.",
    confirmLabel: "Empty Recycle Bin",
  };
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
