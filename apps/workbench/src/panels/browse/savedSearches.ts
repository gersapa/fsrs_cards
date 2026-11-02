import { DEFAULT_VISIBLE_COLUMNS, type BrowseColumnId } from "./browseUtils";

/**
 * Saved searches and visible columns live in this browser profile only, like
 * other browser-local conveniences. They hold no card content.
 */
export interface SavedSearch {
  name: string;
  query: string;
}

const SEARCHES_KEY = "fsrs-cards.browse.saved-searches";
const COLUMNS_KEY = "fsrs-cards.browse.columns";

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

function isColumnId(value: unknown): value is BrowseColumnId {
  return typeof value === "string" && value !== "";
}

export function normalizeColumns(value: unknown): BrowseColumnId[] {
  if (!Array.isArray(value)) {
    return [...DEFAULT_VISIBLE_COLUMNS];
  }
  const ids: BrowseColumnId[] = [];
  for (const candidate of value) {
    if (isColumnId(candidate) && !ids.includes(candidate)) {
      ids.push(candidate);
    }
  }
  return ids.length === 0 ? [...DEFAULT_VISIBLE_COLUMNS] : ids;
}

export function loadVisibleColumns(
  storage = storageOrNull(),
): BrowseColumnId[] {
  if (!storage) {
    return [...DEFAULT_VISIBLE_COLUMNS];
  }
  try {
    const raw = storage.getItem(COLUMNS_KEY);
    return raw === null
      ? [...DEFAULT_VISIBLE_COLUMNS]
      : normalizeColumns(JSON.parse(raw));
  } catch {
    return [...DEFAULT_VISIBLE_COLUMNS];
  }
}

export function saveVisibleColumns(
  columns: BrowseColumnId[],
  storage = storageOrNull(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(COLUMNS_KEY, JSON.stringify(normalizeColumns(columns)));
  } catch {
    // Storage can be unavailable; the choice simply does not persist.
  }
}
