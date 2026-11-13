import type {
  BrowserRowOut,
  NoteTypeOut,
} from "@fsrs-cards/api-client";

import { fieldDisplayText } from "../../noteTypes/fieldText";

/** A local, structural view of a semantic retrieval hit. */
export interface SemanticHit {
  note_id: string;
  deck_id: string;
  note_type: string;
  fields: Record<string, string>;
  tags: string[];
  score: number;
}

export type QuickResult =
  | {
      kind: "card";
      id: string;
      cardId: string;
      noteId: string;
      primary: string;
      secondary: string;
      row: BrowserRowOut;
    }
  | {
      kind: "note";
      id: string;
      noteId: string;
      primary: string;
      secondary: string;
      hit: SemanticHit;
      match: { rank: number; score: number };
    };

export function browserRowToResult(row: BrowserRowOut): QuickResult {
  return {
    kind: "card",
    id: row.card_id,
    cardId: row.card_id,
    noteId: row.note_id,
    primary: fieldDisplayText(row.sort_field),
    secondary: fieldDisplayText(row.answer),
    row,
  };
}

function noteTypeSortFieldName(noteType: NoteTypeOut | undefined): string | null {
  if (!noteType) {
    return null;
  }
  return noteType.fields.find((field) => field.sort_field)?.name ?? null;
}

/** The main and second display fields for a note-level semantic hit. */
export function semanticFieldPair(
  hit: SemanticHit,
  noteTypes: Map<string, NoteTypeOut>,
): { primary: string; secondary: string } {
  const noteType = noteTypes.get(hit.note_type);
  const ordered = noteType
    ? noteType.fields.map((field) => field.name)
    : Object.keys(hit.fields);
  const sortName = noteTypeSortFieldName(noteType);
  const primaryName =
    sortName && hit.fields[sortName] !== undefined
      ? sortName
      : ordered.find((name) => (hit.fields[name] ?? "").trim() !== "") ??
        ordered[0] ??
        "";
  const primary = hit.fields[primaryName] ?? "";
  const secondaryName = ordered.find(
    (name) => name !== primaryName && (hit.fields[name] ?? "").trim() !== "",
  );
  return {
    primary: fieldDisplayText(primary),
    secondary: secondaryName
      ? fieldDisplayText(hit.fields[secondaryName] ?? "")
      : "",
  };
}

export function semanticHitToResult(
  hit: SemanticHit,
  noteTypes: Map<string, NoteTypeOut>,
  rank = 1,
): QuickResult {
  const { primary, secondary } = semanticFieldPair(hit, noteTypes);
  return {
    kind: "note",
    id: hit.note_id,
    noteId: hit.note_id,
    primary,
    secondary,
    hit,
    match: { rank, score: hit.score },
  };
}

export function dedupeCardIds(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

/** Selection ids for a contiguous range of result indices. */
export function rangeIds(
  results: readonly QuickResult[],
  from: number,
  to: number,
): Set<string> {
  if (results.length === 0) {
    return new Set();
  }
  const start = Math.max(0, Math.min(from, to));
  const end = Math.min(results.length - 1, Math.max(from, to));
  const ids = new Set<string>();
  for (let index = start; index <= end; index += 1) {
    const result = results[index];
    if (result) {
      ids.add(result.id);
    }
  }
  return ids;
}
