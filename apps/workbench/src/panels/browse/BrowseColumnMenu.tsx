import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  BROWSE_COLUMNS,
  browserColumn,
  fieldNameOf,
  isFieldColumnId,
  type BrowseColumnKey,
} from "./browseUtils";
import type { DueDisplay } from "./dueDisplay";
import type { ImportanceDisplay } from "./importanceDisplay";
import type { BrowseCellKey } from "./pinnedColumn";
import { ownerDocumentOf, ownerWindowOf, portalTargetOf } from "../../shell/portalTarget";
import styles from "./BrowsePanel.module.css";

export interface AvailableField {
  name: string;
  noteTypes: string[];
}

/**
 * Anki-style column chooser: right-clicking a column header opens this list.
 * Every column can be toggled; the Fields submenu adds note-field columns.
 */
export function BrowseColumnMenu({
  anchor,
  container,
  visible,
  availableFields,
  activeColumn,
  pinnedColumn,
  dueDisplay,
  importanceDisplay,
  onPin,
  onUnpin,
  onDueDisplay,
  onImportanceDisplay,
  onToggle,
  onToggleField,
  onReset,
  onClose,
}: {
  anchor: DOMRect;
  container: HTMLElement | null;
  visible: BrowseColumnKey[];
  availableFields: readonly AvailableField[];
  activeColumn: BrowseCellKey;
  pinnedColumn: BrowseCellKey | null;
  dueDisplay: DueDisplay;
  importanceDisplay: ImportanceDisplay;
  onPin: (column: BrowseCellKey) => void;
  onUnpin: () => void;
  onDueDisplay: (value: DueDisplay) => void;
  onImportanceDisplay: (value: ImportanceDisplay) => void;
  onToggle: (id: BrowseColumnKey) => void;
  onToggleField: (name: string) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const portalRoot = portalTargetOf(container);
  const layerRef = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState<"main" | "fields">("main");
  const [position, setPosition] = useState<{ top: number; left: number } | null>(
    null,
  );
  const width = 260;

  useLayoutEffect(() => {
    const target = layerRef.current;
    const height = target?.offsetHeight ?? 420;
    const win = ownerWindowOf(container);
    const margin = 8;
    const left = Math.min(
      Math.max(margin, anchor.left),
      Math.max(margin, win.innerWidth - width - margin),
    );
    const below = anchor.bottom + 4;
    const top =
      below + height <= win.innerHeight - margin
        ? below
        : Math.max(margin, anchor.top - height - 4);
    setPosition({ top, left });
  }, [anchor, container]);

  useLayoutEffect(() => {
    const target = layerRef.current;
    if (!target) {
      return;
    }
    const first = target.querySelector<HTMLButtonElement>(
      "button:not(:disabled)",
    );
    first?.focus();
  }, [view]);

  useLayoutEffect(() => {
    const doc = ownerDocumentOf(container);
    const win = ownerWindowOf(container);
    const onPointerDown = (event: PointerEvent) => {
      if (!layerRef.current?.contains(event.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
        return;
      }
      const buttons = [
        ...(layerRef.current?.querySelectorAll<HTMLButtonElement>(
          "button:not(:disabled)",
        ) ?? []),
      ];
      const current = buttons.indexOf(
        doc.activeElement as HTMLButtonElement,
      );
      if (buttons.length === 0) {
        return;
      }
      event.preventDefault();
      const next =
        event.key === "ArrowDown"
          ? (current + 1 + buttons.length) % buttons.length
          : (current - 1 + buttons.length) % buttons.length;
      buttons[next]?.focus();
    };
    const onResize = () => onClose();
    doc.addEventListener("pointerdown", onPointerDown, true);
    win.addEventListener("keydown", onKeyDown);
    win.addEventListener("resize", onResize);
    return () => {
      doc.removeEventListener("pointerdown", onPointerDown, true);
      win.removeEventListener("keydown", onKeyDown);
      win.removeEventListener("resize", onResize);
    };
  }, [container, onClose]);

  const activeLabel =
    activeColumn === "match"
      ? "Match"
      : browserColumn(activeColumn)?.label ?? "this column";
  const selectedFieldNames = visible
    .filter(isFieldColumnId)
    .map((id) => fieldNameOf(id));
  const availableNames = new Set(
    availableFields.map((field) => field.name),
  );
  const fieldRows = [
    ...availableFields,
    ...selectedFieldNames
      .filter((name) => !availableNames.has(name))
      .map((name) => ({ name, noteTypes: [] as string[] })),
  ];

  return createPortal(
    <div
      ref={layerRef}
      className={styles.columnMenu}
      style={{
        width,
        ...(position ? { top: position.top, left: position.left } : {}),
      }}
      role="menu"
      aria-label="Columns"
      data-testid="browse-column-menu"
    >
      {view === "main" ? (
        <>
          <button
            type="button"
            className={styles.columnMenuItem}
            role="menuitem"
            onClick={() => setView("fields")}
          >
            <span className={styles.columnMenuCheck} aria-hidden="true">
              ›
            </span>
            <span>Fields</span>
          </button>
          <div className={styles.columnMenuSeparator} role="separator" />
          <p className={styles.columnMenuTitle}>Pin</p>
          <button
            type="button"
            className={styles.columnMenuItem}
            role="menuitem"
            aria-label={`Pin columns through ${activeLabel}`}
            disabled={visible.length === 0}
            onClick={() => onPin(activeColumn)}
          >
            <span className={styles.columnMenuCheck} aria-hidden="true">
              {pinnedColumn === activeColumn ? "✓" : ""}
            </span>
            <span>Pin columns through {activeLabel}</span>
          </button>
          <button
            type="button"
            className={styles.columnMenuItem}
            role="menuitem"
            disabled={pinnedColumn === null}
            onClick={onUnpin}
          >
            <span className={styles.columnMenuCheck} aria-hidden="true" />
            <span>Unpin columns</span>
          </button>
          <div className={styles.columnMenuSeparator} role="separator" />
          <p className={styles.columnMenuTitle}>Due display</p>
          {(["date", "days"] as const).map((value) => (
            <button
              key={value}
              type="button"
              className={styles.columnMenuItem}
              role="menuitemradio"
              aria-checked={dueDisplay === value}
              aria-label={value === "date" ? "Due.date" : "Due.days"}
              onClick={() => onDueDisplay(value)}
            >
              <span className={styles.columnMenuCheck} aria-hidden="true">
                {dueDisplay === value ? "✓" : ""}
              </span>
              <span>{value === "date" ? "Due.date" : "Due.days"}</span>
            </button>
          ))}
          <div className={styles.columnMenuSeparator} role="separator" />
          <p className={styles.columnMenuTitle}>Importance display</p>
          {(["labels", "values"] as const).map((value) => (
            <button
              key={value}
              type="button"
              className={styles.columnMenuItem}
              role="menuitemradio"
              aria-checked={importanceDisplay === value}
              aria-label={
                value === "labels" ? "Importance.labels" : "Importance.values"
              }
              onClick={() => onImportanceDisplay(value)}
            >
              <span className={styles.columnMenuCheck} aria-hidden="true">
                {importanceDisplay === value ? "✓" : ""}
              </span>
              <span>
                {value === "labels" ? "Importance.labels" : "Importance.values"}
              </span>
            </button>
          ))}
          <div className={styles.columnMenuSeparator} role="separator" />
          <p className={styles.columnMenuTitle}>Columns</p>
          {BROWSE_COLUMNS.map((column) => {
            const checked = visible.includes(column.id);
            return (
              <button
                key={column.id}
                type="button"
                className={styles.columnMenuItem}
                role="menuitemcheckbox"
                aria-checked={checked}
                aria-label={column.label}
                title={column.description}
                onClick={() => onToggle(column.id)}
              >
                <span className={styles.columnMenuCheck} aria-hidden="true">
                  {checked ? "✓" : ""}
                </span>
                <span>{column.label}</span>
              </button>
            );
          })}
          <div className={styles.columnMenuSeparator} role="separator" />
          <button
            type="button"
            className={styles.columnMenuReset}
            role="menuitem"
            onClick={onReset}
          >
            Reset to defaults
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            className={styles.columnMenuItem}
            role="menuitem"
            onClick={() => setView("main")}
          >
            <span className={styles.columnMenuCheck} aria-hidden="true">
              ‹
            </span>
            <span>Back</span>
          </button>
          <div className={styles.columnMenuSeparator} role="separator" />
          <p className={styles.columnMenuTitle}>Fields</p>
          {fieldRows.length === 0 ? (
            <p className={styles.columnMenuHint}>No fields found.</p>
          ) : (
            fieldRows.map((field) => {
              const checked = selectedFieldNames.includes(field.name);
              return (
                <button
                  key={field.name}
                  type="button"
                  className={styles.columnMenuItem}
                  role="menuitemcheckbox"
                  aria-checked={checked}
                  aria-label={field.name}
                  title={
                    field.noteTypes.length > 0
                      ? field.noteTypes.join(", ")
                      : "Not in the current note types"
                  }
                  onClick={() => onToggleField(field.name)}
                >
                  <span
                    className={styles.columnMenuCheck}
                    aria-hidden="true"
                  >
                    {checked ? "✓" : ""}
                  </span>
                  <span>{field.name}</span>
                </button>
              );
            })
          )}
        </>
      )}
    </div>,
    portalRoot,
  );
}
