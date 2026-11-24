import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";

import { ownerDocumentOf, ownerWindowOf, portalTargetOf } from "./portalTarget";
import styles from "./ContextMenu.module.css";

export type ContextMenuCloseReason =
  | "escape"
  | "outside"
  | "scroll"
  | "resize"
  | "action";

export interface ContextMenuItem {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
  testId?: string;
  title?: string;
}

/**
 * A small fixed-position menu for right-click actions. It is portaled to the
 * document body so a scrolling sidebar section cannot clip it, and it closes
 * on Escape, an outside pointer press, scroll, or resize.
 */
export function ContextMenu({
  x,
  y,
  label,
  items,
  onClose,
  container,
  testId,
  layerZIndex,
}: {
  x: number;
  y: number;
  label: string;
  items: ContextMenuItem[];
  onClose: (reason?: ContextMenuCloseReason) => void;
  /** An element inside the owning window; defaults to the main document. */
  container?: Element | null;
  testId?: string;
  /** Raise the menu above a floating editor or dialog layer. */
  layerZIndex?: number;
}) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const didFocusRef = useRef(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(
    null,
  );

  useLayoutEffect(() => {
    const win = ownerWindowOf(container);
    const place = () => {
      const width = 180;
      const margin = 8;
      const height = layerRef.current?.offsetHeight ?? 40 * items.length + 8;
      setPosition({
        top: Math.min(
          Math.max(margin, y),
          Math.max(margin, win.innerHeight - height - margin),
        ),
        left: Math.min(
          Math.max(margin, x),
          Math.max(margin, win.innerWidth - width - margin),
        ),
      });
    };
    place();
    win.addEventListener("resize", place);
    return () => win.removeEventListener("resize", place);
  }, [items.length, x, y]);

  // Position is applied in a layout effect, so a focus attempt made before the
  // layer is visible is ignored by the browser. Wait for the positioned render.
  useEffect(() => {
    if (position === null || didFocusRef.current) {
      return;
    }
    didFocusRef.current = true;
    const first = layerRef.current?.querySelector<HTMLButtonElement>(
      "button:not(:disabled)",
    );
    first?.focus({ preventScroll: true });
  }, [position]);

  useEffect(() => {
    const closeOnPointer = (event: PointerEvent) => {
      if (!(event.target as Element).closest("[data-context-menu]")) {
        onClose("outside");
      }
    };
    const closeOnKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose("escape");
      }
    };
    const closeOnScroll = () => onClose("scroll");
    const closeOnResize = () => onClose("resize");
    const doc = ownerDocumentOf(container);
    const win = ownerWindowOf(container);
    doc.addEventListener("pointerdown", closeOnPointer);
    doc.addEventListener("keydown", closeOnKey);
    doc.addEventListener("scroll", closeOnScroll, true);
    win.addEventListener("resize", closeOnResize);
    return () => {
      doc.removeEventListener("pointerdown", closeOnPointer);
      doc.removeEventListener("keydown", closeOnKey);
      doc.removeEventListener("scroll", closeOnScroll, true);
      win.removeEventListener("resize", closeOnResize);
    };
  }, [container, onClose]);

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose("escape");
      return;
    }
    if (event.key === "Tab") {
      // Let focus leave the menu; the outside-focus path closes it.
      onClose("outside");
      return;
    }
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    const layer = layerRef.current;
    const buttons = layer
      ? Array.from(
          layer.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
        )
      : [];
    if (buttons.length === 0) {
      return;
    }
    event.preventDefault();
    const current = buttons.findIndex(
      (button) => button === layer?.ownerDocument.activeElement,
    );
    let next: number;
    if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = buttons.length - 1;
    } else if (event.key === "ArrowDown") {
      next = current < 0 ? 0 : (current + 1) % buttons.length;
    } else {
      next = current <= 0 ? buttons.length - 1 : current - 1;
    }
    buttons[next]?.focus({ preventScroll: true });
  }

  return createPortal(
    <div
      ref={layerRef}
      className={styles.layer}
      data-context-menu
      data-testid={testId}
      style={
        position
          ? { top: position.top, left: position.left, zIndex: layerZIndex }
          : { visibility: "hidden", zIndex: layerZIndex }
      }
    >
      <div
        className={styles.menu}
        role="menu"
        aria-label={label}
        onKeyDown={handleMenuKeyDown}
      >
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            className={`${styles.item} ${item.danger ? styles.danger : ""}`}
            data-testid={item.testId}
            title={item.title}
            disabled={item.disabled}
            onClick={() => {
              onClose("action");
              item.onSelect();
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>,
    portalTargetOf(container),
  );
}
