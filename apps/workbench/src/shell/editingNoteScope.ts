/**
 * The note open in the Notes editor, for the assistant's on-demand read.
 *
 * Only the Notes panel publishes this, and only while its pane is active. The
 * assistant reads it with `get_editing_note`; the subject is not an event
 * payload and is never stored on a chat turn.
 */

export interface EditingNoteSubject {
  noteId: string;
  noteTypeKey: string;
  noteTypeName: string;
  fieldNames: string[];
  label: string;
  dirty: boolean;
}

let current: { owner: symbol; subject: EditingNoteSubject } | null = null;

export function getEditingNoteSubject(): EditingNoteSubject | null {
  return current?.subject ?? null;
}

/** Publish the open note; the owner token makes cleanup safe with two panes. */
export function setEditingNoteSubject(
  owner: symbol,
  subject: EditingNoteSubject,
): void {
  current = { owner, subject };
}

/** Clear only this owner's subject, never another pane's. */
export function clearEditingNoteSubject(owner: symbol): void {
  if (current?.owner === owner) {
    current = null;
  }
}

/** Test helper: forget the published note. */
export function resetEditingNoteSubject(): void {
  current = null;
}
