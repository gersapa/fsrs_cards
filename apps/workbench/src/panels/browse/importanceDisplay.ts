/**
 * Per-profile choice for how the Browser Importance column reads.
 *
 * `labels` (the default) shows the configured importance label, using the
 * nearest label for a fractional note average. `values` keeps the numeric
 * value. The column keeps the label-mode width in both modes.
 */

import { profileStorage } from "../../shell/profileStorage";

export type ImportanceTier = "a" | "b" | "c";
export type ImportanceDisplay = "labels" | "values";

const STORAGE_KEY = "fsrs-cards.browse.importance-display.v1";
const LEGACY_STORAGE_KEY = "fsrs-cards.browse.priority-display.v1";

export const DEFAULT_IMPORTANCE_DISPLAY: ImportanceDisplay = "labels";

export function normalizeImportanceDisplay(value: unknown): ImportanceDisplay {
  return value === "values" || value === "numbers" ? "values" : "labels";
}

function parseDisplay(raw: string | null): ImportanceDisplay | null {
  if (raw === null) {
    return null;
  }
  try {
    return normalizeImportanceDisplay(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function loadImportanceDisplay(
  storage = profileStorage(),
): ImportanceDisplay {
  if (!storage) {
    return DEFAULT_IMPORTANCE_DISPLAY;
  }
  try {
    const raw =
      storage.getItem(STORAGE_KEY) ?? storage.getItem(LEGACY_STORAGE_KEY);
    return parseDisplay(raw) ?? DEFAULT_IMPORTANCE_DISPLAY;
  } catch {
    return DEFAULT_IMPORTANCE_DISPLAY;
  }
}

export function saveImportanceDisplay(
  value: ImportanceDisplay,
  storage = profileStorage(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify(normalizeImportanceDisplay(value)),
    );
  } catch {
    // Storage can be unavailable; the choice then lasts this session.
  }
}
