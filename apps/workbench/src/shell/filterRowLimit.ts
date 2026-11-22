/** Profile-local cap on how many rows the Browse filter strip shows. */

import { profileStorage } from "./profileStorage";

export const FILTER_ROW_LIMIT_KEY = "fsrs-cards.browse.filter-row-limit.v1";
export const DEFAULT_FILTER_ROW_LIMIT = 10;
export const MIN_FILTER_ROW_LIMIT = 5;
export const MAX_FILTER_ROW_LIMIT = 20;

export function clampFilterRowLimit(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_FILTER_ROW_LIMIT;
  }
  return Math.min(
    MAX_FILTER_ROW_LIMIT,
    Math.max(MIN_FILTER_ROW_LIMIT, Math.round(value)),
  );
}

export function loadFilterRowLimit(
  storage: Storage | null = profileStorage(),
): number {
  if (storage === null) {
    return DEFAULT_FILTER_ROW_LIMIT;
  }
  try {
    const raw = storage.getItem(FILTER_ROW_LIMIT_KEY);
    if (raw === null) {
      return DEFAULT_FILTER_ROW_LIMIT;
    }
    return clampFilterRowLimit(Number(raw));
  } catch {
    return DEFAULT_FILTER_ROW_LIMIT;
  }
}

export function saveFilterRowLimit(
  value: number,
  storage: Storage | null = profileStorage(),
): number {
  const clamped = clampFilterRowLimit(value);
  if (storage !== null) {
    try {
      storage.setItem(FILTER_ROW_LIMIT_KEY, String(clamped));
    } catch {
      // Storage can be unavailable; the setting simply does not persist.
    }
  }
  return clamped;
}
