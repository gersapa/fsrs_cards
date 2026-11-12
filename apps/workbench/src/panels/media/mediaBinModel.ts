import type { MediaListItemOut } from "@fsrs-cards/api-client";

/** The Media Library is either browsing the library or its recycle bin. */
export type MediaStatus = "active" | "recycled";

export type MediaBinAction = "delete" | "restore" | "purge" | "empty";

export interface MediaBinActions {
  /** Active rows Delete can move to the bin (unused only). */
  deletableIds: string[];
  /** Bin rows Restore can return to the library. */
  restorableIds: string[];
  /** Bin rows Purge can delete permanently (unreferenced only). */
  purgeableIds: string[];
  canDelete: boolean;
  canRestore: boolean;
  canPurge: boolean;
}

export function mediaBinActions(
  items: readonly MediaListItemOut[],
  selectedIds: readonly string[],
  status: MediaStatus,
): MediaBinActions {
  const selected = new Set(selectedIds);
  const rows = items.filter((item) => selected.has(item.media_id));
  const ids = rows.map((item) => item.media_id);
  if (status === "active") {
    const deletableIds = rows
      .filter((item) => item.usage_count === 0)
      .map((item) => item.media_id);
    return {
      deletableIds,
      restorableIds: [],
      purgeableIds: [],
      canDelete: deletableIds.length > 0,
      canRestore: false,
      canPurge: false,
    };
  }
  const purgeableIds = rows
    .filter((item) => item.usage_count === 0)
    .map((item) => item.media_id);
  return {
    deletableIds: [],
    restorableIds: ids,
    purgeableIds,
    canDelete: false,
    canRestore: ids.length > 0,
    canPurge: purgeableIds.length > 0,
  };
}

/** Keyboard/action targets: the selection, otherwise the focused row. */
export function mediaActionTargets(
  items: readonly MediaListItemOut[],
  selectedIds: readonly string[],
  focusedId: string | null,
): MediaListItemOut[] {
  const selected = new Set(selectedIds);
  const chosen = items.filter((item) => selected.has(item.media_id));
  if (chosen.length > 0) {
    return chosen;
  }
  const focused = items.find((item) => item.media_id === focusedId);
  return focused === undefined ? [] : [focused];
}

export function deleteConfirmation(
  count: number,
  kept: number,
): { title: string; message: string; confirmLabel: string } {
  const suffix =
    kept > 0 ? ` ${kept} in-use item(s) will be kept in the library.` : "";
  return {
    title:
      count === 1
        ? "Move this media item to the Recycle Bin?"
        : `Move ${count} media items to the Recycle Bin?`,
    message:
      "They leave the library but can be restored until permanently deleted." +
      suffix,
    confirmLabel: count === 1 ? "Move to Recycle Bin" : `Move ${count}`,
  };
}

export function purgeConfirmation(
  count: number,
  kept: number,
): { title: string; message: string; confirmLabel: string } {
  const suffix =
    kept > 0
      ? ` ${kept} in-use item(s) will stay in the Recycle Bin.`
      : "";
  return {
    title:
      count === 1
        ? "Delete this media item permanently?"
        : `Delete ${count} media items permanently?`,
    message:
      "This cannot be undone. The media files and their tags are removed." +
      suffix,
    confirmLabel:
      count === 1 ? "Delete permanently" : `Delete ${count} permanently`,
  };
}

export function emptyConfirmation(count: number): {
  title: string;
  message: string;
  confirmLabel: string;
} {
  return {
    title: "Empty the Recycle Bin?",
    message: `This permanently deletes ${count} media item${
      count === 1 ? "" : "s"
    } and their tags. In-use items are kept. This cannot be undone.`,
    confirmLabel: "Empty Recycle Bin",
  };
}
