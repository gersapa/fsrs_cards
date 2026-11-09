/**
 * A one-shot request to focus the Browse panel and optionally apply a search.
 *
 * A search is a complete two-layer state: the Browser grammar and one semantic
 * description. Omitted fields are cleared, so an intent never silently
 * intersects the requested search with a stale layer.
 *
 * The shell routes the request: it stashes this intent when it has to open the
 * panel and hands it over through `browse.searchIntent` when one is already
 * mounted. The panel takes the pending value on mount, so the order of
 * creation and delivery does not matter. Like `transferExport.ts`, the intent
 * is transient and never persisted.
 */

export interface BrowseSearchIntent {
  /** Grammar for the keyword field. */
  query?: string;
  /** Description for the semantic field. */
  meaning?: string;
  /** Put the caret in the keyword field. */
  focusSearch?: boolean;
  /** Put the caret in the semantic field. */
  focusMeaning?: boolean;
}

let pendingIntent: BrowseSearchIntent | null = null;

export function setPendingBrowseSearchIntent(intent: BrowseSearchIntent): void {
  pendingIntent = { ...intent };
}

export function takePendingBrowseSearchIntent(): BrowseSearchIntent | null {
  const intent = pendingIntent;
  pendingIntent = null;
  return intent;
}
