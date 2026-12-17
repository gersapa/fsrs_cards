/**
 * Browser-profile preferences owned by the Browse pane that are not part of
 * the search or editor geometry: whether the filter sidebar is visible.
 */

import { profileStorage } from "../../shell/profileStorage";

const FILTERS_KEY = "fsrs-cards.browse.filters-visible.v1";

function storageOrNull(): Storage | null {
  return profileStorage();
}

export function normalizeFiltersVisible(value: unknown): boolean {
  return value === false ? false : true;
}

export function loadFiltersVisible(storage = storageOrNull()): boolean {
  if (!storage) {
    return true;
  }
  try {
    const raw = storage.getItem(FILTERS_KEY);
    return raw === null ? true : normalizeFiltersVisible(JSON.parse(raw));
  } catch {
    return true;
  }
}

export function saveFiltersVisible(
  visible: boolean,
  storage = storageOrNull(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(FILTERS_KEY, JSON.stringify(visible));
  } catch {
    // Storage can be unavailable; the choice simply does not persist.
  }
}
