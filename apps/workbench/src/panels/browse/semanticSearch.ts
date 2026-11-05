/**
 * The optional “Semantic” browse-search mode. It is a per-profile convenience like
 * live search, saved searches, and columns, and holds no card content.
 */

const STORAGE_KEY = "fsrs-cards.browse.semantic-search.v1";

export function normalizeSemanticSearch(value: unknown): boolean {
  return value === true;
}

function storageOrNull(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadSemanticSearch(storage = storageOrNull()): boolean {
  if (!storage) {
    return false;
  }
  try {
    const raw = storage.getItem(STORAGE_KEY);
    return raw === null ? false : normalizeSemanticSearch(JSON.parse(raw));
  } catch {
    return false;
  }
}

export function saveSemanticSearch(
  enabled: boolean,
  storage = storageOrNull(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(normalizeSemanticSearch(enabled)));
  } catch {
    // Storage can be unavailable; the choice then lasts this session.
  }
}
