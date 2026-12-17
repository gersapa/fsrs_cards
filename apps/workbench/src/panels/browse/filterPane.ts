/**
 * Browser filter-pane width.
 *
 * A per-profile UI preference like the column widths and the editor pane
 * geometry. It holds no library content and never reaches the backend. The
 * default matches the pane's original 230px basis; the separator itself stays
 * a 1px border so the layout is unchanged until the user drags it.
 */

import { profileStorage } from "../../shell/profileStorage";

export const DEFAULT_FILTER_WIDTH = 230;
export const MIN_FILTER_WIDTH = 150;
export const MAX_FILTER_WIDTH = 480;

/** The table always keeps at least this much room while the pane is dragged. */
export const MIN_TABLE_WIDTH = 240;

const STORAGE_KEY = "fsrs-cards.browse.filter-width.v1";

function storageOrNull(): Storage | null {
  return profileStorage();
}

/**
 * Clamps to the allowed range. A narrower container can pass a smaller upper
 * bound; it never goes below the minimum pane width.
 */
export function clampFilterWidth(
  width: number,
  max = MAX_FILTER_WIDTH,
): number {
  if (!Number.isFinite(width)) {
    return DEFAULT_FILTER_WIDTH;
  }
  const upper = Math.max(
    MIN_FILTER_WIDTH,
    Math.min(MAX_FILTER_WIDTH, Math.round(max)),
  );
  return Math.min(upper, Math.max(MIN_FILTER_WIDTH, Math.round(width)));
}

export function loadFilterWidth(storage = storageOrNull()): number {
  if (!storage) {
    return DEFAULT_FILTER_WIDTH;
  }
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null || raw.trim() === "") {
      return DEFAULT_FILTER_WIDTH;
    }
    return clampFilterWidth(Number(raw));
  } catch {
    return DEFAULT_FILTER_WIDTH;
  }
}

export function saveFilterWidth(
  width: number,
  storage = storageOrNull(),
): number {
  const normalized = clampFilterWidth(width);
  try {
    storage?.setItem(STORAGE_KEY, String(normalized));
  } catch {
    // Storage can be unavailable; the width then lasts this session.
  }
  return normalized;
}
