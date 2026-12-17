import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";

import {
  initialFloatingBox,
  moveFloatingBox,
  resizeFloatingBox,
  viewportOfWindow,
  type FloatingBox,
  type FloatingLimits,
} from "../../shell/floatingWindowGeometry";
import { ownerWindowOf, portalTargetOf } from "../../shell/portalTarget";
import { isCloseShortcutEvent } from "../../shell/saveShortcut";
import { BrowserEditCard } from "./BrowserEditCard";
import styles from "./BrowsePanel.module.css";

type Box = FloatingBox;

const LIMITS: FloatingLimits = { minWidth: 420, minHeight: 320 };

function initialBox(win: Window): Box {
  return initialFloatingBox(
    viewportOfWindow(win),
    { width: 820, height: 660 },
    LIMITS,
  );
}

/**
 * A floating card editor over the browser.
 *
 * It is a real window-like overlay — drag the title bar to move, drag the
 * bottom-right corner to resize, Escape or × to close — and it returns to the
 * browser when closed. The browser stays visible and usable behind it. Its own
 * dialogs render above it; Escape closes the topmost dialog first, and ×/
 * Escape confirm unsaved edits through the editor's Close path.
 */
export function EditorWindow({
  noteId,
  ownerPanelId = null,
  cardId = null,
  onClose,
  container,
  onActiveCardChange,
}: {
  noteId: string | null;
  /** The owning Browse panel, used to anchor shell-owned floating windows. */
  ownerPanelId?: string | null;
  /** The card the embedded editor was on when the window opened. */
  cardId?: string | null;
  /** An element inside the owning window, so a detached pane keeps its window. */
  container?: Element | null;
  onClose: () => void;
  /** Reports the card previewed inside the floating editor. */
  onActiveCardChange?: (cardId: string | null) => void;
}) {
  const [box, setBox] = useState<Box>(() =>
    initialBox(ownerWindowOf(container)),
  );
  const cleanupRef = useRef<(() => void) | null>(null);
  const closeRequestRef = useRef<(() => void) | null>(null);
  const windowRef = useRef<HTMLElement | null>(null);

  /** The editor's close path (dirty check when it supplies one), else close. */
  const requestWindowClose = useCallback(() => {
    const request = closeRequestRef.current;
    if (request) {
      request();
      return;
    }
    onClose();
  }, [onClose]);

  // Opening the window moves focus into it, so Escape and Ctrl/Cmd+W reach
  // the window's close path (which asks before discarding edits). The editor
  // focuses its first field once it is ready; do not steal it back.
  useEffect(() => {
    const node = windowRef.current;
    if (node === null) {
      return;
    }
    const active = node.ownerDocument.activeElement;
    if (active !== null && node.contains(active)) {
      return;
    }
    node.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const win = ownerWindowOf(container);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) {
        return;
      }
      if (event.key !== "Escape" && !isCloseShortcutEvent(event)) {
        return;
      }
      const active = win.document.activeElement;
      if (
        !windowRef.current ||
        !(active instanceof Node) ||
        !windowRef.current.contains(active)
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      requestWindowClose();
    };
    win.addEventListener("keydown", onKeyDown);
    return () => {
      win.removeEventListener("keydown", onKeyDown);
      cleanupRef.current?.();
    };
  }, [container, requestWindowClose]);

  function beginDrag(
    event: ReactPointerEvent,
    mode: "move" | "resize",
  ): void {
    if (mode === "move" && (event.target as HTMLElement).closest("button")) {
      return;
    }
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const origin = box;
    const win = ownerWindowOf(container);
    cleanupRef.current?.();
    const onMove = (moveEvent: PointerEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const deltaY = moveEvent.clientY - startY;
      const viewport = viewportOfWindow(win);
      setBox(
        mode === "move"
          ? moveFloatingBox(origin, deltaX, deltaY, viewport, LIMITS)
          : resizeFloatingBox(origin, deltaX, deltaY, viewport, LIMITS),
      );
    };
    const onUp = () => {
      win.removeEventListener("pointermove", onMove);
      win.removeEventListener("pointerup", onUp);
      cleanupRef.current = null;
    };
    cleanupRef.current = onUp;
    win.addEventListener("pointermove", onMove);
    win.addEventListener("pointerup", onUp);
  }

  return createPortal(
    <div className={styles.windowLayer}>
      <section
        ref={windowRef}
        className={styles.editorWindow}
        role="dialog"
        aria-label="Card editor window"
        data-editor-popover-host=""
        tabIndex={-1}
        style={{
          left: box.x,
          top: box.y,
          width: box.width,
          height: box.height,
        }}
      >
        <header
          className={styles.windowHeader}
          onPointerDown={(event) => beginDrag(event, "move")}
        >
          <span className={styles.windowTitle}>Card editor</span>
          <span className={styles.spacer} />
          <button
            type="button"
            className={styles.windowClose}
            aria-label="Close card editor window"
            title="Close and return to the browser"
            onClick={requestWindowClose}
          >
            ×
          </button>
        </header>
        <div className={styles.windowBody}>
          <BrowserEditCard
            noteId={noteId}
            ownerPanelId={ownerPanelId}
            initialCardId={cardId}
            previewPosition="side"
            onClose={onClose}
            elevatedOverlays
            closeRequestRef={closeRequestRef}
            focusOnOpen
            onActiveCardChange={onActiveCardChange}
          />
        </div>
        <div
          className={styles.windowResize}
          role="separator"
          aria-label="Resize card editor window"
          aria-orientation="horizontal"
          title="Drag to resize"
          onPointerDown={(event) => beginDrag(event, "resize")}
        />
      </section>
    </div>,
    portalTargetOf(container),
  );
}
