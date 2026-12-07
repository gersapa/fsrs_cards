import type { DeckOut } from "@fsrs-cards/api-client";
import { useMemo, useRef, useState } from "react";

import type { HelpTopic } from "./help";
import { DialogFrame } from "./DialogFrame";
import {
  buildDeckChoices,
  clampHighlight,
  filterDeckChoices,
  initialDeckIndex,
} from "./deckPickerModel";
import pickerStyles from "./Picker.module.css";

/**
 * Searchable deck-path picker shared by the Browser and the note editor.
 *
 * `currentDeckId` is the deck the target already belongs to and is marked
 * separately from the draft highlight. A multi-note selection that spans decks
 * passes `mixed` instead, and no row is marked.
 */
export function DeckPickerDialog({
  decks,
  currentDeckId = null,
  mixed = false,
  initialDeckId = null,
  title,
  submitLabel,
  helpTopic,
  subject,
  hint,
  busy = false,
  canSubmit = true,
  coverViewport = false,
  onConfirm,
  onNewDeck,
  onClose,
}: {
  decks: DeckOut[];
  currentDeckId?: string | null;
  mixed?: boolean;
  initialDeckId?: string | null;
  title: string;
  submitLabel: string;
  helpTopic: HelpTopic;
  subject: string;
  hint: string;
  busy?: boolean;
  canSubmit?: boolean;
  coverViewport?: boolean;
  onConfirm: (deckId: string) => void;
  onNewDeck: () => void;
  onClose: () => void;
}) {
  const choices = useMemo(() => buildDeckChoices(decks), [decks]);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(() =>
    initialDeckIndex(choices, initialDeckId ?? currentDeckId),
  );
  const filterRef = useRef<HTMLInputElement | null>(null);

  const results = useMemo(
    () => filterDeckChoices(choices, query),
    [choices, query],
  );
  const activeIndex = clampHighlight(highlight, results.length);
  const active = results[activeIndex];

  function confirm(deckId: string | undefined = active?.deckId): void {
    if (!deckId || busy || !canSubmit) {
      return;
    }
    onConfirm(deckId);
  }

  function requestClose(): void {
    if (!busy) {
      onClose();
    }
  }

  return (
    <DialogFrame
      title={title}
      subject={subject}
      hint={hint}
      helpTopic={helpTopic}
      testId="deck-picker"
      className={pickerStyles.pickerWindow}
      coverViewport={coverViewport}
      onClose={requestClose}
    >
      <label className={pickerStyles.filterField}>
        <span>Filter</span>
        <input
          ref={filterRef}
          autoFocus
          aria-label="Filter decks"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setHighlight(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setHighlight(Math.min(activeIndex + 1, results.length - 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setHighlight(Math.max(0, activeIndex - 1));
            } else if (event.key === "Home") {
              event.preventDefault();
              setHighlight(0);
            } else if (event.key === "End") {
              event.preventDefault();
              setHighlight(Math.max(0, results.length - 1));
            } else if (event.key === "Enter" && active) {
              event.preventDefault();
              confirm(active.deckId);
            }
          }}
        />
      </label>
      {mixed ? (
        <p
          className={pickerStyles.mixedNotice}
          role="status"
          data-testid="deck-picker-mixed"
        >
          Mixed decks — the selected notes are in different decks.
        </p>
      ) : null}
      <ul className={pickerStyles.list} role="listbox" aria-label="Decks">
        {results.map((choice, index) => {
          const isCurrent = !mixed && choice.deckId === currentDeckId;
          return (
            <li key={choice.deckId}>
              <button
                className={
                  index === activeIndex
                    ? pickerStyles.rowActive
                    : pickerStyles.row
                }
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                aria-label={`${choice.path}${isCurrent ? " (current deck)" : ""}`}
                onClick={() => {
                  setHighlight(index);
                  filterRef.current?.focus();
                }}
                onDoubleClick={() => confirm(choice.deckId)}
              >
                <span className={pickerStyles.rowLabel}>{choice.path}</span>
                {isCurrent ? (
                  <span
                    className={pickerStyles.currentMark}
                    data-testid="deck-picker-current"
                  >
                    Current
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
        {results.length === 0 ? (
          <li className={pickerStyles.empty}>
            {choices.length === 0
              ? "No decks yet. Use New deck… to create one."
              : "No deck matches this filter."}
          </li>
        ) : null}
      </ul>
      <footer className={pickerStyles.footer}>
        <button
          className={pickerStyles.primary}
          type="button"
          disabled={!active || busy || !canSubmit}
          onClick={() => confirm(active?.deckId)}
        >
          {submitLabel}
        </button>
        <button
          className={pickerStyles.secondary}
          type="button"
          data-testid="deck-picker-new"
          disabled={busy}
          onClick={onNewDeck}
        >
          New deck…
        </button>
        <span className={pickerStyles.spacer} />
        <button
          className={pickerStyles.secondary}
          type="button"
          disabled={busy}
          onClick={requestClose}
        >
          Cancel
        </button>
      </footer>
    </DialogFrame>
  );
}
