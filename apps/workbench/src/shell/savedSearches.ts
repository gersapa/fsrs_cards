/**
 * Saved searches live in this browser profile only, like other browser-local
 * conveniences. They hold no card content and are shared by the Browser and
 * the Transfer export scopes.
 */

import { profileStorage } from "./profileStorage";
import { normalizeRsd, type RsdCondition } from "./rsd";

export interface SavedSearch {
  name: string;
  /** Browser search grammar. Transfer uses this as its export scope. */
  query: string;
  /**
   * Optional semantic description. The export API has no semantic scope, so a
   * saved search with a meaning is a Browse-only view.
   */
  semantic?: string;
  /** Optional derived RSD scope stored beside the query. */
  rsd?: RsdCondition;
}

const SEARCHES_KEY = "fsrs-cards.browse.saved-searches";

function storageOrNull(): Storage | null {
  return profileStorage();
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
    const semantic =
      typeof candidate.semantic === "string"
        ? candidate.semantic.trim()
        : "";
    const rsd = normalizeRsd(candidate.rsd);
    searches.push({
      name,
      query: candidate.query.trim(),
      ...(semantic === "" ? {} : { semantic }),
      ...(rsd === null ? {} : { rsd }),
    });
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
  semantic = "",
  rsd: RsdCondition | null = null,
): SavedSearch[] {
  const trimmed = name.trim();
  if (trimmed === "") {
    return searches;
  }
  const without = searches.filter((search) => search.name !== trimmed);
  const meaning = semantic.trim();
  const condition = normalizeRsd(rsd);
  return [
    ...without,
    {
      name: trimmed,
      query: query.trim(),
      ...(meaning === "" ? {} : { semantic: meaning }),
      ...(condition === null ? {} : { rsd: condition }),
    },
  ];
}

export function removeSavedSearch(
  searches: SavedSearch[],
  name: string,
): SavedSearch[] {
  return searches.filter((search) => search.name !== name);
}

/** Returns the list unchanged when the new name is empty or already taken. */
export function renameSavedSearch(
  searches: SavedSearch[],
  oldName: string,
  newName: string,
): SavedSearch[] {
  const trimmed = newName.trim();
  if (trimmed === "" || !searches.some((search) => search.name === oldName)) {
    return searches;
  }
  const folded = trimmed.toLowerCase();
  if (
    searches.some(
      (search) =>
        search.name !== oldName && search.name.toLowerCase() === folded,
    )
  ) {
    return searches;
  }
  return searches.map((search) =>
    search.name === oldName ? { ...search, name: trimmed } : search,
  );
}

/**
 * Export scopes are grammar-only: the export API has no semantic path, so a
 * saved search with a meaning is a Browse-only view.
 */
export function grammarSavedSearches(searches: SavedSearch[]): SavedSearch[] {
  return searches.filter((search) => !search.semantic);
}
