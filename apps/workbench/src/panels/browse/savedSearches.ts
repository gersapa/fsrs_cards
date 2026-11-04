import { DEFAULT_VISIBLE_COLUMNS, type BrowseColumnId } from "./browseUtils";

// Saved searches moved to the shell so the Transfer panel can offer them as
// export scopes without importing another panel. Re-exported here to keep the
// Browser's existing imports stable.
export {
  addSavedSearch,
  loadSavedSearches,
  normalizeSavedSearches,
  removeSavedSearch,
  saveSavedSearches,
  type SavedSearch,
} from "../../shell/savedSearches";

const COLUMNS_KEY = "fsrs-cards.browse.columns";

function storageOrNull(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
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
