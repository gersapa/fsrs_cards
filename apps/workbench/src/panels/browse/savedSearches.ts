import {
  BROWSE_COLUMNS,
  DEFAULT_VISIBLE_COLUMNS,
  isFieldColumnId,
  type BrowseColumnId,
  type BrowseColumnKey,
} from "./browseUtils";
import { profileStorage } from "../../shell/profileStorage";

// Saved searches moved to the shell so the Transfer panel can offer them as
// export scopes without importing another panel. Re-exported here to keep the
// Browser's existing imports stable.
export {
  addSavedSearch,
  grammarSavedSearches,
  loadSavedSearches,
  normalizeSavedSearches,
  removeSavedSearch,
  renameSavedSearch,
  saveSavedSearches,
  type SavedSearch,
} from "../../shell/savedSearches";

const COLUMNS_KEY = "fsrs-cards.browse.columns";

const LEGACY_DEFAULT_COLUMNS: BrowseColumnId[] = [
  "sort_field",
  "answer",
  "card",
  "deck",
  "due",
];

function isLegacyDefault(columns: BrowseColumnKey[]): boolean {
  return (
    columns.length === LEGACY_DEFAULT_COLUMNS.length &&
    LEGACY_DEFAULT_COLUMNS.every((id, index) => columns[index] === id)
  );
}

function storageOrNull(): Storage | null {
  return profileStorage();
}

function isColumnId(value: unknown): value is BrowseColumnKey {
  return (
    typeof value === "string" &&
    (BROWSE_COLUMNS.some((column) => column.id === value) ||
      isFieldColumnId(value))
  );
}

/** Column ids renamed by format v3; keep an existing profile's layout. */
const LEGACY_COLUMN_IDS: Record<string, BrowseColumnId> = {
  priority: "importance",
};

export function normalizeColumns(value: unknown): BrowseColumnKey[] {
  if (!Array.isArray(value)) {
    return [...DEFAULT_VISIBLE_COLUMNS];
  }
  const ids: BrowseColumnKey[] = [];
  for (const candidate of value) {
    const resolved =
      typeof candidate === "string"
        ? (LEGACY_COLUMN_IDS[candidate] ?? candidate)
        : candidate;
    if (isColumnId(resolved) && !ids.includes(resolved)) {
      ids.push(resolved);
    }
  }
  return isLegacyDefault(ids) ? [...DEFAULT_VISIBLE_COLUMNS] : ids;
}

export function loadVisibleColumns(
  storage = storageOrNull(),
): BrowseColumnKey[] {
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
  columns: BrowseColumnKey[],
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
