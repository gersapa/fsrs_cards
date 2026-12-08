/**
 * A short-lived handoff of the note Review already loaded, so opening the
 * Notes editor with E can paint the fields without a second `getNote` round
 * trip. The editor reads it once on mount and then revalidates in the
 * background; it is never part of event payloads or the saved panel layout.
 */

import type { NoteOut } from "@fsrs-cards/api-client";

/** Long enough for a key press after the card is shown, short enough to age out. */
const TTL_MS = 15_000;

let pending: { note: NoteOut; at: number } | null = null;

/** Remember a note another pane just read for the editor about to open. */
export function primeNoteEditor(note: NoteOut): void {
  pending = { note, at: Date.now() };
}

/**
 * The seed for this note, if it is still fresh. Reading is idempotent so
 * React StrictMode's double effect run (and a second Notes pane) still sees
 * it; the mount path clears it once its revalidation settles.
 */
export function readNoteEditorSeed(noteId: string): NoteOut | null {
  if (
    pending === null ||
    pending.note.note_id !== noteId ||
    Date.now() - pending.at >= TTL_MS
  ) {
    return null;
  }
  return pending.note;
}

/** Drop the pending seed (after mount revalidation, sign-out, tests). */
export function clearNoteEditorSeed(): void {
  pending = null;
}
