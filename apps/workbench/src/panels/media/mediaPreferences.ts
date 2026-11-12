/**
 * Profile-local preferences for the Media Library panel.
 *
 * Filters and search reset when the panel opens; view, sort, page size, and the
 * details pane are remembered.
 */

import type {
  MediaSort,
  SortDirection,
} from "@fsrs-cards/api-client";

import { profileStorage } from "../../shell/profileStorage";
import {
  DEFAULT_THUMBNAIL_MAX,
  DEFAULT_THUMBNAIL_SIZE,
  clampThumbnailMax,
  clampThumbnailSize,
} from "./mediaThumbnailSize";

export const MEDIA_LIBRARY_PREFERENCES_STORAGE = "fsrs-cards.media.v1";

export type MediaView = "list" | "grid";

export interface MediaLibraryPrefs {
  view: MediaView;
  sort: MediaSort;
  direction: SortDirection;
  pageSize: 25 | 50 | 100;
  detailsOpen: boolean;
  thumbnailSize: number;
  thumbnailMax: number;
}

export const DEFAULT_MEDIA_LIBRARY_PREFS: MediaLibraryPrefs = {
  view: "list",
  sort: "created",
  direction: "desc",
  pageSize: 50,
  detailsOpen: false,
  thumbnailSize: DEFAULT_THUMBNAIL_SIZE,
  thumbnailMax: DEFAULT_THUMBNAIL_MAX,
};

const SORTS: readonly MediaSort[] = [
  "created",
  "name",
  "kind",
  "size",
  "usage",
  "dimensions",
];
const PAGE_SIZES = [25, 50, 100] as const;

export function normalizeMediaLibraryPrefs(
  value: unknown,
): MediaLibraryPrefs {
  const record =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  const thumbnailMax = clampThumbnailMax(record.thumbnailMax);
  return {
    view: record.view === "grid" ? "grid" : "list",
    sort: SORTS.includes(record.sort as MediaSort)
      ? (record.sort as MediaSort)
      : "created",
    direction: record.direction === "asc" ? "asc" : "desc",
    pageSize: PAGE_SIZES.includes(record.pageSize as 25 | 50 | 100)
      ? (record.pageSize as 25 | 50 | 100)
      : 50,
    detailsOpen: record.detailsOpen === true,
    thumbnailMax,
    thumbnailSize: clampThumbnailSize(record.thumbnailSize, thumbnailMax),
  };
}

let current: MediaLibraryPrefs | null = null;
const listeners = new Set<() => void>();

export function loadMediaLibraryPrefs(): MediaLibraryPrefs {
  try {
    const raw = profileStorage()?.getItem(
      MEDIA_LIBRARY_PREFERENCES_STORAGE,
    );
    if (!raw) {
      return DEFAULT_MEDIA_LIBRARY_PREFS;
    }
    return normalizeMediaLibraryPrefs(JSON.parse(raw));
  } catch {
    return DEFAULT_MEDIA_LIBRARY_PREFS;
  }
}

export function getMediaLibraryPrefs(): MediaLibraryPrefs {
  current ??= loadMediaLibraryPrefs();
  return current;
}

export function saveMediaLibraryPrefs(
  next: MediaLibraryPrefs,
): MediaLibraryPrefs {
  const normalized = normalizeMediaLibraryPrefs(next);
  current = normalized;
  try {
    profileStorage()?.setItem(
      MEDIA_LIBRARY_PREFERENCES_STORAGE,
      JSON.stringify(normalized),
    );
  } catch {
    // Storage can be unavailable; the panel still reacts for this mount.
  }
  for (const listener of listeners) {
    listener();
  }
  return normalized;
}

export function subscribeMediaLibraryPrefs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
