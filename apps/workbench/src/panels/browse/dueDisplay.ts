/**
 * Per-profile choice for what the Browser Due column shows.
 *
 * `date` is the default: the due calendar date (learning/relearning keep their
 * clock time). `days` shows only the relative offset. The two are mutually
 * exclusive in the cell. The column width does not change with the mode.
 */

import { profileStorage } from "../../shell/profileStorage";

export type DueDisplay = "date" | "days";

const STORAGE_KEY = "fsrs-cards.browse.due-display.v1";

export const DEFAULT_DUE_DISPLAY: DueDisplay = "date";

export function normalizeDueDisplay(value: unknown): DueDisplay {
  return value === "days" ? "days" : "date";
}

export function loadDueDisplay(
  storage = profileStorage(),
): DueDisplay {
  if (!storage) {
    return DEFAULT_DUE_DISPLAY;
  }
  try {
    const raw = storage.getItem(STORAGE_KEY);
    return raw === null
      ? DEFAULT_DUE_DISPLAY
      : normalizeDueDisplay(JSON.parse(raw));
  } catch {
    return DEFAULT_DUE_DISPLAY;
  }
}

export function saveDueDisplay(
  value: DueDisplay,
  storage = profileStorage(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(normalizeDueDisplay(value)));
  } catch {
    // Storage can be unavailable; the choice then lasts this session.
  }
}
