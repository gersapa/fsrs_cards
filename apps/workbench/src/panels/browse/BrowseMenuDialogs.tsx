import { useState } from "react";

import type { DeckOut } from "@fsrs-cards/api-client";

import { deckPathLabel } from "../../shell/deckPath";
import styles from "./BrowsePanel.module.css";

function parseTags(value: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const part of value.split(",")) {
    const tag = part.trim();
    if (tag === "" || seen.has(tag)) {
      continue;
    }
    seen.add(tag);
    tags.push(tag);
  }
  return tags;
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
