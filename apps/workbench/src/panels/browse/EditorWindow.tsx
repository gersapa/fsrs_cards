import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";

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

function initialBox(): Box {
  const viewportWidth =
    typeof window === "undefined" ? 1280 : window.innerWidth;
  const viewportHeight =
    typeof window === "undefined" ? 800 : window.innerHeight;
  const width = Math.min(820, Math.max(MIN_WIDTH, viewportWidth - 120));
  const height = Math.min(660, Math.max(MIN_HEIGHT, viewportHeight - 140));
  return {
    x: Math.max(MARGIN, (viewportWidth - width) / 2),
    y: Math.max(MARGIN, (viewportHeight - height) / 2),
    width,
    height,
  };
}

function clampBox(box: Box): Box {
  const viewportWidth =
    typeof window === "undefined" ? 1280 : window.innerWidth;
  const viewportHeight =
    typeof window === "undefined" ? 800 : window.innerHeight;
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
 * browser when closed. The browser stays visible and usable behind it.
 */
export function EditorWindow({
  noteId,
  onClose,
}: {
  noteId: string | null;
  onClose: () => void;
}) {
  const [box, setBox] = useState<Box>(initialBox);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      cleanupRef.current?.();
    };
  }, [onClose]);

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
    cleanupRef.current?.();
    const onMove = (moveEvent: PointerEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const deltaY = moveEvent.clientY - startY;
      setBox(
        clampBox(
          mode === "move"
            ? { ...origin, x: origin.x + deltaX, y: origin.y + deltaY }
            : {
                ...origin,
                width: origin.width + deltaX,
                height: origin.height + deltaY,
              },
        ),
      );
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      cleanupRef.current = null;
    };
    cleanupRef.current = onUp;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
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
            onClick={onClose}
          >
            ×
          </button>
        </header>
        <div className={styles.windowBody}>
          <BrowserEditCard
            noteId={noteId}
            previewPosition="side"
            onClose={onClose}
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
    document.body,
  );
}
