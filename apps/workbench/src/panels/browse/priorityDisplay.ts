/**
 * Per-profile choice for how the Browser Priority column reads.
 *
 * `labels` (the default) shows the configured priority label, using the
 * nearest label for a fractional note average. `numbers` keeps the numeric
 * value. The column keeps the label-mode width in both modes.
 */

import { profileStorage } from "../../shell/profileStorage";

export type PriorityDisplay = "labels" | "numbers";

const STORAGE_KEY = "fsrs-cards.browse.priority-display.v1";

export const DEFAULT_PRIORITY_DISPLAY: PriorityDisplay = "labels";

export function normalizePriorityDisplay(value: unknown): PriorityDisplay {
  return value === "numbers" ? "numbers" : "labels";
}

export function loadPriorityDisplay(
  storage = profileStorage(),
): PriorityDisplay {
  if (!storage) {
    return DEFAULT_PRIORITY_DISPLAY;
  }
  try {
    const raw = storage.getItem(STORAGE_KEY);
    return raw === null
      ? DEFAULT_PRIORITY_DISPLAY
      : normalizePriorityDisplay(JSON.parse(raw));
  } catch {
    return DEFAULT_PRIORITY_DISPLAY;
  }
}

export function savePriorityDisplay(
  value: PriorityDisplay,
  storage = profileStorage(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify(normalizePriorityDisplay(value)),
    );
  } catch {
    // Storage can be unavailable; the choice then lasts this session.
  }
}
