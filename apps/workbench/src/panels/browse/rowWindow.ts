/**
 * Pure arithmetic for windowed rendering of the Browse table.
 *
 * The table keeps its real `<table>` markup: only the rows inside
 * `[start, end)` are mounted, and a spacer row above and below preserves the
 * full scroll height. Row height is fixed (measured by the panel), so the
 * visible range is simple arithmetic and can be unit tested without a DOM.
 *
 * The sticky header sits above the rows in the scrollport. Rows begin at
 * content y = headerHeight, which is why the first visible row is
 * `floor(scrollTop / rowHeight)` rather than `(scrollTop - headerHeight)`.
 * The height available to rows is therefore `viewportHeight - headerHeight`.
 */

export const DEFAULT_ROW_HEIGHT = 24;
export const DEFAULT_OVERSCAN = 4;

export type RevealAlign = "nearest" | "start";

export interface RowWindowInput {
  scrollTop: number;
  viewportHeight: number;
  headerHeight: number;
  rowHeight: number;
  count: number;
  overscan?: number;
}

export interface RowWindow {
  /** First rendered item index (inclusive). */
  start: number;
  /** Last rendered item index (exclusive). */
  end: number;
  /** Height of the spacer row above the rendered rows. */
  topPad: number;
  /** Height of the spacer row below the rendered rows. */
  bottomPad: number;
}

function sanitizeCount(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.floor(value);
}

function sanitizePositive(value: number, fallback: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return value;
}

function sanitizeNonNegative(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** The rendered slice and the spacer heights that keep the scrollbar honest. */
export function computeRowWindow(input: RowWindowInput): RowWindow {
  const count = sanitizeCount(input.count);
  if (count === 0) {
    return { start: 0, end: 0, topPad: 0, bottomPad: 0 };
  }
  const rowHeight = sanitizePositive(input.rowHeight, DEFAULT_ROW_HEIGHT);
  const overscan = Math.floor(
    sanitizeNonNegative(input.overscan ?? DEFAULT_OVERSCAN),
  );
  const scrollTop = sanitizeNonNegative(input.scrollTop);
  const viewportHeight = sanitizeNonNegative(input.viewportHeight);
  const headerHeight = sanitizeNonNegative(input.headerHeight);
  const available = Math.max(0, viewportHeight - headerHeight);

  const start = clamp(
    Math.floor(scrollTop / rowHeight) - overscan,
    0,
    Math.max(0, count - 1),
  );
  const end = clamp(
    Math.ceil((scrollTop + available) / rowHeight) + overscan,
    Math.min(count, start + 1),
    count,
  );

  return {
    start,
    end,
    topPad: start * rowHeight,
    bottomPad: (count - end) * rowHeight,
  };
}

/**
 * The scroll offset that reveals `index`: at the top of the row area
 * (`start`) or as close as possible without moving an already-visible row
 * (`nearest`). Clamped to the table's scrollable range.
 */
export function scrollTopForRow(input: {
  index: number;
  count: number;
  rowHeight: number;
  viewportHeight: number;
  headerHeight: number;
  currentScrollTop: number;
  align?: RevealAlign;
}): number {
  const count = sanitizeCount(input.count);
  if (count === 0) {
    return 0;
  }
  const rowHeight = sanitizePositive(input.rowHeight, DEFAULT_ROW_HEIGHT);
  const viewportHeight = sanitizeNonNegative(input.viewportHeight);
  const headerHeight = sanitizeNonNegative(input.headerHeight);
  const available = Math.max(0, viewportHeight - headerHeight);
  const maxScroll = Math.max(0, count * rowHeight - available);
  const current = clamp(
    sanitizeNonNegative(input.currentScrollTop),
    0,
    maxScroll,
  );
  const index = clamp(
    Number.isFinite(input.index) ? Math.floor(input.index) : 0,
    0,
    count - 1,
  );
  const rowTop = index * rowHeight;

  let next: number;
  if (input.align === "start") {
    next = rowTop;
  } else if (rowTop < current) {
    next = rowTop;
  } else if (rowTop + rowHeight > current + available) {
    next = rowTop + rowHeight - available;
  } else {
    next = current;
  }
  return clamp(next, 0, maxScroll);
}

/**
 * The rendered row that should be the single tab stop. When the logical
 * roving row is outside the window (it was scrolled away), the nearest
 * rendered edge takes over so exactly one row is always tabbable.
 */
export function rovingIndexForWindow(input: {
  rovingIndex: number;
  start: number;
  end: number;
  count: number;
}): number {
  const count = sanitizeCount(input.count);
  if (count === 0) {
    return -1;
  }
  const start = clamp(
    Number.isFinite(input.start) ? Math.floor(input.start) : 0,
    0,
    count - 1,
  );
  const end = Math.max(
    start + 1,
    Math.min(count, Number.isFinite(input.end) ? Math.ceil(input.end) : count),
  );
  const roving = Number.isFinite(input.rovingIndex)
    ? Math.floor(input.rovingIndex)
    : start;
  return clamp(roving, start, end - 1);
}
