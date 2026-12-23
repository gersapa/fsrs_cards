import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import {
  anchoredFloatingBox,
  clampFloatingBox,
  initialFloatingBox,
  moveFloatingBox,
  readRememberedSize,
  resizeFloatingBox,
  saveRememberedSize,
  viewportOfWindow,
  type FloatingAnchorRect,
  type FloatingBox,
  type FloatingLimits,
  type FloatingSize,
} from "./floatingWindowGeometry";
import { ownerDocumentOf, ownerWindowOf, portalTargetOf } from "./portalTarget";
import { isCloseShortcutEvent } from "./saveShortcut";
import styles from "./FloatingWindow.module.css";
import {
  documentFloatingWindowStack,
  type FloatingStackHandle,
} from "./floatingWindowStack";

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
  /** "window" shows a title bar; "bare" is borderless with a drag grip. */
  frame?: "window" | "bare";
  /** The surface role; a non-modal floating surface can use "region". */
  surfaceRole?: "dialog" | "region";
  /** Let the owner handle Escape itself (default true). */
  closeOnEscape?: boolean;
  /** Consume Escape on the topmost window without closing it. */
  swallowEscape?: boolean;
  /** Close when the primary pointer goes down outside this window's frame. */
  closeOnOutsidePointer?: boolean;
  preferredWidth?: number;
  preferredHeight?: number;
  minWidth?: number;
  minHeight?: number;
  testId?: string;
  /** Persist this window's size (not position) under a device-level key. */
  rememberSizeKey?: string;
  /** Preferred size as a fraction of the owning window's viewport. */
  preferredWidthFraction?: number;
  preferredHeightFraction?: number;
  /** Hard caps, in pixels or as a fraction of the owning viewport. */
  maxWidth?: number;
  maxHeight?: number;
  maxWidthFraction?: number;
  maxHeightFraction?: number;
  /** Viewport inset for the initial box and edge clamps; defaults to 8. */
  margin?: number;
  /**
   * Bottom-anchor the initial box to a measured element. A null rect anchors to
   * the owning viewport. Omitted, the box is centred as before.
   */
  initialPlacement?: {
    anchorRect: FloatingAnchorRect | null;
    bottomGap?: number;
  };
  /** Marks an overlay owned by the Review surface (keeps O/T reachable). */
  reviewOwned?: boolean;
  /** Extra controls shown before the close button in the title bar. */
  headerActions?: ReactNode;
  /** Override the layer's stacking above the workbench. */
  layerZIndex?: number;
  /** Persist position and size through a profile-scoped store. */
  rememberBox?: {
    read(): FloatingBox | null;
    save(box: FloatingBox): void;
  };
  /** Persist only the size through a profile-scoped store. */
  rememberSize?: {
    read(): FloatingSize | null;
    save(size: FloatingSize): void;
  };
}

