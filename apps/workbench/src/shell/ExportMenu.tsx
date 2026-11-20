import { useEffect, useRef, useState } from "react";

import { helpUrl } from "./help";
import { usePlatform } from "./PanelServicesContext";
import styles from "./ExportMenu.module.css";

export type ExportFormat = "notes" | "cards";

export interface ExportMenuProps {
  label?: string;
  disabled?: boolean;
  direction?: "down" | "up";
  onExport: (format: ExportFormat) => void;
}

/** Compact notes/cards table menu shared by the notes editor and the Browser
 * selection bar. Both formats open the Transfer panel with the scope already
 * filled in; the panel owns options and saving. */
export function ExportMenu({
  label = "Export",
  disabled = false,
  direction = "down",
  onExport,
}: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const platform = usePlatform();
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // Closing the menu must not also close a host floating window.
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function choose(format: ExportFormat) {
    setOpen(false);
    onExport(format);
  }

  return (
    <div className={styles.anchor} ref={rootRef}>
      <button
        className={styles.trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
      >
        {label}
        <span className={styles.chevron} aria-hidden="true">
          ▾
        </span>
      </button>
      {open ? (
        <div
          className={`${styles.menu} ${
            direction === "up" ? styles.menuUp : ""
          }`}
          role="menu"
          aria-label={`${label} format`}
        >
          <button
            className={styles.item}
            type="button"
            role="menuitem"
            onClick={() => choose("notes")}
          >
            Notes table
          </button>
          <button
            className={styles.item}
            type="button"
            role="menuitem"
            onClick={() => choose("cards")}
          >
            Cards table
          </button>
          <div className={styles.divider} />
          <button
            className={styles.item}
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              void platform.openExternal(helpUrl("transfer"));
            }}
          >
            Help
          </button>
        </div>
      ) : null}
    </div>
  );
}
