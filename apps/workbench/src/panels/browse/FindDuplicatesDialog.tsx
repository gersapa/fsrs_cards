import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type KeyboardEvent as ReactKeyboardEvent,
  type SetStateAction,
} from "react";
import { createPortal } from "react-dom";

import type {
  DuplicateGroupOut,
  DuplicateScanOut,
  NoteTypeOut,
} from "@fsrs-cards/api-client";

import { htmlToText } from "../../noteTypes/templateLanguage";
import { HelpButton } from "../../shell/HelpButton";
import { ownerDocumentOf, portalTargetOf } from "../../shell/portalTarget";
import { useEscapeToClose } from "../../shell/useEscapeToClose";
import { formatTimestamp } from "./browseUtils";
import {
  defaultSelection,
  groupCheckState,
  selectedNoteIds,
  setAllChecked,
  setGroupChecked,
  setKeeper,
  toggleNote,
  type DuplicateSelection,
} from "./findDuplicatesModel";
import styles from "./FindDuplicatesDialog.module.css";

export interface FindDuplicatesDialogProps {
  container: HTMLElement | null;
  noteTypes: NoteTypeOut[];
  /** The focused/selected card's note type, when there is one. */
  initialNoteTypeId: string | null;
  deckPaths: ReadonlyArray<{ id: string; path: string }>;
  load(noteTypeId: string, field: string): Promise<DuplicateScanOut>;
  /** Hand the checked notes to Browse's existing delete confirmation. */
  onDelete(noteIds: string[]): void;
  onClose(): void;
}

function firstField(noteType: NoteTypeOut | undefined): string {
  if (noteType === undefined || noteType.fields.length === 0) {
    return "";
  }
  return [...noteType.fields].sort(
    (left, right) => left.ordinal - right.ordinal,
  )[0]!.name;
}

