/**
 * Device-level presentation sizes for the Media Library.
 *
 * Table widths mirror Browse's column model; the tag pane width and collapse
 * state are stored here too so this module is the only raw localStorage user.
 */

import { profileStorage } from "../../shell/profileStorage";

export type MediaColumnKey =
  | "name"
  | "tags"
  | "kind"
  | "dimensions"
  | "size"
  | "created"
  | "usage";

export const MEDIA_COLUMN_WIDTHS_KEY = "fsrs-cards.media.column-widths.v1";
export const MEDIA_TAG_PANE_WIDTH_KEY = "fsrs-cards.media.tag-pane-width.v1";
export const MEDIA_TAG_PANE_COLLAPSED_KEY = "fsrs-cards.media.tag-pane.v1";

export const MAX_COLUMN_WIDTH = 800;
export const FIXED_CHECK_WIDTH = 32;
export const FIXED_THUMB_WIDTH = 56;
export const FIXED_ACTION_WIDTH = 84;
export const TAG_PANE_MIN_WIDTH = 160;
export const TAG_PANE_MAX_WIDTH = 320;
export const TAG_PANE_DEFAULT_WIDTH = 200;

export const DEFAULT_COLUMN_WIDTHS: Record<MediaColumnKey, number> = {
  name: 240,
  tags: 150,
  kind: 92,
  dimensions: 112,
  size: 88,
  created: 108,
  usage: 96,
};

export const MIN_COLUMN_WIDTHS: Record<MediaColumnKey, number> = {
  name: 160,
  tags: 110,
  kind: 70,
  dimensions: 90,
  size: 70,
  created: 88,
  usage: 80,
};

export const MEDIA_COLUMN_KEYS = Object.keys(
  DEFAULT_COLUMN_WIDTHS,
) as MediaColumnKey[];

function storageOrNull(): Storage | null {
  return profileStorage();
}

export function clampColumnWidth(
  value: unknown,
  fallback: number,
  key: MediaColumnKey,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(
    MAX_COLUMN_WIDTH,
    Math.max(MIN_COLUMN_WIDTHS[key], Math.round(value)),
  );
}

export function normalizeColumnWidths(
  value: unknown,
): Partial<Record<MediaColumnKey, number>> {
  if (typeof value !== "object" || value === null) {
    return {};
  }
  const result: Partial<Record<MediaColumnKey, number>> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!MEDIA_COLUMN_KEYS.includes(key as MediaColumnKey)) {
      continue;
    }
    const widthKey = key as MediaColumnKey;
    result[widthKey] = clampColumnWidth(
      raw,
      DEFAULT_COLUMN_WIDTHS[widthKey],
      widthKey,
    );
  }
  return result;
}

export function loadColumnWidths(
  storage = storageOrNull(),
): Partial<Record<MediaColumnKey, number>> {
  if (!storage) {
    return {};
  }
  try {
    const raw = storage.getItem(MEDIA_COLUMN_WIDTHS_KEY);
    return raw === null
      ? {}
      : normalizeColumnWidths(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveColumnWidths(
  widths: Partial<Record<MediaColumnKey, number>>,
  storage = storageOrNull(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(
      MEDIA_COLUMN_WIDTHS_KEY,
      JSON.stringify(normalizeColumnWidths(widths)),
    );
  } catch {
    // Storage can be unavailable; the widths simply do not persist.
  }
}

export function columnWidth(
  widths: Partial<Record<MediaColumnKey, number>>,
  key: MediaColumnKey,
): number {
  return (
    widths[key] ?? DEFAULT_COLUMN_WIDTHS[key] ?? MIN_COLUMN_WIDTHS[key]
  );
}

export function resetColumnWidth(
  widths: Partial<Record<MediaColumnKey, number>>,
  key: MediaColumnKey,
): Partial<Record<MediaColumnKey, number>> {
  const next = { ...widths };
  delete next[key];
  return next;
}

/** Name fills the pane when the user has not given it an explicit width. */
export function fillNameWidth(
  available: number,
  otherWidths: number,
  minWidth: number,
): number {
  if (!Number.isFinite(available) || available <= 0) {
    return minWidth;
  }
  return Math.max(minWidth, Math.round(available - otherWidths));
}

export function clampTagPaneWidth(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return TAG_PANE_DEFAULT_WIDTH;
  }
  return Math.min(
    TAG_PANE_MAX_WIDTH,
    Math.max(TAG_PANE_MIN_WIDTH, Math.round(value)),
  );
}

export function loadTagPaneWidth(
  storage = storageOrNull(),
): number {
  if (!storage) {
    return TAG_PANE_DEFAULT_WIDTH;
  }
  try {
    const raw = storage.getItem(MEDIA_TAG_PANE_WIDTH_KEY);
    return raw === null
      ? TAG_PANE_DEFAULT_WIDTH
      : clampTagPaneWidth(Number(raw));
  } catch {
    return TAG_PANE_DEFAULT_WIDTH;
  }
}

export function saveTagPaneWidth(
  value: number,
  storage = storageOrNull(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(MEDIA_TAG_PANE_WIDTH_KEY, String(clampTagPaneWidth(value)));
  } catch {
    // Storage can be unavailable; the width simply does not persist.
  }
}

export function loadTagPaneCollapsed(
  storage = storageOrNull(),
): boolean {
  if (!storage) {
    return false;
  }
  try {
    return storage.getItem(MEDIA_TAG_PANE_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveTagPaneCollapsed(
  collapsed: boolean,
  storage = storageOrNull(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(MEDIA_TAG_PANE_COLLAPSED_KEY, collapsed ? "1" : "0");
  } catch {
    // Storage can be unavailable; the state simply does not persist.
  }
}
