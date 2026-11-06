/**
 * Pure keyboard-navigation helpers shared by row-based panels.
 *
 * The panel owns focus and selection state; these functions only decide where a
 * key press goes and how the selection changes, so they can be unit tested
 * without a DOM.
 */

export type NavigationMode = "select" | "extend" | "focus";

export interface NavigationTarget {
  index: number;
  mode: NavigationMode;
}

/** Ctrl/Cmd wins over Shift: it moves focus without touching the selection. */
export function navigationMode(
  shiftKey: boolean,
  controlKey: boolean,
): NavigationMode {
  if (controlKey) {
    return "focus";
  }
  return shiftKey ? "extend" : "select";
}

/**
 * Map a key press to a target row index, or `null` when the key is not a table
 * navigation key. `index` is the focused row, or -1 when nothing is focused.
 */
export function navigationTarget(input: {
  key: string;
  shiftKey: boolean;
  controlKey: boolean;
  index: number;
  count: number;
  pageStep: number;
}): NavigationTarget | null {
  const { key, count } = input;
  if (count <= 0) {
    return null;
  }
  const step = Math.max(1, Math.round(input.pageStep));
  const start =
    input.index >= 0
      ? input.index
      : key === "End" || key === "PageUp"
        ? count - 1
        : 0;
  let next: number;
  switch (key) {
    case "ArrowDown":
      next = start + 1;
      break;
    case "ArrowUp":
      next = start - 1;
      break;
    case "Home":
      next = 0;
      break;
    case "End":
      next = count - 1;
      break;
    case "PageDown":
      next = start + step;
      break;
    case "PageUp":
      next = start - step;
      break;
    default:
      return null;
  }
  return {
    index: Math.min(count - 1, Math.max(0, next)),
    mode: navigationMode(input.shiftKey, input.controlKey),
  };
}

/**
 * Rows that fit in the scroll viewport, less one row of overlap so the row that
 * was at the edge stays visible after the jump.
 */
export function pageStep(visibleHeight: number, rowHeight: number): number {
  if (!Number.isFinite(visibleHeight) || !Number.isFinite(rowHeight)) {
    return 1;
  }
  if (visibleHeight <= 0 || rowHeight <= 0) {
    return 1;
  }
  return Math.max(1, Math.floor(visibleHeight / rowHeight) - 1);
}

/**
 * The inclusive slice between the anchor and the focused row, in table order.
 * `null` means the anchor is not on the current page, so callers fall back to a
 * single selection.
 */
export function rangeIds(
  ids: readonly string[],
  anchorId: string | null,
  focusId: string,
): string[] | null {
  if (anchorId === null) {
    return null;
  }
  const from = ids.indexOf(anchorId);
  const to = ids.indexOf(focusId);
  if (from < 0 || to < 0) {
    return null;
  }
  const [start, end] = from < to ? [from, to] : [to, from];
  return ids.slice(start, end + 1);
}

/** Add or remove one id, keeping the existing selection order. */
export function toggleId(ids: readonly string[], id: string): string[] {
  return ids.includes(id)
    ? ids.filter((candidate) => candidate !== id)
    : [...ids, id];
}
