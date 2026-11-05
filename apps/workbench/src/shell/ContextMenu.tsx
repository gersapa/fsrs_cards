import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import styles from "./ContextMenu.module.css";

export interface ContextMenuItem {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
  testId?: string;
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
}: {
  x: number;
  y: number;
  label: string;
  items: ContextMenuItem[];
  onClose: () => void;
}) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(
    null,
  );

  useLayoutEffect(() => {
    const place = () => {
      const width = 180;
      const margin = 8;
      const height = layerRef.current?.offsetHeight ?? 40 * items.length + 8;
      setPosition({
        top: Math.min(
          Math.max(margin, y),
          Math.max(margin, window.innerHeight - height - margin),
        ),
        left: Math.min(
          Math.max(margin, x),
          Math.max(margin, window.innerWidth - width - margin),
        ),
      });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [items.length, x, y]);

  useEffect(() => {
    const first = layerRef.current?.querySelector<HTMLButtonElement>(
      "button:not(:disabled)",
    );
    first?.focus({ preventScroll: true });

    const closeOnPointer = (event: PointerEvent) => {
      if (!(event.target as Element).closest("[data-context-menu]")) {
        onClose();
      }
    };
    const closeOnKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    const close = () => onClose();
    document.addEventListener("pointerdown", closeOnPointer);
    document.addEventListener("keydown", closeOnKey);
    document.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", closeOnPointer);
      document.removeEventListener("keydown", closeOnKey);
      document.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={layerRef}
      className={styles.layer}
      data-context-menu
      style={
        position
          ? { top: position.top, left: position.left }
          : { visibility: "hidden" }
      }
    >
      <div className={styles.menu} role="menu" aria-label={label}>
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            className={`${styles.item} ${item.danger ? styles.danger : ""}`}
            data-testid={item.testId}
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}
