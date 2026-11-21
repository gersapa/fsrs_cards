/**
 * The deck table's count columns do not fit once the primary sidebar is
 * narrow, so a column is shown only when the sidebar is wide enough for it.
 * As the sidebar narrows the columns drop in a fixed order — Learn first, then
 * New, and finally Due — leaving the deck names as the last thing shown.
 *
 * A column the user turned off in the ⋯ menu stays off at every width; the
 * width test only ever hides a column the user asked for.
 */

import {
  DEFAULT_SIDEBAR_WIDTH,
  type DeckColumns,
} from "./layout/schema";

/**
 * Count-track widths sized to the New/Learn/Due labels at the table's 11px
 * header and 13px count type, so the counts take no more room than they need.
 * The deck-name track is capped at 160px; a wider sidebar leaves the surplus
 * to the right rather than stretching the description column.
 */
export const DECK_NAME_COLUMN_WIDTH = 160;
export const NEW_COLUMN_WIDTH = 28;
export const LEARN_COLUMN_WIDTH = 30;
export const DUE_COLUMN_WIDTH = 28;

/** The shared grid tracks for the Decks and Pinned tables. */
export function deckGridTemplate(columns: DeckColumns): string {
  return [
    `minmax(0, ${DECK_NAME_COLUMN_WIDTH}px)`,
    ...(columns.new ? [`${NEW_COLUMN_WIDTH}px`] : []),
    ...(columns.learn ? [`${LEARN_COLUMN_WIDTH}px`] : []),
    ...(columns.due ? [`${DUE_COLUMN_WIDTH}px`] : []),
  ].join(" ");
}

/** Below this the Learn column is hidden. */
export const LEARN_COLUMN_MIN_WIDTH = 285;

/** Below this the New column is hidden (Learn is already hidden). */
export const NEW_COLUMN_MIN_WIDTH = 255;

/** Below this the Due column is hidden (only deck names remain). */
export const DUE_COLUMN_MIN_WIDTH = 215;

export function effectiveDeckColumns(
  columns: DeckColumns,
  sidebarWidth: number,
): DeckColumns {
  const width = Number.isFinite(sidebarWidth)
    ? sidebarWidth
    : DEFAULT_SIDEBAR_WIDTH;
  return {
    learn: columns.learn && width >= LEARN_COLUMN_MIN_WIDTH,
    new: columns.new && width >= NEW_COLUMN_MIN_WIDTH,
    due: columns.due && width >= DUE_COLUMN_MIN_WIDTH,
  };
}

/** True when a column is switched on but hidden because the sidebar is narrow. */
export function columnHiddenByWidth(
  columns: DeckColumns,
  effective: DeckColumns,
  column: keyof DeckColumns,
): boolean {
  return columns[column] && !effective[column];
}
