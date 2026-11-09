import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";

import { ownerWindowOf, portalTargetOf } from "../../shell/portalTarget";
import { BrowserEditCard } from "./BrowserEditCard";
import styles from "./BrowsePanel.module.css";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const MIN_WIDTH = 420;
const MIN_HEIGHT = 320;
const MARGIN = 8;

function initialBox(win: Window): Box {
  const viewportWidth = win.innerWidth || 1280;
  const viewportHeight = win.innerHeight || 800;
  const width = Math.min(820, Math.max(MIN_WIDTH, viewportWidth - 120));
  const height = Math.min(660, Math.max(MIN_HEIGHT, viewportHeight - 140));
  return {
    x: Math.max(MARGIN, (viewportWidth - width) / 2),
    y: Math.max(MARGIN, (viewportHeight - height) / 2),
    width,
    height,
  };
}

function clampBox(box: Box, win: Window): Box {
  const viewportWidth = win.innerWidth || 1280;
  const viewportHeight = win.innerHeight || 800;
  const width = Math.min(
    Math.max(MIN_WIDTH, box.width),
    Math.max(MIN_WIDTH, viewportWidth - MARGIN * 2),
  );
  const height = Math.min(
    Math.max(MIN_HEIGHT, box.height),
    Math.max(MIN_HEIGHT, viewportHeight - MARGIN * 2),
  );
  return {
    width,
    height,
    x: Math.min(Math.max(MARGIN, box.x), viewportWidth - width - MARGIN),
    y: Math.min(Math.max(MARGIN, box.y), viewportHeight - height - MARGIN),
  };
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
  cardId = null,
  onClose,
  container,
  onActiveCardChange,
}: {
  noteId: string | null;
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

  /** The editor's close path (dirty check when it supplies one), else close. */
  const requestWindowClose = useCallback(() => {
    const request = closeRequestRef.current;
    if (request) {
      request();
      return;
    }
    onClose();
  }, [onClose]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) {
        return;
      }
      requestWindowClose();
    };
    const win = ownerWindowOf(container);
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
      const next =
        mode === "move"
          ? { ...origin, x: origin.x + deltaX, y: origin.y + deltaY }
          : {
              ...origin,
              width: origin.width + deltaX,
              height: origin.height + deltaY,
            };
      setBox(clampBox(next, win));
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
        className={styles.editorWindow}
        role="dialog"
        aria-label="Card editor window"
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
            initialCardId={cardId}
            previewPosition="side"
            onClose={onClose}
            elevatedOverlays
            closeRequestRef={closeRequestRef}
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
