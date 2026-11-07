/**
 * The Browser's current selection, shared with the Transfer panel without a
 * direct panel-to-panel import. The Browser writes it whenever its selection
 * changes; the Transfer panel reads it when it opens and subscribes to
 * `browse.selectionChanged` for live updates.
 */
let currentNoteIds: string[] = [];

export function getBrowseSelection(): string[] {
  return [...currentNoteIds];
}

export function setBrowseSelection(noteIds: string[]): void {
  currentNoteIds = [...new Set(noteIds)];
}
