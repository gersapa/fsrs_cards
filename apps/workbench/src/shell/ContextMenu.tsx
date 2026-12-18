import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
} from "react";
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
  /** Omitted when the item only opens a submenu. */
  onSelect?: () => void;
  disabled?: boolean;
  danger?: boolean;
  testId?: string;
  title?: string;
  /** One level only. */
  submenu?: ContextMenuItem[];
}

function focusLayer(layer: HTMLElement | null): void {
  if (layer === null) {
    return;
  }
  const first =
    layer.querySelector<HTMLButtonElement>(
      'button[role="menuitem"]:not(:disabled)',
    ) ?? layer.querySelector<HTMLButtonElement>("button:not(:disabled)");
  if (first) {
    first.focus({ preventScroll: true });
  } else {
    layer.focus({ preventScroll: true });
  }
}

function enabledEntries(
  items: ContextMenuItem[],
  refs: Map<number, HTMLButtonElement>,
): Array<{ index: number; element: HTMLButtonElement }> {
  const entries: Array<{ index: number; element: HTMLButtonElement }> = [];
  items.forEach((item, index) => {
    const element = refs.get(index);
    if (element && !item.disabled) {
      entries.push({ index, element });
    }
  });
  return entries;
}

/**
 * A small fixed-position menu for right-click actions. It is portaled to the
 * document body so a scrolling sidebar section cannot clip it, and it closes
 * on Escape, an outside pointer press, scroll, or resize. Items may open one
 * level of submenu, rendered as a second portal layer.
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
  header,
  width,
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
  /** Optional composed header rendered above the text items. */
  header?: ReactNode;
  /** Menu width in pixels; defaults to 180. */
  width?: number;
}) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const submenuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef(new Map<number, HTMLButtonElement>());
  const didFocusRef = useRef(false);
  const pendingSubmenuFocus = useRef(false);
  const submenuIndexRef = useRef<number | null>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(
    null,
  );
  const [submenuIndex, setSubmenuIndex] = useState<number | null>(null);
  const [submenuPosition, setSubmenuPosition] = useState<{
    top: number;
    left: number;
  } | null>(null);
  submenuIndexRef.current = submenuIndex;

  const parentItem = submenuIndex === null ? undefined : items[submenuIndex];

  useLayoutEffect(() => {
    const win = ownerWindowOf(container);
    const menuWidth = width ?? 180;
    const place = () => {
      const margin = 8;
      const height = layerRef.current?.offsetHeight ?? 40 * items.length + 8;
      setPosition({
        top: Math.min(
          Math.max(margin, y),
          Math.max(margin, win.innerHeight - height - margin),
        ),
        left: Math.min(
          Math.max(margin, x),
          Math.max(margin, win.innerWidth - menuWidth - margin),
        ),
      });
    };
    place();
    win.addEventListener("resize", place);
    return () => win.removeEventListener("resize", place);
  }, [container, items.length, width, x, y]);

  // Position is applied in a layout effect, so a focus attempt made before the
  // layer is visible is ignored by the browser. Wait for the positioned render.
  useEffect(() => {
    if (position === null || didFocusRef.current) {
      return;
    }
    didFocusRef.current = true;
    focusLayer(layerRef.current);
  }, [position]);

  useLayoutEffect(() => {
    if (submenuIndex === null) {
      setSubmenuPosition(null);
      return;
    }
    const parent = itemRefs.current.get(submenuIndex);
    const submenu = submenuRef.current;
    if (!parent) {
      return;
    }
    const win = ownerWindowOf(container);
    const parentRect = parent.getBoundingClientRect();
    const width = submenu?.offsetWidth ?? 180;
    const height =
      submenu?.offsetHeight ?? 40 * (items[submenuIndex]?.submenu?.length ?? 1) + 8;
    const margin = 8;
    let left = parentRect.right + 4;
    if (left + width > win.innerWidth - margin) {
      left = parentRect.left - width - 4;
    }
    left = Math.max(margin, left);
    let top = parentRect.top;
    if (top + height > win.innerHeight - margin) {
      top = Math.max(margin, win.innerHeight - height - margin);
    }
    setSubmenuPosition({ top, left });
    // The submenu DOM only changes when its index or container changes.
    // Callers rebuild the items array on every render, so it must not be a
    // dependency here or this layout effect would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [container, submenuIndex]);

  useEffect(() => {
    if (
      submenuIndex === null ||
      submenuPosition === null ||
      !pendingSubmenuFocus.current
    ) {
      return;
    }
    pendingSubmenuFocus.current = false;
    focusLayer(submenuRef.current);
  }, [submenuIndex, submenuPosition]);

  useEffect(() => {
    const closeOnPointer = (event: PointerEvent) => {
      if (!(event.target as Element).closest("[data-context-menu]")) {
        onClose("outside");
      }
    };
    const closeOnKey = (event: KeyboardEvent) => {
      // The menu's own handler closes the submenu first. If it did not stop
      // propagation, never close the root before the submenu step. The menu
      // owns this Escape: stop it here so the pane underneath does not also
      // treat the key as "leave the card" when focus never reached the menu.
      if (event.key === "Escape" && submenuIndexRef.current === null) {
        event.preventDefault();
        event.stopPropagation();
        onClose("escape");
      }
    };
    const closeOnScroll = () => onClose("scroll");
    const closeOnResize = () => onClose("resize");
    const doc = ownerDocumentOf(container);
    const win = ownerWindowOf(container);
    // Opening a menu can itself scroll the row it was anchored to into view.
    // Attach the scroll closer after that first frame so the menu is not
    // dismissed before it appears.
    const scrollTimer = window.setTimeout(() => {
      doc.addEventListener("scroll", closeOnScroll, true);
    }, 0);
    doc.addEventListener("pointerdown", closeOnPointer);
    doc.addEventListener("keydown", closeOnKey);
    win.addEventListener("resize", closeOnResize);
    return () => {
      window.clearTimeout(scrollTimer);
      doc.removeEventListener("pointerdown", closeOnPointer);
      doc.removeEventListener("keydown", closeOnKey);
      doc.removeEventListener("scroll", closeOnScroll, true);
      win.removeEventListener("resize", closeOnResize);
    };
  }, [container, onClose]);

  function openSubmenu(index: number, focus: boolean): void {
    const item = items[index];
    if (!item?.submenu || item.disabled) {
      return;
    }
    pendingSubmenuFocus.current = focus;
    setSubmenuPosition(null);
    setSubmenuIndex(index);
  }

  function closeSubmenu(restoreFocus: boolean): void {
    const index = submenuIndexRef.current;
    setSubmenuIndex(null);
    setSubmenuPosition(null);
    if (restoreFocus && index !== null) {
      itemRefs.current.get(index)?.focus({ preventScroll: true });
    }
  }

  function moveInLayer(
    event: ReactKeyboardEvent<HTMLDivElement>,
    layer: HTMLElement | null,
    itemsToRove: ContextMenuItem[],
    refs: Map<number, HTMLButtonElement>,
  ): boolean {
    const entries = enabledEntries(itemsToRove, refs);
    if (entries.length === 0) {
      return false;
    }
    event.preventDefault();
    const current = entries.findIndex(
      (entry) => entry.element === layer?.ownerDocument.activeElement,
    );
    let next: number;
    if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = entries.length - 1;
    } else if (event.key === "ArrowDown") {
      next = current < 0 ? 0 : (current + 1) % entries.length;
    } else {
      next = current <= 0 ? entries.length - 1 : current - 1;
    }
    entries[next]?.element.focus({ preventScroll: true });
    return true;
  }

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (submenuIndex !== null) {
        closeSubmenu(true);
      } else {
        onClose("escape");
      }
      return;
    }
    if (event.key === "Tab") {
      onClose("outside");
      return;
    }
    if (event.key === "ArrowRight" && submenuIndex === null) {
      const entries = enabledEntries(items, itemRefs.current);
      const active = entries.find(
        (entry) => entry.element === event.currentTarget.ownerDocument.activeElement,
      );
      if (active && items[active.index]?.submenu) {
        event.preventDefault();
        openSubmenu(active.index, true);
      }
      return;
    }
    if (event.key === "ArrowLeft" && submenuIndex !== null) {
      event.preventDefault();
      closeSubmenu(true);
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
    moveInLayer(event, layerRef.current, items, itemRefs.current);
  }

  function handleSubmenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" || event.key === "ArrowLeft") {
      event.preventDefault();
      event.stopPropagation();
      closeSubmenu(true);
      return;
    }
    if (event.key === "Tab") {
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
    if (parentItem?.submenu) {
      moveInLayer(
        event,
        submenuRef.current,
        parentItem.submenu,
        submenuRefs(parentItem.submenu),
      );
    }
  }

  function submenuRefs(submenuItems: ContextMenuItem[]): Map<number, HTMLButtonElement> {
    const map = new Map<number, HTMLButtonElement>();
    const layer = submenuRef.current;
    if (layer === null) {
      return map;
    }
    const buttons = layer.querySelectorAll<HTMLButtonElement>("button");
    buttons.forEach((button, index) => {
      if (submenuItems[index] !== undefined) {
        map.set(index, button);
      }
    });
    return map;
  }

  const submenuTestId =
    parentItem?.testId !== undefined
      ? `${parentItem.testId}-submenu`
      : testId !== undefined
        ? `${testId}-submenu`
        : undefined;

  return (
    <>
      {createPortal(
        <div
          ref={layerRef}
          className={styles.layer}
          data-context-menu
          data-testid={testId}
          style={
            position
              ? {
                  top: position.top,
                  left: position.left,
                  zIndex: layerZIndex,
                  width: width ?? 180,
                }
              : {
                  visibility: "hidden",
                  zIndex: layerZIndex,
                  width: width ?? 180,
                }
          }
        >
          <div
            className={
              items.length === 0
                ? `${styles.menu} ${styles.menuHeaderOnly}`
                : styles.menu
            }
            role="menu"
            aria-label={label}
            tabIndex={-1}
            onKeyDown={handleMenuKeyDown}
          >
            {header !== undefined ? (
              <div className={styles.header} data-testid="context-menu-header">
                {header}
              </div>
            ) : null}
            {items.map((item, index) => (
              <button
                key={item.label}
                ref={(element) => {
                  if (element) {
                    itemRefs.current.set(index, element);
                  } else {
                    itemRefs.current.delete(index);
                  }
                }}
                type="button"
                role="menuitem"
                className={[
                  styles.item,
                  item.submenu ? styles.itemWithSubmenu : "",
                  item.danger ? styles.danger : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                data-testid={item.testId}
                title={item.title}
                disabled={item.disabled}
                aria-haspopup={item.submenu ? "menu" : undefined}
                aria-expanded={
                  item.submenu ? submenuIndex === index : undefined
                }
                onPointerEnter={() => {
                  if (item.submenu && !item.disabled) {
                    openSubmenu(index, false);
                  } else if (submenuIndex !== null) {
                    closeSubmenu(false);
                  }
                }}
                onClick={() => {
                  if (item.submenu) {
                    openSubmenu(index, true);
                    return;
                  }
                  onClose("action");
                  item.onSelect?.();
                }}
              >
                <span>{item.label}</span>
                {item.submenu ? (
                  <span className={styles.submenuArrow} aria-hidden="true">
                    ▸
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </div>,
        portalTargetOf(container),
      )}
      {parentItem?.submenu && parentItem.submenu.length > 0
        ? createPortal(
            <div
              ref={submenuRef}
              className={styles.layer}
              data-context-menu
              data-context-submenu
              data-testid={submenuTestId}
              style={
                submenuPosition
                  ? {
                      top: submenuPosition.top,
                      left: submenuPosition.left,
                      zIndex: (layerZIndex ?? 70) + 1,
                    }
                  : {
                      visibility: "hidden",
                      zIndex: (layerZIndex ?? 70) + 1,
                    }
              }
            >
              <div
                className={styles.menu}
                role="menu"
                aria-label={parentItem.label}
                tabIndex={-1}
                onKeyDown={handleSubmenuKeyDown}
              >
                {parentItem.submenu.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    role="menuitem"
                    className={`${styles.item} ${
                      item.danger ? styles.danger : ""
                    }`}
                    data-testid={item.testId}
                    title={item.title}
                    disabled={item.disabled}
                    onClick={() => {
                      onClose("action");
                      item.onSelect?.();
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>,
            portalTargetOf(container),
          )
        : null}
    </>
  );
}
