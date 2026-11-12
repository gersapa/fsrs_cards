export const NOTE_TYPE_LIST_WIDTH_KEY = "fsrs-cards.note-types.list-width.v1";
export const DEFAULT_NOTE_TYPE_LIST_WIDTH = 300;
export const MIN_NOTE_TYPE_LIST_WIDTH = 200;
export const MAX_NOTE_TYPE_LIST_WIDTH = 520;

export interface NoteTypeListWidthStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Keep a dragged width inside the supported range and the available pane. */
export function clampNoteTypeListWidth(
  width: number,
  max = MAX_NOTE_TYPE_LIST_WIDTH,
): number {
  const limit = Math.max(MIN_NOTE_TYPE_LIST_WIDTH, max);
  if (!Number.isFinite(width)) {
    return Math.min(
      DEFAULT_NOTE_TYPE_LIST_WIDTH,
      limit,
    );
  }
  return Math.min(
    limit,
    Math.max(MIN_NOTE_TYPE_LIST_WIDTH, Math.round(width)),
  );
}

function browserStorage(): NoteTypeListWidthStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readNoteTypeListWidth(
  storage: NoteTypeListWidthStorage | null = browserStorage(),
  max = MAX_NOTE_TYPE_LIST_WIDTH,
): number {
  try {
    const raw = storage?.getItem(NOTE_TYPE_LIST_WIDTH_KEY);
    if (raw === null || raw === undefined || raw.trim() === "") {
      return clampNoteTypeListWidth(DEFAULT_NOTE_TYPE_LIST_WIDTH, max);
    }
    const parsed = Number.parseInt(raw, 10);
    return clampNoteTypeListWidth(
      Number.isFinite(parsed) ? parsed : DEFAULT_NOTE_TYPE_LIST_WIDTH,
      max,
    );
  } catch {
    return clampNoteTypeListWidth(DEFAULT_NOTE_TYPE_LIST_WIDTH, max);
  }
}

export function saveNoteTypeListWidth(
  width: number,
  storage: NoteTypeListWidthStorage | null = browserStorage(),
): void {
  try {
    storage?.setItem(
      NOTE_TYPE_LIST_WIDTH_KEY,
      String(clampNoteTypeListWidth(width)),
    );
  } catch {
    // Storage can be unavailable (private windows, blocked site data).
  }
}