function fieldLabel(value: string): string {
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function groupHeading(value: string): string {
  const text = htmlToText(value).trim();
  return text === "" ? "(empty)" : text;
}

export function FindDuplicatesDialog({
  container,
  noteTypes,
  initialNoteTypeId,
  deckPaths,
  load,
  onDelete,
  onClose,
}: FindDuplicatesDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const requestRef = useRef(0);
  const titleId = useId();
  const radioPrefix = useId();
  const initialType =
    noteTypes.find((type) => type.note_type_id === initialNoteTypeId) ??
    noteTypes[0];
  const [noteTypeId, setNoteTypeId] = useState(
    () => initialType?.note_type_id ?? "",
  );
  const [field, setField] = useState(() => firstField(initialType));
  const [scan, setScan] = useState<DuplicateScanOut | null>(null);
  const [selection, setSelection] = useState<DuplicateSelection | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const deckById = useMemo(
    () => new Map(deckPaths.map((deck) => [deck.id, deck.path])),
    [deckPaths],
  );
  const noteType = noteTypes.find((type) => type.note_type_id === noteTypeId);
  const fields = useMemo(
    () =>
      noteType === undefined
        ? []
        : [...noteType.fields].sort(
            (left, right) => left.ordinal - right.ordinal,
          ),
    [noteType],
  );

  useEscapeToClose(true, onClose, container, dialogRef);

  useEffect(() => {
    const doc = ownerDocumentOf(container ?? null);
    previousFocusRef.current = doc.activeElement as HTMLElement | null;
    const target =
      dialogRef.current?.querySelector<HTMLElement>("[data-autofocus]") ??
      dialogRef.current;
    target?.focus({ preventScroll: true });
    return () => {
      const previous = previousFocusRef.current;
      if (previous?.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [container]);

  useEffect(
    () => () => {
      // Ignore a response that arrives after the dialog closes.
      requestRef.current += 1;
    },
    [],
  );

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key !== "Tab") {
        return;
      }
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = ownerDocumentOf(container ?? null).activeElement;
      if (!event.shiftKey && active === last) {
        event.preventDefault();
        first?.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last?.focus();
      }
    },
    [container],
  );

  function chooseNoteType(nextId: string) {
    const nextType = noteTypes.find((type) => type.note_type_id === nextId);
    setNoteTypeId(nextId);
    setField(firstField(nextType));
    setScan(null);
    setSelection(null);
    setError(null);
  }

  function chooseField(nextField: string) {
    setField(nextField);
    setScan(null);
    setSelection(null);
    setError(null);
  }

  async function find() {
    if (noteType === undefined || field === "") {
      return;
    }
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    setLoading(true);
    setError(null);
    try {
      const result = await load(noteType.note_type_id, field);
      if (requestRef.current !== requestId) {
        return;
      }
      setScan(result);
      setSelection(defaultSelection(result));
    } catch (caught) {
      if (requestRef.current !== requestId) {
        return;
      }
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not scan for duplicate notes.",
      );
    } finally {
      if (requestRef.current === requestId) {
        setLoading(false);
      }
    }
  }

  const checkedCount = selection === null ? 0 : selectedNoteIds(selection).length;

  return createPortal(
    <div
      className={styles.backdrop}
      data-testid="browse-find-duplicates"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={handleKeyDown}
        tabIndex={-1}
      >
        <div className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            Find duplicates
          </h2>
          <div className={styles.headerActions}>
            <HelpButton
              topic="browse"
              subject="Find duplicates"
              hint="Scan the notes of one note type for the same value in a chosen field, then send all but the keeper to the Recycle Bin."
            />
            <button
              type="button"
              className={styles.close}
              aria-label="Close find duplicates"
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </div>

        <div className={styles.controls}>
          <label className={styles.field}>
            <span>Note type</span>
            <select
              className={styles.select}
              value={noteTypeId}
              data-autofocus
              disabled={loading}
              onChange={(event) => chooseNoteType(event.target.value)}
            >
              {noteTypes.map((type) => (
                <option key={type.note_type_id} value={type.note_type_id}>
                  {type.name}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            <span>Field</span>
            <select
              className={styles.select}
              value={field}
              disabled={loading || fields.length === 0}
              onChange={(event) => chooseField(event.target.value)}
            >
              {fields.map((item) => (
                <option key={item.name} value={item.name}>
                  {fieldLabel(item.name)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className={styles.button}
            disabled={loading || noteType === undefined || field === ""}
            onClick={() => void find()}
          >
            {loading ? "Finding…" : "Find duplicates"}
          </button>
        </div>

        <p className={styles.hint}>
          Pick a field that should be unique per note, such as a question id.
          Values match after Unicode normalization, whitespace collapse, and
          case folding. A shared field such as source groups every note.
        </p>

        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}

        {scan === null ? null : (
          <>
            <div className={styles.summary} data-testid="browse-duplicates-summary">
              <span>
                Scanned {scan.scanned} note{scan.scanned === 1 ? "" : "s"}
              </span>
              <span>
                {scan.group_count} duplicate group
                {scan.group_count === 1 ? "" : "s"}
              </span>
              <span>
                {scan.duplicate_note_count} extra cop
                {scan.duplicate_note_count === 1 ? "y" : "ies"}
              </span>
              {scan.truncated ? (
                <span className={styles.truncated}>
                  Showing the first groups and notes of each
                </span>
              ) : null}
              <span>
                <button
                  type="button"
                  className={styles.smallButton}
                  onClick={() =>
                    setSelection((current) =>
                      current === null
                        ? current
                        : setAllChecked(current, scan, true),
                    )
                  }
                >
                  Select all
                </button>{" "}
                <button
                  type="button"
                  className={styles.smallButton}
                  onClick={() =>
                    setSelection((current) =>
                      current === null
                        ? current
                        : setAllChecked(current, scan, false),
                    )
                  }
                >
                  Select none
                </button>
              </span>
            </div>
            <div className={styles.results}>
              {scan.groups.length === 0 ? (
                <p className={styles.empty}>
                  No duplicates found for this field.
                </p>
              ) : (
                scan.groups.map((group, groupIndex) => (
                  <DuplicateGroup
                    key={group.value}
                    group={group}
                    groupIndex={groupIndex}
                    radioPrefix={radioPrefix}
                    selection={selection}
                    deckById={deckById}
                    onChange={setSelection}
                  />
                ))
              )}
            </div>
          </>
        )}

        <div className={styles.footer}>
          {scan === null ? null : (
            <button
              type="button"
              className={`${styles.action} ${styles.danger}`}
              data-testid="browse-duplicates-delete"
              disabled={checkedCount === 0}
              onClick={() =>
                onDelete(selection === null ? [] : selectedNoteIds(selection))
              }
            >
              Move {checkedCount} selected to Recycle Bin…
            </button>
          )}
          <button type="button" className={styles.action} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>,
    portalTargetOf(container ?? null),
  );
}

function DuplicateGroup({
  group,
  groupIndex,
  radioPrefix,
  selection,
  deckById,
  onChange,
}: {
  group: DuplicateGroupOut;
  groupIndex: number;
  radioPrefix: string;
  selection: DuplicateSelection | null;
  deckById: ReadonlyMap<string, string>;
  onChange: Dispatch<SetStateAction<DuplicateSelection | null>>;
}) {
  const state = selection === null ? "none" : groupCheckState(selection, group);
  const keeper =
    selection?.keepers.get(group.value) ?? group.notes[0]?.note_id ?? null;

  return (
    <section className={styles.group}>
      <div className={styles.groupHeader}>
        <span className={styles.groupValue} title={group.display_value}>
          {groupHeading(group.display_value)}
        </span>
        <span className={styles.groupCount}>
          {group.note_count} note{group.note_count === 1 ? "" : "s"}
        </span>
        <span className={styles.groupActions}>
          <button
            type="button"
            className={styles.smallButton}
            aria-pressed={state === "all"}
            onClick={() =>
              onChange((current) =>
                current === null
                  ? current
                  : setGroupChecked(current, group, state !== "all"),
              )
            }
          >
            {state === "all" ? "None" : "All"}
          </button>
        </span>
      </div>
      {group.notes.map((note, noteIndex) => {
        const isKeeper = note.note_id === keeper;
        const checked =
          !isKeeper && (selection?.checked.has(note.note_id) ?? false);
        const preview = htmlToText(note.preview).trim();
        const tags =
          note.tags.length === 0
            ? null
            : note.tags.slice(0, 3).join(", ") +
              (note.tags.length > 3 ? ` +${note.tags.length - 3}` : "");
        return (
          <div className={styles.noteRow} key={note.note_id}>
            <input
              type="radio"
              className={styles.keepRadio}
              name={`${radioPrefix}-keeper-${groupIndex}`}
              aria-label={isKeeper ? "Keeper" : "Keep this note instead"}
              title="Keep this note and check the others"
              checked={isKeeper}
              onChange={() =>
                onChange((current) =>
                  current === null
                    ? current
                    : setKeeper(current, group, note.note_id),
                )
              }
            />
            <input
              type="checkbox"
              aria-label={`Move note ${noteIndex + 1} copy to the Recycle Bin`}
              checked={checked}
              disabled={isKeeper}
              onChange={() =>
                onChange((current) =>
                  current === null
                    ? current
                    : toggleNote(current, note.note_id),
                )
              }
            />
            <span className={styles.notePreview} title={preview}>
              {isKeeper ? (
                <span className={styles.keeperTag}>Keep</span>
              ) : null}{" "}
              {preview === "" ? "(empty)" : preview}
            </span>
            <span className={styles.noteMeta}>
              {deckById.get(note.deck_id) ?? "Unknown deck"} ·{" "}
              {note.card_count} card{note.card_count === 1 ? "" : "s"} ·{" "}
              {formatTimestamp(note.created_at)}
              {tags === null ? null : ` · ${tags}`}
            </span>
          </div>
        );
      })}
    </section>
  );
}
