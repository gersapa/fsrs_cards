/**
 * Browser frozen-column state and the visible cells that belong to the frozen
 * left region.
 *
 * The pin is stored as the right-most frozen column. Hiding it falls back to
 * the visible columns before it, so the table never freezes a hidden column.
 */

import { BROWSE_COLUMNS, isFieldColumnId } from "./browseUtils";
import type { BrowseWidthKey } from "./columnWidths";
import { profileStorage } from "../../shell/profileStorage";

export type BrowseCellKey = BrowseWidthKey;

export const PINNED_COLUMN_KEY = "fsrs-cards.browse.pinned-column.v1";

function storageOrNull(): Storage | null {
  return profileStorage();
}

export function normalizePinnedColumn(
  value: unknown,
): BrowseCellKey | null {
  if (value === "match") {
    return "match";
  }
  const resolved = value === "priority" ? "importance" : value;
  if (
    typeof resolved === "string" &&
    (BROWSE_COLUMNS.some((column) => column.id === resolved) ||
      isFieldColumnId(resolved))
  ) {
    return resolved as BrowseCellKey;
  }
  return null;
}

export function loadPinnedColumn(
  storage = storageOrNull(),
): BrowseCellKey | null {
  if (!storage) {
    return null;
  }
  try {
    const raw = storage.getItem(PINNED_COLUMN_KEY);
    return raw === null ? null : normalizePinnedColumn(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function savePinnedColumn(
  value: BrowseCellKey | null,
  storage = storageOrNull(),
): void {
  if (!storage) {
    return;
  }
  try {
    const normalized = normalizePinnedColumn(value);
    if (normalized === null) {
      storage.removeItem(PINNED_COLUMN_KEY);
    } else {
      storage.setItem(PINNED_COLUMN_KEY, JSON.stringify(normalized));
    }
  } catch {
    // Storage can be unavailable; the pin simply does not persist.
  }
}

/**
 * Visible cells at or before the pinned column in the full column order.
 * A hidden pinned column freezes the visible cells before it; if none remain,
 * the set is empty.
 */
export function visiblePinnedCells(
  pinned: BrowseCellKey | null,
  visible: readonly BrowseCellKey[],
  allOrder: readonly BrowseCellKey[],
): Set<BrowseCellKey> {
  if (pinned === null) {
    return new Set();
  }
  const pinOrder = allOrder.indexOf(pinned);
  if (pinOrder < 0) {
    return new Set();
  }
  const result = new Set<BrowseCellKey>();
  for (const key of visible) {
    const order = allOrder.indexOf(key);
    if (order >= 0 && order <= pinOrder) {
      result.add(key);
    }
  }
  return result;
}
