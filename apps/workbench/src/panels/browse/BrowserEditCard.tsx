import { memo } from "react";

import { NoteEditor } from "../../noteEditor/NoteEditor";

/**
 * The browser's embedded card editor.
 *
 * It deliberately renders the same editor as the Notes panel (a faithful copy
 * of the new/edit window) while living in its own component, so browser-only
 * differences can be added here without changing the full-size editor.
 *
 * Memoized because the host Browse panel re-renders on every keystroke, hover,
 * menu, and resize; the editor only needs to render when its own inputs change.
 */
export const BrowserEditCard = memo(function BrowserEditCard({
  noteId,
  ownerPanelId = null,
  initialCardId = null,
  previewPosition = "side",
  paneMode,
  onPaneModeToggle,
  hidePaneToggle = false,
  onClose,
  browserControls,
  elevatedOverlays = false,
  closeRequestRef,
  focusOnOpen = false,
  onFocusOnOpenHandled,
  onActiveCardChange,
}: {
  noteId: string | null;
  /** The owning Browse panel, used to anchor shell-owned floating windows. */
  ownerPanelId?: string | null;
  /** The Browser row's saved card; the editor selects its preview card. */
  initialCardId?: string | null;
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
  /** Floating host: elevate the editor's portaled dialogs above its layer. */
  elevatedOverlays?: boolean;
  /** Floating host: run the editor's close path from the window chrome. */
  closeRequestRef?: { current: (() => void) | null };
  /** Explicit open (window or pane): focus the first field once. */
  focusOnOpen?: boolean;
  /** Docked pane: clears the one-shot focus request after it is handled. */
  onFocusOnOpenHandled?: () => void;
  /** Reports the saved card currently previewed to the Browser host. */
  onActiveCardChange?: (cardId: string | null) => void;
}) {
  return (
    <NoteEditor
      key={noteId ?? "new-note"}
      noteId={noteId}
      ownerPanelId={ownerPanelId}
      initialCardId={initialCardId}
      embedded
      previewPosition={previewPosition}
      paneMode={paneMode}
      onPaneModeToggle={onPaneModeToggle}
      hidePaneToggle={hidePaneToggle}
      onClose={onClose}
      browserControls={browserControls}
      elevatedOverlays={elevatedOverlays}
      closeRequestRef={closeRequestRef}
      focusOnOpen={focusOnOpen}
      onFocusOnOpenHandled={onFocusOnOpenHandled}
      onActiveCardChange={onActiveCardChange}
    />
  );
});
