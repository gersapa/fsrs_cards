/**
 * The optional “Live” browse-search mode. It is a per-profile convenience like
 * saved searches, columns, and editor geometry, and holds no card content.
 */

/** How long typing must pause before the draft query is committed. */
export const LIVE_SEARCH_DELAY_MS = 200;

const STORAGE_KEY = "fsrs-cards.browse.live-search.v1";

export function normalizeLiveSearch(value: unknown): boolean {
  return value === true;
}

function storageOrNull(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadLiveSearch(storage = storageOrNull()): boolean {
  if (!storage) {
    return false;
  }
  try {
    const raw = storage.getItem(STORAGE_KEY);
    return raw === null ? false : normalizeLiveSearch(JSON.parse(raw));
  } catch {
    return false;
  }
}

export function saveLiveSearch(
  enabled: boolean,
  storage = storageOrNull(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(normalizeLiveSearch(enabled)));
  } catch {
    // Storage can be unavailable; the choice then lasts this session.
  }
}
