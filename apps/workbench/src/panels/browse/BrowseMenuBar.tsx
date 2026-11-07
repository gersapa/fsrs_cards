import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

import { ownerDocumentOf, ownerWindowOf } from "../../shell/portalTarget";
import { flagColor } from "./browseUtils";
import {
  BROWSE_MENU_LABELS,
  buildBrowseMenus,
  buildSubmenuEntries,
  firstEnabledIndex,
  nextEnabledIndex,
  type BrowseMenuActionId,
  type BrowseMenuContext,
  type BrowseMenuEntry,
  type BrowseMenuId,
  type BrowseMenuItem,
  type BrowseSubmenuId,
} from "./browseMenuModel";
import styles from "./BrowseMenuBar.module.css";

type Zone = "categories" | "items";

/**
 * The Browse pane's menu button. The popover is positioned inside the panel and
 * never portaled, so it also appears in a detached (popout) window. The left
 * column lists the Anki-style menus, the right column shows the active menu or
 * a submenu with a Back row.
 */
export function BrowseMenuBar({
  context,
  onAction,
  onOpen,
}: {
  context: BrowseMenuContext;
  onAction: (id: BrowseMenuActionId) => void;
  /** Called before the menu opens, for lazily loaded labels/options. */
  onOpen?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<BrowseMenuId>("edit");
  const [submenu, setSubmenu] = useState<BrowseSubmenuId | null>(null);
  const [zone, setZone] = useState<Zone>("items");
  const [categoryIndex, setCategoryIndex] = useState(0);
  const [itemIndex, setItemIndex] = useState(0);

  const barRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const categoryRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const itemRefs = useRef(new Map<number, HTMLButtonElement>());
  const [clamp, setClamp] = useState<{ shift: number; maxHeight: number }>({
    shift: 0,
    maxHeight: 460,
  });

  const menus = useMemo(() => buildBrowseMenus(context), [context]);
  const activeMenu = menus.find((menu) => menu.id === category) ?? menus[0];
  const entries: BrowseMenuEntry[] = useMemo(
    () =>
      submenu === null
        ? (activeMenu?.entries ?? [])
        : [
            {
              kind: "item" as const,
              id: "back" as const,
              label: "‹ Back",
            },
            { kind: "separator" as const },
            ...buildSubmenuEntries(submenu, context),
          ],
    [activeMenu, context, submenu],
  );

  // Keep the popover inside the pane's window.
  useLayoutEffect(() => {
    if (!open || !barRef.current) {
      return;
    }
    const popover = barRef.current.querySelector<HTMLElement>(
      "[data-browse-menu-popover]",
    );
    if (!popover) {
      return;
    }
    const win = ownerWindowOf(barRef.current);
    const rect = popover.getBoundingClientRect();
    const overflowRight = rect.right - (win.innerWidth - 8);
    setClamp({
      shift: overflowRight > 0 ? -Math.min(overflowRight, rect.width - 120) : 0,
      maxHeight: Math.max(220, Math.min(rect.height, win.innerHeight - rect.top - 8)),
    });
  }, [open, category, submenu]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const doc = ownerDocumentOf(barRef.current);
    const win = ownerWindowOf(barRef.current);
    const onPointerDown = (event: PointerEvent) => {
      if (!barRef.current?.contains(event.target as Node)) {
        close(false);
      }
    };
    const onBlur = () => close(false);
    doc.addEventListener("pointerdown", onPointerDown, true);
    win.addEventListener("blur", onBlur);
    return () => {
      doc.removeEventListener("pointerdown", onPointerDown, true);
      win.removeEventListener("blur", onBlur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function close(restoreFocus: boolean) {
    setOpen(false);
    setSubmenu(null);
    setZone("items");
    if (restoreFocus) {
      window.requestAnimationFrame(() =>
        triggerRef.current?.focus({ preventScroll: true }),
      );
    }
  }

  function openMenu() {
    onOpen?.();
    setOpen(true);
    setCategory("edit");
    setCategoryIndex(0);
    setSubmenu(null);
    setZone("items");
    const edit = menus.find((menu) => menu.id === "edit");
    setItemIndex(Math.max(0, firstEnabledIndex(edit?.entries ?? [])));
  }

  const firstItem = Math.max(0, firstEnabledIndex(entries));
  const activeItemIndex = Math.min(
    Math.max(itemIndex, 0),
    Math.max(entries.length - 1, 0),
  );

  // Focus the row the state points at.
  useEffect(() => {
    if (!open) {
      return;
    }
    if (zone === "categories") {
      categoryRefs.current[categoryIndex]?.focus({ preventScroll: true });
      return;
    }
    const desired = entries[activeItemIndex];
    const usable =
      desired?.kind === "item" &&
      desired.disabled !== true &&
      itemRefs.current.has(activeItemIndex);
    const index = usable ? activeItemIndex : firstItem;
    itemRefs.current.get(index)?.focus({ preventScroll: true });
  }, [open, zone, categoryIndex, activeItemIndex, firstItem, entries, submenu]);

  function showCategory(index: number, enterItems = true) {
    const menu = menus[index];
    if (!menu) {
      return;
    }
    setCategory(menu.id);
    setCategoryIndex(index);
    setSubmenu(null);
    setItemIndex(Math.max(0, firstEnabledIndex(menu.entries)));
    if (enterItems) {
      setZone("items");
    }
  }

  function openSubmenuAt(index: number) {
    const entry = entries[index];
    if (entry?.kind !== "item" || !entry.submenu) {
      return;
    }
    setSubmenu(entry.submenu);
    setItemIndex(0);
    setZone("items");
  }

  function activate(index: number) {
    const entry = entries[index];
    if (entry?.kind !== "item" || entry.disabled) {
      return;
    }
    if (entry.id === "back") {
      setSubmenu(null);
      setZone("categories");
      return;
    }
    if (entry.submenu) {
      openSubmenuAt(index);
      return;
    }
    onAction(entry.id);
    // The action owns focus (a dialog, or a focus command such as Find). If
    // nothing claimed it, keep the keyboard user on the menu button.
    close(false);
    const doc = ownerDocumentOf(barRef.current);
    ownerWindowOf(barRef.current).requestAnimationFrame(() => {
      if (doc.activeElement === doc.body) {
        triggerRef.current?.focus({ preventScroll: true });
      }
    });
  }

  function onPopoverKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.altKey) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (submenu !== null) {
        setSubmenu(null);
        setZone("items");
        setItemIndex(Math.max(0, firstEnabledIndex(entries)));
        return;
      }
      close(true);
      return;
    }
    if (event.key === "Tab") {
      close(false);
      return;
    }
    if (zone === "categories") {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const next = (categoryIndex + delta + menus.length) % menus.length;
        showCategory(next, false);
        return;
      }
      if (event.key === "ArrowRight" || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        const menu = menus[categoryIndex];
        if (menu) {
          setZone("items");
          setItemIndex(Math.max(0, firstEnabledIndex(menu.entries)));
        }
        return;
      }
      if (event.key === "Home" || event.key === "End") {
        event.preventDefault();
        showCategory(event.key === "Home" ? 0 : menus.length - 1, false);
      }
      return;
    }

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const active = ownerDocumentOf(barRef.current).activeElement;
      const focusedIndex =
        [...itemRefs.current.entries()].find(
          ([, element]) => element === active,
        )?.[0] ?? activeItemIndex;
      const next = nextEnabledIndex(
        entries,
        focusedIndex,
        event.key === "ArrowDown" ? 1 : -1,
      );
      if (next >= 0) {
        setItemIndex(next);
      }
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      if (event.key === "Home") {
        setItemIndex(Math.max(0, firstEnabledIndex(entries)));
      } else {
        const last = nextEnabledIndex(entries, 0, -1);
        setItemIndex(last >= 0 ? last : 0);
      }
      return;
    }
    if (event.key === "ArrowRight") {
      const entry = entries[activeItemIndex];
      if (entry?.kind === "item" && entry.submenu) {
        event.preventDefault();
        openSubmenuAt(activeItemIndex);
      }
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (submenu !== null) {
        setSubmenu(null);
      }
      setZone("categories");
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      activate(activeItemIndex);
    }
  }

  return (
    <div className={styles.menuBar} ref={barRef} data-testid="browse-menu-bar">
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Browse menu"
        title="Browse menu"
        data-testid="browse-menu"
        onClick={() => {
          if (open) {
            close(true);
          } else {
            openMenu();
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            if (!open) {
              openMenu();
            }
          }
        }}
      >
        <span aria-hidden="true">☰</span>
        <span className={styles.triggerLabel}>Browse</span>
      </button>

      {open ? (
        <div
          className={styles.popover}
          data-browse-menu-popover=""
          style={{
            transform: clamp.shift ? `translateX(${clamp.shift}px)` : undefined,
          }}
          onKeyDown={onPopoverKeyDown}
        >
          <div className={styles.categories} role="menu" aria-label="Browse menus">
            {menus.map((menu, index) => (
              <button
                key={menu.id}
                ref={(node) => {
                  categoryRefs.current[index] = node;
                }}
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={menu.id === category && submenu === null}
                tabIndex={-1}
                className={
                  menu.id === category
                    ? styles.categoryActive
                    : styles.category
                }
                onClick={() => {
                  showCategory(index);
                }}
                onPointerEnter={() => {
                  if (menu.id !== category) {
                    showCategory(index);
                  }
                }}
              >
                {BROWSE_MENU_LABELS[menu.id]}
                <span className={styles.chevron} aria-hidden="true">
                  ›
                </span>
              </button>
            ))}
          </div>

          <div
            className={styles.items}
            role="menu"
            aria-label={
              submenu === null
                ? `${BROWSE_MENU_LABELS[category]} menu`
                : `${BROWSE_MENU_LABELS[category]} ${submenu} menu`
            }
            style={{ maxHeight: clamp.maxHeight }}
          >
            {entries.map((entry, index) => {
              if (entry.kind === "separator") {
                return <div key={`sep-${index}`} className={styles.divider} />;
              }
              if (entry.kind === "heading") {
                return (
                  <p key={`head-${index}`} className={styles.heading}>
                    {entry.label}
                  </p>
                );
              }
              return (
                <ItemButton
                  key={`${entry.id}-${index}`}
                  entry={entry}
                  register={(node) => {
                    if (node) {
                      itemRefs.current.set(index, node);
                    } else {
                      itemRefs.current.delete(index);
                    }
                  }}
                  active={index === activeItemIndex && zone === "items"}
                  onActivate={() => activate(index)}
                />
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ItemButton({
  entry,
  active,
  register,
  onActivate,
}: {
  entry: BrowseMenuItem;
  active: boolean;
  register: (node: HTMLButtonElement | null) => void;
  onActivate: () => void;
}) {
  const role =
    entry.radio === true
      ? "menuitemradio"
      : entry.checked !== undefined
        ? "menuitemcheckbox"
        : "menuitem";
  return (
    <button
      ref={register}
      type="button"
      role={role}
      aria-checked={role === "menuitem" ? undefined : entry.checked === true}
      aria-disabled={entry.disabled === true}
      aria-keyshortcuts={entry.shortcut}
      aria-haspopup={entry.submenu ? "menu" : undefined}
      tabIndex={-1}
      title={entry.description}
      className={[
        styles.item,
        entry.danger ? styles.danger : "",
        entry.checked ? styles.checked : "",
        active ? styles.itemActive : "",
      ]
        .filter(Boolean)
        .join(" ")}
      disabled={entry.disabled === true}
      onPointerEnter={() => {
        // Do not move focus by hover; the active row still follows the keyboard.
      }}
      onClick={onActivate}
    >
      {entry.flag === undefined ? (
        <span className={styles.check} aria-hidden="true">
          {entry.checked ? "✓" : ""}
        </span>
      ) : (
        <span
          className={styles.flagDot}
          style={{ background: flagColor(entry.flag) }}
          aria-hidden="true"
        />
      )}
      <span className={styles.label}>{entry.label}</span>
      {entry.submenu ? (
        <span className={styles.hint} aria-hidden="true">
          {entry.hint ? `${entry.hint} ›` : "›"}
        </span>
      ) : entry.hint ? (
        <span className={styles.hint}>{entry.hint}</span>
      ) : entry.shortcut ? (
        <span className={styles.shortcut} aria-hidden="true">
          {entry.shortcut}
        </span>
      ) : null}
    </button>
  );
}
