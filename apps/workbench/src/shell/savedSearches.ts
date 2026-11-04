/**
 * Saved searches live in this browser profile only, like other browser-local
 * conveniences. They hold no card content and are shared by the Browser and
 * the Transfer export scopes.
 */
export interface SavedSearch {
  name: string;
  query: string;
}

const SEARCHES_KEY = "fsrs-cards.browse.saved-searches";

function storageOrNull(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function isSavedSearch(value: unknown): value is SavedSearch {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as SavedSearch).name === "string" &&
    typeof (value as SavedSearch).query === "string" &&
    (value as SavedSearch).name.trim() !== ""
  );
}

export function normalizeSavedSearches(value: unknown): SavedSearch[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const searches: SavedSearch[] = [];
  for (const candidate of value) {
    if (!isSavedSearch(candidate)) {
      continue;
    }
    const name = candidate.name.trim();
    if (seen.has(name)) {
      continue;
    }
    seen.add(name);
    searches.push({ name, query: candidate.query.trim() });
  }
  return searches;
}

export function loadSavedSearches(storage = storageOrNull()): SavedSearch[] {
  if (!storage) {
    return [];
  }
  try {
    const raw = storage.getItem(SEARCHES_KEY);
    return raw === null ? [] : normalizeSavedSearches(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveSavedSearches(
  searches: SavedSearch[],
  storage = storageOrNull(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(SEARCHES_KEY, JSON.stringify(normalizeSavedSearches(searches)));
  } catch {
    // Storage can be unavailable; the list simply does not persist.
  }
}

export function addSavedSearch(
  searches: SavedSearch[],
  name: string,
  query: string,
): SavedSearch[] {
  const trimmed = name.trim();
  if (trimmed === "") {
    return searches;
  }
  const without = searches.filter((search) => search.name !== trimmed);
  return [...without, { name: trimmed, query: query.trim() }];
}

export function removeSavedSearch(
  searches: SavedSearch[],
  name: string,
): SavedSearch[] {
  return searches.filter((search) => search.name !== name);
}
