import { useEffect, useRef, useState } from "react";

import styles from "./ExportMenu.module.css";

export type ExportFormat = "json" | "csv_full" | "csv_simple";

export interface ExportMenuProps {
  label?: string;
  disabled?: boolean;
  direction?: "down" | "up";
  onExport: (format: ExportFormat) => void;
}

/** Compact JSON / full CSV / simple CSV menu shared by the notes editor and
 * the Browser selection bar. */
export function ExportMenu({
  label = "Export",
  disabled = false,
  direction = "down",
  onExport,
}: ExportMenuProps) {
  const [open, setOpen] = useState(false);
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
            onClick={() => choose("json")}
          >
            JSON (Library)
          </button>
          <button
            className={styles.item}
            type="button"
            role="menuitem"
            onClick={() => choose("csv_full")}
          >
            CSV (full)
          </button>
          <button
            className={styles.item}
            type="button"
            role="menuitem"
            onClick={() => choose("csv_simple")}
          >
            CSV (simple)
          </button>
        </div>
      ) : null}
    </div>
  );
}
