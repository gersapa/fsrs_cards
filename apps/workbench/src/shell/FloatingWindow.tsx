import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import {
  initialFloatingBox,
  moveFloatingBox,
  readRememberedSize,
  resizeFloatingBox,
  saveRememberedSize,
  viewportOfWindow,
  type FloatingBox,
  type FloatingLimits,
} from "./floatingWindowGeometry";
import { ownerDocumentOf, ownerWindowOf, portalTargetOf } from "./portalTarget";
import styles from "./FloatingWindow.module.css";
import {
  createFloatingWindowStack,
  type FloatingStackHandle,
} from "./floatingWindowStack";

const floatingWindowStack = createFloatingWindowStack<Document>();

export interface FloatingWindowProps {
  title: string;
  ariaLabel: string;
  closeLabel: string;
  resizeLabel: string;
  onClose: () => void;
  children: ReactNode;
  /** An element inside the owning window; defaults to the main document. */
  container?: Element | null;
  /** Block background pointer interaction with a transparent backdrop. */
  modal?: boolean;
  preferredWidth?: number;
  preferredHeight?: number;
  minWidth?: number;
  minHeight?: number;
  testId?: string;
  /** Persist this window's size (not position) under a device-level key. */
  rememberSizeKey?: string;
}

/**
 * A draggable, corner-resizable in-app window.
 *
 * It is portaled into the owning document so a detached pane keeps its window,
 * closes on Escape or the × button, and optionally blocks pointer interaction
 * with what is behind it. The window owns no panel logic; callers render the
 * body (for example, a registered panel component).
 */
export function FloatingWindow({
  title,
  ariaLabel,
  closeLabel,
  resizeLabel,
  onClose,
  children,
  container,
  modal = false,
  preferredWidth = 820,
  preferredHeight = 660,
  minWidth = 420,
  minHeight = 320,
  testId,
  rememberSizeKey,
}: FloatingWindowProps) {
  const limits: FloatingLimits = { minWidth, minHeight };
  const remembered = rememberSizeKey
    ? readRememberedSize(ownerWindowOf(container), rememberSizeKey)
    : null;
  const [box, setBox] = useState<Box>(() =>
    initialFloatingBox(
      viewportOfWindow(ownerWindowOf(container)),
      remembered ?? { width: preferredWidth, height: preferredHeight },
      limits,
    ),
  );
  const boxRef = useRef<Box>(box);
  const sectionRef = useRef<HTMLElement | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const stackHandleRef = useRef<FloatingStackHandle<Document> | null>(null);

  /** Clicking or focusing an older window makes it the Escape target. */
  const bringToFront = useCallback(() => {
    stackHandleRef.current?.bringToFront();
  }, []);

  useEffect(() => {
    const win = ownerWindowOf(container);
    const doc = win.document;
    const handle = floatingWindowStack.register(doc, () =>
      onCloseRef.current(),
    );
    stackHandleRef.current = handle;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) {
        return;
      }
      // One Escape closes only the topmost window in this document; the next
      // Escape reaches the host's normal handler.
      if (!handle.isTop()) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      handle.entry.close();
    };
    doc.addEventListener("keydown", onKeyDown);
    return () => {
      doc.removeEventListener("keydown", onKeyDown);
      handle.remove();
      if (stackHandleRef.current === handle) {
        stackHandleRef.current = null;
      }
      cleanupRef.current?.();
    };
  }, [container]);

  useEffect(() => {
    sectionRef.current?.focus({ preventScroll: true });
  }, []);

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
      const next =
        mode === "move"
          ? moveFloatingBox(origin, deltaX, deltaY, viewport, limits)
          : resizeFloatingBox(origin, deltaX, deltaY, viewport, limits);
      boxRef.current = next;
      setBox(next);
    };
    const onUp = () => {
      win.removeEventListener("pointermove", onMove);
      win.removeEventListener("pointerup", onUp);
      cleanupRef.current = null;
      if (mode === "resize" && rememberSizeKey) {
        saveRememberedSize(win, rememberSizeKey, boxRef.current);
      }
    };
    cleanupRef.current = onUp;
    win.addEventListener("pointermove", onMove);
    win.addEventListener("pointerup", onUp);
  }

  // Keep Tab focus inside a modal window so the reviewer behind it cannot be
  // reached by keyboard while Deck Options is open.
  function handleWindowKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (!modal || event.key !== "Tab") {
      return;
    }
    const section = sectionRef.current;
    if (!section) {
      return;
    }
    const focusable = Array.from(
      section.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (focusable.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = ownerDocumentOf(section).activeElement;
    if (!event.shiftKey && active === last) {
      event.preventDefault();
      first?.focus();
    } else if (event.shiftKey && active === first) {
      event.preventDefault();
      last?.focus();
    }
  }

  return createPortal(
    <div className={`${styles.layer} ${modal ? styles.blocking : ""}`}>
      <section
        ref={sectionRef}
        className={styles.window}
        role="dialog"
        aria-label={ariaLabel}
        aria-modal={modal ? true : undefined}
        data-testid={testId}
        tabIndex={-1}
        style={{
          left: box.x,
          top: box.y,
          width: box.width,
          height: box.height,
        }}
        onPointerDownCapture={bringToFront}
        onFocusCapture={bringToFront}
        onKeyDown={handleWindowKeyDown}
      >
        <header
          className={styles.header}
          onPointerDown={(event) => beginDrag(event, "move")}
        >
          <span className={styles.title}>{title}</span>
          <span className={styles.spacer} />
          <button
            type="button"
            className={styles.close}
            aria-label={closeLabel}
            title="Close window"
            onClick={onClose}
          >
            ×
          </button>
        </header>
        <div className={styles.body}>{children}</div>
        <div
          className={styles.resize}
          role="separator"
          aria-label={resizeLabel}
          aria-orientation="horizontal"
          title="Drag to resize"
          onPointerDown={(event) => beginDrag(event, "resize")}
        />
      </section>
    </div>,
    portalTargetOf(container),
  );
}

type Box = FloatingBox;
