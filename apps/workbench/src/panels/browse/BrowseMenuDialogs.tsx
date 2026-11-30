import { useState } from "react";

import type { BrowserRowOut, DeckOut, NoteTypeOut } from "@fsrs-cards/api-client";

import {
  droppedPositionalValues,
  noteTypeChangeBlocked,
} from "../../noteEditor/noteTypeMapping";
import { deckPathLabel } from "../../shell/deckPath";
import { parseTagList } from "../../tags/tagList";
import styles from "./BrowsePanel.module.css";

function parseTags(value: string): string[] {
  return [...new Set(parseTagList(value))];
}

/** Add or remove exact tags on every selected note. */
export function BrowseTagsDialog({
  mode,
  noteCount,
  busy,
  onSubmit,
  onClose,
}: {
  mode: "add" | "remove";
  noteCount: number;
  busy: boolean;
  onSubmit: (tags: string[]) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const tags = parseTags(text);
  const title = mode === "add" ? "Add tags" : "Remove tags";

  return (
    <div
      className={styles.modalBackdrop}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <form
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onSubmit={(event) => {
          event.preventDefault();
          if (tags.length === 0 || busy) {
            return;
          }
          onSubmit(tags);
        }}
      >
        <div className={styles.modalHeader}>
          <h2 className={styles.modalTitle}>{title}</h2>
          <button
            type="button"
            className={styles.removeSaved}
            aria-label={`Close ${title}`}
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <p className={styles.modalHint}>
          {noteCount} selected note{noteCount === 1 ? "" : "s"}. Separate tags
          with commas; <code>::</code> is kept as part of a tag.
        </p>
        <label className={styles.modalLabel} htmlFor="browse-tags">
          Tags
        </label>
        <input
          id="browse-tags"
          className={styles.modalInput}
          value={text}
          placeholder="e.g. geography, exam::2026"
          onChange={(event) => setText(event.target.value)}
          autoFocus
        />
        {mode === "remove" ? (
          <p className={styles.modalHint}>
            Notes without these tags are left unchanged.
          </p>
        ) : null}
        <div className={styles.modalActions}>
          <button
            type="submit"
            className={styles.searchButton}
            disabled={tags.length === 0 || busy || noteCount === 0}
          >
            {mode === "add" ? "Add tags" : "Remove tags"}
          </button>
          <button type="button" className={styles.textButton} onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

/** Move every selected note to one deck. */
export function BrowseDeckDialog({
  decks,
  noteCount,
  busy,
  onSubmit,
  onClose,
}: {
  decks: DeckOut[];
  noteCount: number;
  busy: boolean;
  onSubmit: (deckId: string) => void;
  onClose: () => void;
}) {
  const byId = new Map(decks.map((deck) => [deck.deck_id, deck]));
  const options = decks
    .map((deck) => ({ id: deck.deck_id, path: deckPathLabel(deck, byId) }))
    .sort((left, right) => left.path.localeCompare(right.path));
  const [deckId, setDeckId] = useState(options[0]?.id ?? "");

  return (
    <div
      className={styles.modalBackdrop}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <form
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-label="Change deck"
        onSubmit={(event) => {
          event.preventDefault();
          if (deckId === "" || busy || noteCount === 0) {
            return;
          }
          onSubmit(deckId);
        }}
      >
        <div className={styles.modalHeader}>
          <h2 className={styles.modalTitle}>Change deck</h2>
          <button
            type="button"
            className={styles.removeSaved}
            aria-label="Close change deck"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <p className={styles.modalHint}>
          Moves {noteCount} selected note{noteCount === 1 ? "" : "s"} and all of
          their cards. Each card takes its new deck&apos;s preset.
        </p>
        <label className={styles.modalLabel} htmlFor="browse-change-deck">
          Deck
        </label>
        <select
          id="browse-change-deck"
          className={styles.modalInput}
          value={deckId}
          onChange={(event) => setDeckId(event.target.value)}
        >
          {options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.path}
            </option>
          ))}
        </select>
        <div className={styles.modalActions}>
          <button
            type="submit"
            className={styles.searchButton}
            disabled={deckId === "" || busy || noteCount === 0}
          >
            Move
          </button>
          <button type="button" className={styles.textButton} onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

/**
 * Convert every selected note to one target note type.
 *
 * Values map by position, matching the Notes editor and the backend. The
 * dialog is presentational: the Browser owns the request loop, busy state, and
 * failure message so it can refresh the table and the sidebar counts.
 */
export function BrowseNoteTypeDialog({
  rows,
  noteTypes,
  busy,
  error,
  onSubmit,
  onClose,
}: {
  rows: BrowserRowOut[];
  noteTypes: NoteTypeOut[];
  busy: boolean;
  error: string | null;
  onSubmit: (target: NoteTypeOut) => void;
  onClose: () => void;
}) {
  const notes = [...new Map(rows.map((row) => [row.note_id, row])).values()];
  const sourceTypes = [
    ...new Map(
      notes
        .map((row) => noteTypes.find((type) => type.key === row.note_type))
        .filter((type): type is NoteTypeOut => type !== undefined)
        .map((type) => [type.key, type]),
    ).values(),
  ];
  const sourceCounts = new Map<string, number>();
  for (const row of notes) {
    sourceCounts.set(row.note_type, (sourceCounts.get(row.note_type) ?? 0) + 1);
  }
  const [targetKey, setTargetKey] = useState(
    sourceTypes.length === 1 ? sourceTypes[0]!.key : "",
  );
  const target = noteTypes.find((type) => type.key === targetKey);
  const blocked = target
    ? sourceTypes
        .map((source) => ({
          source,
          reason: noteTypeChangeBlocked(source, target),
        }))
        .filter((entry) => entry.reason !== null)
    : [];
  const singleSource = sourceTypes.length === 1 ? sourceTypes[0] : undefined;
  const dropped =
    target && singleSource
      ? droppedPositionalValues(
          singleSource,
          target,
          notes[0]?.fields ?? {},
        )
      : [];
  const mayDrop =
    target !== undefined &&
    singleSource === undefined &&
    sourceTypes.some((source) => source.fields.length > target.fields.length);
  const crossToMc =
    target?.kind === "multiple_choice" &&
    sourceTypes.some((source) => source.kind !== "multiple_choice");
  const missingSource = notes.some(
    (row) => !noteTypes.some((type) => type.key === row.note_type),
  );
  const noChange =
    target !== undefined &&
    sourceTypes.length > 0 &&
    sourceTypes.every((source) => source.key === target.key);
  const canSubmit =
    target !== undefined &&
    !busy &&
    !missingSource &&
    blocked.length === 0 &&
    !noChange;

  return (
    <div
      className={styles.modalBackdrop}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <form
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-label="Change note type"
        onSubmit={(event) => {
          event.preventDefault();
          if (canSubmit && target) {
            onSubmit(target);
          }
        }}
      >
        <div className={styles.modalHeader}>
          <h2 className={styles.modalTitle}>Change note type</h2>
          <button
            type="button"
            className={styles.removeSaved}
            aria-label="Close change note type"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <p className={styles.modalHint}>
          Converts {notes.length} selected note{notes.length === 1 ? "" : "s"}.
          Field values map by position from each note&apos;s current type: field
          1 to field 1, field 2 to field 2, and so on. Extra target fields stay
          empty and extra source values are dropped.
        </p>
        {sourceTypes.length > 1 ? (
          <p className={styles.modalHint}>
            Current types:{" "}
            {sourceTypes
              .map(
                (source) =>
                  `${source.name} (${sourceCounts.get(source.key) ?? 0})`,
              )
              .join(", ")}
            .
          </p>
        ) : null}
        <label className={styles.modalLabel} htmlFor="browse-change-note-type">
          Target note type
        </label>
        <select
          id="browse-change-note-type"
          className={styles.modalInput}
          value={targetKey}
          onChange={(event) => setTargetKey(event.target.value)}
          autoFocus
        >
          <option value="" disabled>
            Choose a note type
          </option>
          {noteTypes.map((type) => (
            <option key={type.key} value={type.key}>
              {type.name} ({type.fields.length} field
              {type.fields.length === 1 ? "" : "s"})
            </option>
          ))}
        </select>
        {missingSource ? (
          <p className={styles.modalError} role="alert">
            Could not load the note types for this selection.
          </p>
        ) : null}
        {blocked.map(({ source, reason }) => (
          <p key={source.key} className={styles.modalError} role="alert">
            {source.name}: {reason}
          </p>
        ))}
        {crossToMc && blocked.length === 0 ? (
          <p className={styles.modalWarning} role="alert">
            Moving to Multiple Choice can put an old field into choice 1; review
            the choices and the correct answer after the change.
          </p>
        ) : null}
        {dropped.length > 0 ? (
          <p className={styles.modalWarning} role="alert">
            Values with no matching position will be dropped:{" "}
            {dropped.join(", ")}.
          </p>
        ) : null}
        {mayDrop ? (
          <p className={styles.modalWarning} role="alert">
            Some notes have more fields than the target; their extra values are
            dropped.
          </p>
        ) : null}
        {error ? (
          <p className={styles.modalError} role="alert">
            {error}
          </p>
        ) : null}
        <p className={styles.modalHint}>
          Matching cards keep their scheduling and review history; card types
          the target adds start fresh. The card editor closes after the change.
        </p>
        <div className={styles.modalActions}>
          <button
            type="submit"
            className={styles.searchButton}
            disabled={!canSubmit}
          >
            {busy ? "Changing…" : "Change note type"}
          </button>
          <button type="button" className={styles.textButton} onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
