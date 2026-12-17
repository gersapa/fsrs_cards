/**
 * Relative width of the Browse grammar field in the two-field search row. The
 * value is the keyword field's share of the available width; the meaning field
 * takes the rest. It is a profile-local convenience like column widths.
 */

import { profileStorage } from "../../shell/profileStorage";

export const SEARCH_SPLIT_STORAGE = "fsrs-cards.browse.search-split.v1";
export const MIN_SEARCH_SPLIT = 0.3;
export const MAX_SEARCH_SPLIT = 0.7;
export const DEFAULT_SEARCH_SPLIT = 0.5;

export function clampSearchSplit(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_SEARCH_SPLIT;
  }
  return Math.min(MAX_SEARCH_SPLIT, Math.max(MIN_SEARCH_SPLIT, value));
}

export function normalizeSearchSplit(value: unknown): number {
  return typeof value === "number" ? clampSearchSplit(value) : DEFAULT_SEARCH_SPLIT;
}

function storageOrNull(): Storage | null {
  return profileStorage();
}

export function loadSearchSplit(storage = storageOrNull()): number {
  if (!storage) {
    return DEFAULT_SEARCH_SPLIT;
  }
  try {
    const raw = storage.getItem(SEARCH_SPLIT_STORAGE);
    return raw === null ? DEFAULT_SEARCH_SPLIT : normalizeSearchSplit(JSON.parse(raw));
  } catch {
    return DEFAULT_SEARCH_SPLIT;
  }
}

export function saveSearchSplit(
  value: number,
  storage = storageOrNull(),
): number {
  const normalized = clampSearchSplit(value);
  try {
    storage?.setItem(SEARCH_SPLIT_STORAGE, JSON.stringify(normalized));
  } catch {
    // Storage can be unavailable; the split then lasts this session.
  }
  return normalized;
}
