import type { DeckOut, NoteTypeOut } from "@fsrs-cards/api-client";
import { useMemo } from "react";

import { deckPathLabel } from "../../../shell/deckPath";
import { HelpButton } from "../../../shell/HelpButton";
import styles from "../TransferPanel.module.css";

interface DestinationSectionProps {
  kind: "csv" | "archive" | "fszc";
  decks: DeckOut[];
  noteTypes: NoteTypeOut[];
  deckId: string;
  onDeckId(value: string): void;
  defaultNoteType: string;
  onDefaultNoteType(value: string): void;
  createMissingDecks: boolean;
  onCreateMissingDecks(value: boolean): void;
  uworldDeckPath: string;
  onUworldDeckPath(value: string): void;
  hasNoteTypeColumn?: boolean;
  hasDeckColumn?: boolean;
}

export function DestinationSection({
  kind,
  decks,
  noteTypes,
  deckId,
  onDeckId,
  defaultNoteType,
  onDefaultNoteType,
  createMissingDecks,
  onCreateMissingDecks,
  uworldDeckPath,
  onUworldDeckPath,
  hasNoteTypeColumn = false,
  hasDeckColumn = false,
}: DestinationSectionProps) {
  const deckById = useMemo(
    () => new Map(decks.map((deck) => [deck.deck_id, deck])),
    [decks],
  );

  if (kind === "archive") {
    return null;
  }

  return (
    <section className={styles.section} data-testid="import-destination">
      <div className={styles.sectionHeader}>
        <h2>
          Destination{" "}
          <HelpButton
            topic="transfer"
            hint="Where new notes land. Missing deck paths are created; a per-row note type or deck column overrides these defaults."
            subject="Import destination"
          />
        </h2>
      </div>
      {kind === "csv" ? (
        <div className={styles.fieldGrid}>
          <label className={styles.field}>
            <span>Default note type</span>
            <select
              data-testid="import-note-type"
              value={defaultNoteType}
              onChange={(event) => onDefaultNoteType(event.target.value)}
            >
              {noteTypes.map((type) => (
                <option key={type.key} value={type.key}>
                  {type.name}
                </option>
              ))}
            </select>
            <span className={styles.hint}>
              Rows use their note-type column when one is mapped.
            </span>
          </label>
          <label className={styles.field}>
            <span>Deck</span>
            <select
              data-testid="import-deck"
              value={deckId}
              onChange={(event) => onDeckId(event.target.value)}
            >
              {decks.map((deck) => (
                <option key={deck.deck_id} value={deck.deck_id}>
                  {deckPathLabel(deck, deckById)}
                </option>
              ))}
            </select>
            <span className={styles.hint}>
              {hasDeckColumn
                ? "A mapped deck column overrides this deck per row."
                : "Deck for rows without a deck column."}
            </span>
          </label>
          <label className={styles.inlineCheckbox}>
            <input
              type="checkbox"
              data-testid="import-create-decks"
              checked={createMissingDecks}
              onChange={(event) =>
                onCreateMissingDecks(event.target.checked)
              }
            />
            Create missing decks
          </label>
          {hasNoteTypeColumn ? (
            <p className={styles.hint}>
              The mapped note-type column resolves each row’s type; unknown
              types are row errors.
            </p>
          ) : null}
        </div>
      ) : (
        <div className={styles.fieldGrid}>
          <label className={`${styles.field} ${styles.fieldWide}`}>
            <span>Deck path</span>
            <input
              data-testid="import-uworld-deck-path"
              value={uworldDeckPath}
              placeholder="UWorld Step 1::2026"
              onChange={(event) => onUworldDeckPath(event.target.value)}
            />
            <span className={styles.hint}>
              Prefilled from the container when present. Missing ancestors are
              created. The fallback deck applies when neither this field nor
              the container names a path.
            </span>
          </label>
          <label className={styles.field}>
            <span>Fallback deck</span>
            <select
              data-testid="import-deck"
              value={deckId}
              onChange={(event) => onDeckId(event.target.value)}
            >
              {decks.map((deck) => (
                <option key={deck.deck_id} value={deck.deck_id}>
                  {deckPathLabel(deck, deckById)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </section>
  );
}
