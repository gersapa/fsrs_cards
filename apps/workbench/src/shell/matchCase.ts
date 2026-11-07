/**
 * The per-profile “Match case” search preference.
 *
 * Off (the default) folds text with `casefold()`; on matches the raw stored
 * text. Kept in the shell so Browse and Quick Search share one value.
 */

const STORAGE_KEY = "fsrs-cards.browse.match-case.v1";

const listeners = new Set<(value: boolean) => void>();

function storageOrNull(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function normalizeMatchCase(value: unknown): boolean {
  return value === true;
}

export function getMatchCase(storage = storageOrNull()): boolean {
  if (!storage) {
    return false;
  }
  try {
    const raw = storage.getItem(STORAGE_KEY);
    return raw === null ? false : normalizeMatchCase(JSON.parse(raw));
  } catch {
    return false;
  }
}

export function setMatchCase(
  value: boolean,
  storage = storageOrNull(),
): void {
  const next = normalizeMatchCase(value);
  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage can be unavailable; the choice then lasts this session.
    }
  }
  for (const listener of listeners) {
    listener(next);
  }
}

export function subscribeMatchCase(
  listener: (value: boolean) => void,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
