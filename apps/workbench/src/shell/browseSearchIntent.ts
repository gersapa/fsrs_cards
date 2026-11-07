/**
 * A one-shot request to focus the Browse panel and optionally apply a search.
 *
 * The shell routes the request: it stashes this intent when it has to open the
 * panel and hands it over through `browse.searchIntent` when one is already
 * mounted. The panel takes the pending value on mount, so the order of
 * creation and delivery does not matter. Like `transferExport.ts`, the intent
 * is transient and never persisted.
 */

export interface BrowseSearchIntent {
  /** When present, replace the Browser's current query. */
  query?: string;
  /** Ask for semantic mode when the query is applied. */
  semantic?: boolean;
  /** Put the caret in the Browser's search box. */
  focusSearch?: boolean;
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