/**
 * A draggable, corner-resizable in-app window.
 *
 * It is portaled into the owning document so a detached pane keeps its window,
 * closes on Escape or the × button (unless Escape is disabled or swallowed),
 * and optionally blocks pointer interaction with what is behind it. The window
 * owns no panel logic; callers render the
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
  frame = "window",
  surfaceRole = "dialog",
  closeOnEscape = true,
  swallowEscape = false,
  closeOnOutsidePointer = false,
  preferredWidth = 820,
  preferredHeight = 660,
  minWidth = 420,
  minHeight = 320,
  testId,
  rememberSizeKey,
  preferredWidthFraction,
  preferredHeightFraction,
  maxWidth,
  maxHeight,
  maxWidthFraction,
  maxHeightFraction,
  margin,
  reviewOwned = false,
  headerActions,
  layerZIndex,
  rememberBox,
  rememberSize,
  initialPlacement,
}: FloatingWindowProps) {
  const limits = useMemo<FloatingLimits>(
    () => ({
      minWidth,
      minHeight,
      maxWidth,
      maxHeight,
      maxWidthFraction,
      maxHeightFraction,
      margin,
    }),
    [
      maxHeight,
      maxHeightFraction,
      maxWidth,
      maxWidthFraction,
      margin,
      minHeight,
      minWidth,
    ],
  );
  const [box, setBox] = useState<Box>(() => {
    const win = ownerWindowOf(container);
    const viewport = viewportOfWindow(win);
    const remembered = rememberBox?.read() ?? null;
    if (remembered !== null) {
      return clampFloatingBox(remembered, viewport, limits);
    }
    const rememberedSize =
      rememberSize?.read() ??
      (rememberSizeKey ? readRememberedSize(win, rememberSizeKey) : null);
    const preferred: { width: number; height: number } = {
      width:
        preferredWidthFraction === undefined
          ? preferredWidth
          : viewport.width * preferredWidthFraction,
      height:
        preferredHeightFraction === undefined
          ? preferredHeight
          : viewport.height * preferredHeightFraction,
    };
    const size = rememberedSize ?? preferred;
    if (initialPlacement) {
      return anchoredFloatingBox(
        viewport,
        size,
        limits,
        initialPlacement.anchorRect,
        initialPlacement.bottomGap,
      );
    }
    return initialFloatingBox(viewport, size, limits);
  });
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
    const handle = documentFloatingWindowStack.register(doc, () =>
      onCloseRef.current(),
    );
    stackHandleRef.current = handle;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) {
        return;
      }
      const escapeKey = event.key === "Escape";
      if (escapeKey && swallowEscape) {
        if (handle.isTop()) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }
      const escape = closeOnEscape && escapeKey;
      const close = isCloseShortcutEvent(event);
      if (!escape && !close) {
        return;
      }
      // One chord closes only the topmost window in this document; the next
      // reaches the host's normal handler.
      if (!handle.isTop()) {
        return;
      }
      if (close) {
        const section = sectionRef.current;
        const active = doc.activeElement;
        if (!section || !active || !section.contains(active)) {
          return;
        }
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      handle.entry.close();
    };
    doc.addEventListener("keydown", onKeyDown);
    // The layer stays pointer-transparent for a non-modal window, so the click
    // lands on whatever is behind it. Observe the press in capture phase and
    // close without consuming it; like Escape, only the topmost window closes.
    const onPointerDown = (event: PointerEvent) => {
      if (!closeOnOutsidePointer || event.button !== 0 || !handle.isTop()) {
        return;
      }
      const section = sectionRef.current;
      if (section === null) {
        return;
      }
      const target = event.target as Node | null;
      if (target !== null && section.contains(target)) {
        return;
      }
      // A context menu opened from inside the window portals to the body, so
      // it is outside the section even though it belongs to this window.
      const targetElement = target as Element | null;
      if (
        targetElement !== null &&
        typeof targetElement.closest === "function" &&
        targetElement.closest("[data-context-menu]") !== null
      ) {
        return;
      }
      handle.entry.close();
    };
    if (closeOnOutsidePointer) {
      doc.addEventListener("pointerdown", onPointerDown, true);
    }
    return () => {
      doc.removeEventListener("keydown", onKeyDown);
      doc.removeEventListener("pointerdown", onPointerDown, true);
      handle.remove();
      if (stackHandleRef.current === handle) {
        stackHandleRef.current = null;
      }
      cleanupRef.current?.();
    };
  }, [closeOnEscape, swallowEscape, closeOnOutsidePointer, container]);

  useEffect(() => {
    sectionRef.current?.focus({ preventScroll: true });
  }, []);

  // A monitor change, a resized app window, or a popout can shrink the
  // viewport under an open window. Pull it back inside the current bounds
  // without overwriting the user's remembered geometry until the next drag.
  useEffect(() => {
    const win = ownerWindowOf(container);
    const onResize = () => {
      const next = clampFloatingBox(
        boxRef.current,
        viewportOfWindow(win),
        limits,
      );
      boxRef.current = next;
      setBox(next);
    };
    // A live limit change (for example the Theater maximum width preference)
    // must clamp the open window immediately, not only on the next resize.
    onResize();
    win.addEventListener("resize", onResize);
    return () => {
      win.removeEventListener("resize", onResize);
    };
  }, [container, limits]);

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
      if (rememberBox) {
        rememberBox.save(boxRef.current);
      } else if (mode === "resize") {
        const size = {
          width: boxRef.current.width,
          height: boxRef.current.height,
        };
        if (rememberSize) {
          rememberSize.save(size);
        } else if (rememberSizeKey) {
          saveRememberedSize(win, rememberSizeKey, size);
        }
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
    <div
      className={`${styles.layer} ${modal ? styles.blocking : ""}`}
      style={layerZIndex === undefined ? undefined : { zIndex: layerZIndex }}
    >
      <section
        ref={sectionRef}
        className={`${styles.window} ${frame === "bare" ? styles.bare : ""}`}
        role={surfaceRole}
        aria-label={ariaLabel}
        aria-modal={modal ? true : undefined}
        data-testid={testId}
        data-floating-window="true"
        data-review-owned={reviewOwned ? "true" : undefined}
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
        {frame === "bare" ? (
          <>
            <div
              className={styles.grip}
              title="Drag to move"
              aria-hidden="true"
              onPointerDown={(event) => beginDrag(event, "move")}
            />
            <button
              type="button"
              className={styles.bareClose}
              aria-label={closeLabel}
              title="Close window"
              onClick={onClose}
            >
              ×
            </button>
          </>
        ) : (
          <header
            className={styles.header}
            onPointerDown={(event) => beginDrag(event, "move")}
          >
            <span className={styles.title}>{title}</span>
            <span className={styles.spacer} />
            {headerActions}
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
        )}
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
