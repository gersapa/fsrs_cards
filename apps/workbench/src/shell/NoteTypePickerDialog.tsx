import type { NoteTypeOut } from "@fsrs-cards/api-client";
import { useEffect, useMemo, useRef, useState } from "react";

import { DialogFrame } from "./DialogFrame";
import pickerStyles from "./Picker.module.css";
import styles from "./NoteTypePickerDialog.module.css";

/**
 * The searchable note-type list shared by the note editor and Review. Manage…
 * is shown only when the caller can open the note-type manager.
 */
export function NoteTypePickerDialog({
  noteTypes,
  selectedKey,
  blockedReasons = {},
  onChoose,
  onManage,
  onClose,
}: {
  noteTypes: NoteTypeOut[];
  selectedKey: string;
  blockedReasons?: Record<string, string>;
  onChoose: (key: string) => void;
  onManage?: () => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(() => {
    const index = noteTypes.findIndex((type) => type.key === selectedKey);
    return index >= 0 ? index : 0;
  });
  const [blockedMessage, setBlockedMessage] = useState<string | null>(null);
  const filterRef = useRef<HTMLInputElement | null>(null);

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) {
      return noteTypes;
    }
    return noteTypes.filter(
      (type) =>
        type.name.toLowerCase().includes(needle) ||
        type.fields.some((field) => field.name.toLowerCase().includes(needle)),
    );
  }, [noteTypes, query]);

  const active = results[Math.min(highlight, Math.max(0, results.length - 1))];

  const currentTypeName =
    noteTypes.find((type) => type.key === selectedKey)?.name ?? selectedKey;

  function choose(key: string): void {
    const reason = blockedReasons[key];
    if (reason) {
      setBlockedMessage(reason);
      // Return the cursor to the note's current type and clear the filter so
      // it is visible; the user can try another target or cancel.
      setQuery("");
      const index = noteTypes.findIndex((type) => type.key === selectedKey);
      setHighlight(index >= 0 ? index : 0);
      return;
    }
    onChoose(key);
  }

  function handleClose(): void {
    if (blockedMessage) {
      setBlockedMessage(null);
      return;
    }
    onClose();
  }

  useEffect(() => {
    if (!blockedMessage) {
      filterRef.current?.focus();
    }
  }, [blockedMessage]);

  return (
    <DialogFrame
      helpTopic="note-types"
      testId="note-type-dialog"
      title="Choose Note Type"
      subject="note type picker"
      hint="Pick the note type that decides which cards this note creates."
      className={pickerStyles.pickerWindow}
      onClose={handleClose}
    >
      <label className={pickerStyles.filterField}>
        <span>Filter</span>
        <input
          ref={filterRef}
          autoFocus
          aria-label="Filter note types"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setHighlight(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setHighlight((current) =>
                Math.min(current + 1, Math.max(0, results.length - 1)),
              );
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setHighlight((current) => Math.max(0, current - 1));
            } else if (event.key === "Enter" && active) {
              event.preventDefault();
              choose(active.key);
            }
          }}
        />
      </label>
      <ul className={pickerStyles.list} role="listbox" aria-label="Note types">
        {results.map((type, index) => (
          <li key={type.note_type_id}>
            <button
              className={index === highlight ? pickerStyles.rowActive : pickerStyles.row}
              type="button"
              role="option"
              aria-selected={index === highlight}
              onClick={() => setHighlight(index)}
              onDoubleClick={() => choose(type.key)}
            >
              <span>{type.name}</span>
              <span className={pickerStyles.rowMeta}>
                {`${type.note_count} note${type.note_count === 1 ? "" : "s"}`}
              </span>
            </button>
          </li>
        ))}
        {results.length === 0 ? (
          <li className={pickerStyles.empty}>No note type matches this filter.</li>
        ) : null}
      </ul>
      <footer className={pickerStyles.footer}>
        <button
          className={pickerStyles.primary}
          type="button"
          disabled={!active}
          onClick={() => active && choose(active.key)}
        >
          Choose
        </button>
        {onManage ? (
          <button className={pickerStyles.secondary} type="button" onClick={onManage}>
            Manage…
          </button>
        ) : null}
        <span className={pickerStyles.spacer} />
        <button className={pickerStyles.secondary} type="button" onClick={onClose}>
          Cancel
        </button>
      </footer>
      {blockedMessage ? (
        <div
          className={styles.messageBackdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) {
              setBlockedMessage(null);
            }
          }}
        >
          <div
            className={styles.messageDialog}
            role="alertdialog"
            aria-modal="true"
            aria-label="Cannot change note type"
          >
            <h3>Cannot change note type</h3>
            <p className={styles.messageText}>{blockedMessage}</p>
            <p className={styles.messageText}>
              The note keeps its current type: {currentTypeName}.
            </p>
            <div className={styles.messageActions}>
              <button
                autoFocus
                className={pickerStyles.primary}
                type="button"
                onClick={() => setBlockedMessage(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </DialogFrame>
  );
}
