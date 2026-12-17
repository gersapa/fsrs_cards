/**
 * Browser column widths, stored per browser profile.
 *
 * Widths are keyed by column id so hiding and re-showing a column keeps its
 * chosen size. The values are normalized on every read and write.
 */

import { profileStorage } from "../../shell/profileStorage";

import {
  BROWSE_COLUMNS,
  isFieldColumnId,
  type BrowseColumnKey,
} from "./browseUtils";

export type BrowseWidthKey = BrowseColumnKey | "match";

export const COLUMN_WIDTHS_KEY = "fsrs-cards.browse.column-widths.v1";
/** 3ch of content plus the 8px cell padding on each side. */
export const MIN_COLUMN_WIDTH = 37;
export const MAX_COLUMN_WIDTH = 800;
export const CHAR_WIDTH = 7;
export const CELL_PADDING_X = 8;

export const DEFAULT_COLUMN_WIDTHS: Record<BrowseWidthKey, number> = {
  ...Object.fromEntries(
    BROWSE_COLUMNS.map((column) => [column.id, columnMinWidth(column.id)]),
  ),
  match: columnMinWidth("match"),
} as Record<BrowseWidthKey, number>;

/** The previous numeric defaults, migrated once to the new minimum defaults. */
const LEGACY_DEFAULT_WIDTHS: Partial<Record<BrowseWidthKey, number>> = {
  importance: 56,
  retention: 56,
  interval: 64,
  reps: 56,
  reviews: 56,
  lapses: 56,
  postponed: 56,
  retrievability: 56,
  difficulty: 56,
  easyness: 56,
  stability: 72,
  time_average: 70,
};

/** The old fixed Sort Field default; treat it as "use the fill width". */
const LEGACY_FILL_WIDTHS: Partial<Record<BrowseWidthKey, number>> = {
  sort_field: 200,
};

export function columnMinWidth(key: BrowseWidthKey): number {
  if (key === "match") {
    return Math.round(4 * CHAR_WIDTH + 2 * CELL_PADDING_X);
  }
  if (isFieldColumnId(key)) {
    return Math.round(20 * CHAR_WIDTH + 2 * CELL_PADDING_X);
  }
  const column = BROWSE_COLUMNS.find((candidate) => candidate.id === key);
  const minChars = column?.minChars ?? 3;
  return Math.round(minChars * CHAR_WIDTH + 2 * CELL_PADDING_X);
}

/**
 * The width Sort Field takes when it has no custom width: the pane space left
 * after every other visible column, never below its 12ch minimum.
 */
export function fillSortFieldWidth(
  available: number,
  otherWidths: number,
  minWidth: number,
): number {
  if (!Number.isFinite(available) || available <= 0) {
    return minWidth;
  }
  return Math.max(minWidth, Math.round(available - otherWidths));
}

function storageOrNull(): Storage | null {
  return profileStorage();
}

export function clampColumnWidth(
  value: unknown,
  fallback: number,
  key?: BrowseWidthKey,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  const minimum = key ? columnMinWidth(key) : MIN_COLUMN_WIDTH;
  return Math.min(
    MAX_COLUMN_WIDTH,
    Math.max(minimum, Math.round(value)),
  );
}

export function normalizeColumnWidths(
  value: unknown,
): Partial<Record<BrowseWidthKey, number>> {
  if (typeof value !== "object" || value === null) {
    return {};
  }
  const result: Partial<Record<BrowseWidthKey, number>> = {};
  for (const [rawKey, raw] of Object.entries(
    value as Record<string, unknown>,
  )) {
    const key = rawKey === "priority" ? "importance" : rawKey;
    if (!(key in DEFAULT_COLUMN_WIDTHS) && !isFieldColumnId(key)) {
      continue;
    }
    const widthKey = key as BrowseWidthKey;
    if (LEGACY_FILL_WIDTHS[widthKey] === raw) {
      continue;
    }
    const fallback =
      DEFAULT_COLUMN_WIDTHS[widthKey] ?? columnMinWidth(widthKey);
    const value =
      LEGACY_DEFAULT_WIDTHS[widthKey] === raw ? fallback : raw;
    result[widthKey] = clampColumnWidth(value, fallback, widthKey);
  }
  return result;
}

export function loadColumnWidths(
  storage = storageOrNull(),
): Partial<Record<BrowseWidthKey, number>> {
  if (!storage) {
    return {};
  }
  try {
    const raw = storage.getItem(COLUMN_WIDTHS_KEY);
    return raw === null
      ? {}
      : normalizeColumnWidths(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveColumnWidths(
  widths: Partial<Record<BrowseWidthKey, number>>,
  storage = storageOrNull(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(
      COLUMN_WIDTHS_KEY,
      JSON.stringify(normalizeColumnWidths(widths)),
    );
  } catch {
    // Storage can be unavailable; the widths simply do not persist.
  }
}

export function columnWidth(
  widths: Partial<Record<BrowseWidthKey, number>>,
  key: BrowseWidthKey,
): number {
  return (
    widths[key] ??
    DEFAULT_COLUMN_WIDTHS[key] ??
    columnMinWidth(key)
  );
}

export function resetColumnWidth(
  widths: Partial<Record<BrowseWidthKey, number>>,
  key: BrowseWidthKey,
): Partial<Record<BrowseWidthKey, number>> {
  const next = { ...widths };
  delete next[key];
  return next;
}
