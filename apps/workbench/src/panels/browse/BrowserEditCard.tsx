import { NoteEditor } from "../../noteEditor/NoteEditor";

/**
 * The browser's embedded card editor.
 *
 * It deliberately renders the same editor as the Notes panel (a faithful copy
 * of the new/edit window) while living in its own component, so browser-only
 * differences can be added here without changing the full-size editor.
 */
export function BrowserEditCard({
  noteId,
  previewPosition = "side",
}: {
  noteId: string | null;
  /** Docked right stacks fields above the front/back preview. */
  previewPosition?: "side" | "bottom";
}) {
  return (
    <NoteEditor
      key={noteId ?? "new-note"}
      noteId={noteId}
      embedded
      previewPosition={previewPosition}
    />
  );
}
