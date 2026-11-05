import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";

import { flagColor } from "./browseUtils";
import {
  buildRowMenuItems,
  clampMenuPosition,
  firstEnabledMenuIndex,
  nextEnabledMenuIndex,
  type RowMenuActionId,
  type RowMenuContext,
  type RowMenuItem,
  type RowMenuView,
} from "./rowMenuModel";
import styles from "./BrowseRowMenu.module.css";

export type RowMenuCloseReason = "escape" | "outside" | "scroll" | "tab";

/**
 * The card table's right-click menu. It is portaled so the table's scroll
 * container cannot clip it, is clamped to the viewport, and keeps a roving
 * focus so Arrow keys, Enter, and Escape work like a native context menu.
 */
export function BrowseRowMenu({
  x,
  y,
  context,
  onAction,
  onClose,
}: {
  x: number;
  y: number;
  context: RowMenuContext;
  onAction: (id: RowMenuActionId, view: RowMenuView) => void;
  onClose: (reason: RowMenuCloseReason) => void;
}) {
  const [view, setView] = useState<RowMenuView>("main");
  const [position, setPosition] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [activeIndex, setActiveIndex] = useState(-1);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef(new Map<number, HTMLButtonElement>());
  const items = useMemo(() => buildRowMenuItems(view, context), [view, context]);

  const focusItem = useCallback(
    (index: number) => {
      const element = itemRefs.current.get(index);
      setActiveIndex(index);
      element?.focus({ preventScroll: true });
      element?.scrollIntoView({ block: "nearest" });
    },
    [],
  );

  // Measure and place after every view change, so a submenu is clamped too.
  useLayoutEffect(() => {
    const element = menuRef.current;
    if (!element) {
      return;
    }
    const box = element.getBoundingClientRect();
    setPosition(
      clampMenuPosition({
        x,
        y,
        width: box.width,
        height: box.height,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      }),
    );
  }, [view, items.length, x, y]);

  // Focus the first enabled item whenever the visible set changes.
  useEffect(() => {
    const first = firstEnabledMenuIndex(items);
    if (first >= 0) {
      window.requestAnimationFrame(() => focusItem(first));
    }
  }, [items, focusItem]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        onClose("outside");
      }
    };
    // Only the document's own scrolling dismisses the menu. Inner scrollers
    // (the menu itself, the table) must not, or focusing an item would close
    // the menu it belongs to.
    const onScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target !== null && menuRef.current?.contains(target)) {
        return;
      }
      if (target === document || target === document.documentElement) {
        onClose("scroll");
      }
    };
    const onBlur = () => onClose("outside");
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("scroll", onScroll);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("scroll", onScroll);
      window.removeEventListener("blur", onBlur);
    };
  }, [onClose]);

  function activate(item: RowMenuItem) {
    if (item.kind !== "item" || item.disabled) {
      return;
    }
    if (item.id === "back") {
      setView("main");
      return;
    }
    if (item.id === "flags" || item.id === "export") {
      setView(item.id === "flags" ? "flags" : "export");
      return;
    }
    onAction(item.id, view);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      if (view !== "main") {
        setView("main");
        return;
      }
      onClose("escape");
      return;
    }
    if (event.key === "ArrowLeft" && view !== "main") {
      event.preventDefault();
      setView("main");
      return;
    }
    if (event.key === "Tab") {
      onClose("tab");
      return;
    }
    const currentIndex =
      activeIndex >= 0 ? activeIndex : firstEnabledMenuIndex(items);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next =
        nextEnabledMenuIndex(
          items,
          currentIndex >= 0 ? currentIndex : -1,
          event.key === "ArrowDown" ? 1 : -1,
        );
      if (next >= 0) {
        focusItem(next);
      }
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const from = event.key === "Home" ? -1 : items.length;
      const next = nextEnabledMenuIndex(
        items,
        from,
        event.key === "Home" ? 1 : -1,
      );
      if (next >= 0) {
        focusItem(next);
      }
      return;
    }
    if (event.key === "ArrowRight") {
      const item = items[currentIndex];
      if (item?.kind === "item" && item.hasSubmenu) {
        event.preventDefault();
        activate(item);
      }
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      const item = items[currentIndex];
      if (item) {
        event.preventDefault();
        activate(item);
      }
    }
  }

  return createPortal(
    <div
      ref={menuRef}
      className={styles.menu}
      role="menu"
      aria-label="Card actions"
      data-browse-row-menu=""
      style={{
        left: position?.x ?? x,
        top: position?.y ?? y,
        visibility: position === null ? "hidden" : "visible",
      }}
      onKeyDown={onKeyDown}
    >
      {items.map((item, index) => {
        if (item.kind === "separator") {
          return <div key={`sep-${index}`} className={styles.divider} />;
        }
        if (item.kind === "heading") {
          return (
            <p key={`head-${index}`} className={styles.heading}>
              {item.label}
            </p>
          );
        }
        return (
          <button
            key={`${item.id}-${index}`}
            ref={(node) => {
              if (node) {
                itemRefs.current.set(index, node);
              } else {
                itemRefs.current.delete(index);
              }
            }}
            type="button"
            role={item.flag === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={item.flag === undefined ? undefined : item.checked}
            aria-haspopup={item.hasSubmenu ? "menu" : undefined}
            className={[
              styles.item,
              item.danger ? styles.danger : "",
              item.checked ? styles.checked : "",
            ]
              .filter(Boolean)
              .join(" ")}
            disabled={item.disabled}
            data-menu-index={index}
            onFocus={() => setActiveIndex(index)}
            onClick={() => activate(item)}
          >
            {item.flag === undefined ? null : (
              <span
                className={styles.flagDot}
                style={{ background: flagColor(item.flag) }}
                aria-hidden="true"
              />
            )}
            <span className={styles.label}>{item.label}</span>
            {item.hasSubmenu ? (
              <span className={styles.hint} aria-hidden="true">
                ▸
              </span>
            ) : item.hint ? (
              <span className={styles.hint}>{item.hint}</span>
            ) : null}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}
