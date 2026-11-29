import type { BrowserRowOut } from "@fsrs-cards/api-client";

/**
 * Custom MIME for Browse card rows. It must stay distinct from `text/plain`,
 * which the sidebar section reorder and the deck tree already use.
 */
export const BROWSE_CARD_DRAG_TYPE = "application/x-fsrs-browse-cards";

export interface CardDragPayload {
  /** Card ids: flags apply per card. */
  cardIds: string[];
  /** Deduped note ids: deck and tags are note-level. */
  noteIds: string[];
}

/** The only row fields a drag needs; real BrowserRowOut rows satisfy it. */
type DragRow = Pick<BrowserRowOut, "card_id" | "note_id">;

/** The API's per-request cap for bulk card and note id lists. */
export const BULK_REQUEST_LIMIT = 500;

/** Split ids or changes into request-sized parts; a whole-match drag can exceed one. */
export function chunkBulk<T>(items: readonly T[]): T[][] {
  const parts: T[][] = [];
  for (let start = 0; start < items.length; start += BULK_REQUEST_LIMIT) {
    parts.push(items.slice(start, start + BULK_REQUEST_LIMIT));
  }
  return parts;
}

/**
 * Anki-style source selection: dragging a row that is already selected drags
 * the whole selection, otherwise only that row.
 */
export function dragRowsFor(
  row: DragRow,
  selectedRows: readonly DragRow[],
): DragRow[] {
  return selectedRows.some((selected) => selected.card_id === row.card_id)
    ? [...selectedRows]
    : [row];
}

export function dragPayloadForRows(
  rows: readonly DragRow[],
): CardDragPayload {
  const cardIds: string[] = [];
  const noteIds: string[] = [];
  for (const row of rows) {
    if (row.card_id !== "" && !cardIds.includes(row.card_id)) {
      cardIds.push(row.card_id);
    }
    if (row.note_id !== "" && !noteIds.includes(row.note_id)) {
      noteIds.push(row.note_id);
    }
  }
  return { cardIds, noteIds };
}

export function dragPayloadForRow(
  row: DragRow,
  selectedRows: readonly DragRow[],
): CardDragPayload {
  return dragPayloadForRows(dragRowsFor(row, selectedRows));
}

export function writeCardDrag(
  dataTransfer: DataTransfer,
  payload: CardDragPayload,
): void {
  dataTransfer.setData(BROWSE_CARD_DRAG_TYPE, JSON.stringify(payload));
}

/** `dragover` may only read `types`, not the payload. */
export function isCardDrag(dataTransfer: DataTransfer | null): boolean {
  if (dataTransfer === null) {
    return false;
  }
  return Array.from(dataTransfer.types ?? []).includes(BROWSE_CARD_DRAG_TYPE);
}

/** `drop` reads and validates the payload; malformed data is ignored. */
export function readCardDrag(
  dataTransfer: DataTransfer | null,
): CardDragPayload | null {
  if (dataTransfer === null) {
    return null;
  }
  let raw: string;
  try {
    raw = dataTransfer.getData(BROWSE_CARD_DRAG_TYPE);
  } catch {
    return null;
  }
  if (raw === "") {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) {
    return null;
  }
  const record = parsed as Record<string, unknown>;
  const cardIds = stringIds(record.cardIds);
  const noteIds = stringIds(record.noteIds);
  if (cardIds.length === 0 || noteIds.length === 0) {
    return null;
  }
  return { cardIds, noteIds };
}

function stringIds(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const ids: string[] = [];
  for (const candidate of value) {
    if (typeof candidate === "string" && candidate !== "" && !ids.includes(candidate)) {
      ids.push(candidate);
    }
  }
  return ids;
}

/** The subset of a drag that a drop will actually change. */
export interface DropPlan {
  cardIds: string[];
  noteIds: string[];
  cardCount: number;
  noteCount: number;
}

const EMPTY_PLAN: DropPlan = {
  cardIds: [],
  noteIds: [],
  cardCount: 0,
  noteCount: 0,
};

/** Flags are per card; cards already carrying the flag are skipped. */
export function planFlagDrop(
  rows: readonly BrowserRowOut[],
  payload: CardDragPayload,
  flag: number,
): DropPlan {
  const byCard = new Map(rows.map((row) => [row.card_id, row]));
  const cardIds = payload.cardIds.filter((cardId) => {
    const row = byCard.get(cardId);
    return row === undefined || row.flag !== flag;
  });
  if (cardIds.length === 0) {
    return EMPTY_PLAN;
  }
  const noteIds = [
    ...new Set(
      cardIds
        .map((cardId) => byCard.get(cardId)?.note_id)
        .filter((noteId): noteId is string => noteId !== undefined),
    ),
  ];
  return {
    cardIds,
    noteIds,
    cardCount: cardIds.length,
    noteCount: noteIds.length,
  };
}

/** Deck and tags are per note; only notes that would change are included. */
function planNoteDrop(
  rows: readonly BrowserRowOut[],
  payload: CardDragPayload,
  wouldChange: (row: BrowserRowOut) => boolean,
): DropPlan {
  const draggedCards = new Set(payload.cardIds);
  const draggedRows = rows.filter((row) => draggedCards.has(row.card_id));
  const noteIds: string[] = [];
  const cardIds: string[] = [];
  for (const noteId of payload.noteIds) {
    const noteRows = draggedRows.filter((row) => row.note_id === noteId);
    if (noteRows.length === 0) {
      // The page changed under the drag; the stale note is not forwarded.
      continue;
    }
    if (!noteRows.some(wouldChange)) {
      continue;
    }
    noteIds.push(noteId);
    cardIds.push(...noteRows.map((row) => row.card_id));
  }
  if (noteIds.length === 0) {
    return EMPTY_PLAN;
  }
  return {
    cardIds,
    noteIds,
    cardCount: cardIds.length,
    noteCount: noteIds.length,
  };
}

export function planDeckDrop(
  rows: readonly BrowserRowOut[],
  payload: CardDragPayload,
  deckId: string,
): DropPlan {
  return planNoteDrop(rows, payload, (row) => row.deck_id !== deckId);
}

/** Tag names are compared exactly first, then case-insensitively. */
export function planTagDrop(
  rows: readonly BrowserRowOut[],
  payload: CardDragPayload,
  tag: string,
): DropPlan {
  const needle = tag.toLowerCase();
  const hasTag = (row: BrowserRowOut) =>
    row.tags.some(
      (name) => name === tag || name.toLowerCase() === needle,
    );
  return planNoteDrop(rows, payload, (row) => !hasTag(row));
}
