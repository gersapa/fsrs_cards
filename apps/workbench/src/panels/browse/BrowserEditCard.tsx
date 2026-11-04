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
  paneMode,
  onPaneModeToggle,
  hidePaneToggle = false,
  onClose,
  browserControls,
}: {
  noteId: string | null;
  /** Docked right stacks fields above the front/back preview. */
  previewPosition?: "side" | "bottom";
  /** The browser pager owns the split/preview toggle for this editor. */
  paneMode?: "split" | "editor";
  onPaneModeToggle?: () => void;
  hidePaneToggle?: boolean;
  /** Closes this editor (hides the pane or closes the floating window). */
  onClose?: () => void;
  browserControls?: {
    dock: "bottom" | "right";
    onToggleDock: () => void;
    onHide: () => void;
    onFloat: () => void;
  };
}) {
  return (
    <NoteEditor
      key={noteId ?? "new-note"}
      noteId={noteId}
      embedded
      previewPosition={previewPosition}
      paneMode={paneMode}
      onPaneModeToggle={onPaneModeToggle}
      hidePaneToggle={hidePaneToggle}
      onClose={onClose}
      browserControls={browserControls}
    />
  );
}
