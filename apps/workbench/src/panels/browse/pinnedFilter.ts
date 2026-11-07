/**
 * The optional “Pinned” Browse filter. It is a profile-local convenience like
 * live search and saved searches: a grammar string that stays applied when the
 * search box is cleared and scopes semantic search.
 */

export const PINNED_FILTER_STORAGE = "fsrs-cards.browse.pinned-filter.v1";
const MAX_LENGTH = 1_000;

export function normalizePinnedFilter(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, MAX_LENGTH) : "";
}

function storageOrNull(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

let current: string | null = null;
const listeners = new Set<() => void>();

export function loadPinnedFilter(storage = storageOrNull()): string {
  if (!storage) {
    return "";
  }
  try {
    const raw = storage.getItem(PINNED_FILTER_STORAGE);
    if (raw === null) {
      return "";
    }
    return normalizePinnedFilter(JSON.parse(raw));
  } catch {
    return "";
  }
}

export function getPinnedFilter(): string {
  current ??= loadPinnedFilter();
  return current;
}

export function savePinnedFilter(next: string): string {
  const normalized = normalizePinnedFilter(next);
  current = normalized;
  try {
    globalThis.localStorage?.setItem(
      PINNED_FILTER_STORAGE,
      JSON.stringify(normalized),
    );
  } catch {
    // Storage can be unavailable; the pin then lasts this session.
  }
  for (const listener of listeners) {
    listener();
  }
  return normalized;
}

export function subscribePinnedFilter(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
