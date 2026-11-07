/**
 * A one-shot request to focus the Quick Search panel's search box.
 *
 * Like `browseSearchIntent.ts`, the shell stashes this when it has to open the
 * panel and hands it over through `quickSearch.searchIntent` when one is
 * already mounted. It is transient and never persisted.
 */

export interface QuickSearchIntent {
  /** Put the caret in the Quick Search input. */
  focusSearch?: boolean;
}

let pendingIntent: QuickSearchIntent | null = null;

export function setPendingQuickSearchIntent(intent: QuickSearchIntent): void {
  pendingIntent = { ...intent };
}

export function takePendingQuickSearchIntent(): QuickSearchIntent | null {
  const intent = pendingIntent;
  pendingIntent = null;
  return intent;
}
