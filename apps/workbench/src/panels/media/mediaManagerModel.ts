import type {
  MediaKind,
  MediaListItemOut,
  MediaSort,
  SortDirection,
} from "@fsrs-cards/api-client";

import {
  navigationMode,
  type NavigationTarget,
} from "../../shell/rowSelection";

export function formatMediaBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatMediaDimensions(
  width: number | null,
  height: number | null,
): string {
  if (width === null || height === null) {
    return "";
  }
  return `${width} × ${height}`;
}

export function formatMediaDuration(durationMs: number | null): string {
  if (durationMs === null || !Number.isFinite(durationMs) || durationMs < 0) {
    return "";
  }
  const totalSeconds = Math.floor(durationMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const padded = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  return hours > 0 ? `${hours}:${padded}` : padded;
}

/** Stable UTC calendar date for list rendering and tests. */
export function formatMediaDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

export function formatMediaDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString();
}

export function mediaUsageLabel(count: number): string {
  if (count === 0) {
    return "Unused";
  }
  return count === 1 ? "1 note" : `${count} notes`;
}

export function mediaKindLabel(kind: MediaKind): string {
  if (kind === "image") {
    return "Image";
  }
  if (kind === "audio") {
    return "Audio";
  }
  if (kind === "video") {
    return "Video";
  }
  return "Other";
}

export function sortDefaultDirection(sort: MediaSort): SortDirection {
  return sort === "name" || sort === "kind" ? "asc" : "desc";
}

export function nextSortDirection(
  currentSort: MediaSort,
  currentDirection: SortDirection,
  clicked: MediaSort,
): { sort: MediaSort; direction: SortDirection } {
  if (currentSort === clicked) {
    return {
      sort: clicked,
      direction: currentDirection === "asc" ? "desc" : "asc",
    };
  }
  return { sort: clicked, direction: sortDefaultDirection(clicked) };
}

export function pageBounds(
  total: number,
  offset: number,
  limit: number,
): { start: number; end: number } {
  if (total <= 0) {
    return { start: 0, end: 0 };
  }
  const safeLimit = Math.max(1, limit);
  const safeOffset = Math.max(0, Math.min(offset, total - 1));
  return {
    start: safeOffset + 1,
    end: Math.min(total, safeOffset + safeLimit),
  };
}

export function clampOffset(offset: number, total: number, limit: number): number {
  if (total <= 0) {
    return 0;
  }
  const safeLimit = Math.max(1, limit);
  const lastPage = Math.floor((total - 1) / safeLimit) * safeLimit;
  return Math.max(0, Math.min(offset, lastPage));
}

export function deletableMediaIds(
  items: readonly MediaListItemOut[],
): string[] {
  return items
    .filter((item) => item.usage_count === 0)
    .map((item) => item.media_id);
}

export interface MediaSelectionSummary {
  selected: number;
  deletable: MediaListItemOut[];
  blocked: MediaListItemOut[];
  bytes: number;
}

export function selectionSummary(
  items: readonly MediaListItemOut[],
  selected: readonly string[],
): MediaSelectionSummary {
  const byId = new Map(items.map((item) => [item.media_id, item] as const));
  const chosen = selected
    .map((id) => byId.get(id))
    .filter((item): item is MediaListItemOut => item !== undefined);
  return {
    selected: chosen.length,
    deletable: chosen.filter((item) => item.usage_count === 0),
    blocked: chosen.filter((item) => item.usage_count > 0),
    bytes: chosen.reduce((total, item) => total + item.byte_size, 0),
  };
}

export function gridTarget(input: {
  key: string;
  index: number;
  count: number;
  columns: number;
  pageRows: number;
  shiftKey: boolean;
  controlKey: boolean;
}): NavigationTarget | null {
  const columns = Math.max(1, Math.round(input.columns));
  if (input.count <= 0) {
    return null;
  }
  const start = input.index >= 0 ? input.index : 0;
  const page = Math.max(1, Math.round(input.pageRows)) * columns;
  let next: number;
  switch (input.key) {
    case "ArrowLeft":
      next = start - 1;
      break;
    case "ArrowRight":
      next = start + 1;
      break;
    case "ArrowUp":
      next = start - columns;
      break;
    case "ArrowDown":
      next = start + columns;
      break;
    case "Home":
      next = 0;
      break;
    case "End":
      next = input.count - 1;
      break;
    case "PageUp":
      next = start - page;
      break;
    case "PageDown":
      next = start + page;
      break;
    default:
      return null;
  }
  return {
    index: Math.min(input.count - 1, Math.max(0, next)),
    mode: navigationMode(input.shiftKey, input.controlKey),
  };
}
