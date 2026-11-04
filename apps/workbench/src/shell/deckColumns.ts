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

/** Below this the Learn column is hidden. */
export const LEARN_COLUMN_MIN_WIDTH = 320;

/** Below this the New column is hidden (Learn is already hidden). */
export const NEW_COLUMN_MIN_WIDTH = 275;

/** Below this the Due column is hidden (only deck names remain). */
export const DUE_COLUMN_MIN_WIDTH = 230;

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
