/**
 * A one-shot request to focus the Browse panel on a fixed set of note IDs.
 *
 * The shell routes the request: it stashes this intent when it has to open the
 * panel and hands it over through `browse.notesIntent` when one is already
 * mounted. The panel takes the pending value on mount, so the order of
 * creation and delivery does not matter. Like the search intent, this value is
 * transient and never persisted.
 */

export interface BrowseNotesIntent {
  /** Note IDs to show, already capped to the Browser's load limit. */
  noteIds: string[];
  /** Total notes in the group; larger than `noteIds` when the log was capped. */
  total: number;
}

let pendingIntent: BrowseNotesIntent | null = null;

export function setPendingBrowseNotesIntent(intent: BrowseNotesIntent): void {
  pendingIntent = { noteIds: [...intent.noteIds], total: intent.total };
}

export function takePendingBrowseNotesIntent(): BrowseNotesIntent | null {
  const intent = pendingIntent;
  pendingIntent = null;
  return intent;
}
