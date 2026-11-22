import type { DeckOut } from "@fsrs-cards/api-client";
import { useMemo } from "react";

import { deckPathLabel } from "../../../shell/deckPath";
import { describeRsd } from "../../../shell/rsd";
import type { SavedSearch } from "../../../shell/savedSearches";
import styles from "../TransferPanel.module.css";
import {
  scopeKindLabel,
  scopeKindsFor,
  type ExportFormatId,
  type ExportScopeKind,
} from "./exportModel";

interface ScopeSectionProps {
  format: ExportFormatId;
  scopeKind: ExportScopeKind;
  onScopeKind(kind: ExportScopeKind): void;
  decks: DeckOut[];
  deckId: string;
  onDeckId(deckId: string): void;
  search: string;
  onSearch(search: string): void;
  savedSearches: SavedSearch[];
  savedSearchName: string;
  onSavedSearchName(name: string): void;
  browseNoteCount: number;
  noteList: string;
  onNoteList(value: string): void;
  disabled: boolean;
}

/** One shared scope control, filtered to the kinds the chosen format accepts. */
export function ScopeSection({
  format,
  scopeKind,
  onScopeKind,
  decks,
  deckId,
  onDeckId,
  search,
  onSearch,
  savedSearches,
  savedSearchName,
  onSavedSearchName,
  browseNoteCount,
  noteList,
  onNoteList,
  disabled,
}: ScopeSectionProps) {
  const deckById = useMemo(
    () => new Map(decks.map((deck) => [deck.deck_id, deck])),
    [decks],
  );
  const kinds = scopeKindsFor(format);
  const needsDeck = scopeKind === "deck" || scopeKind === "deck_subtrees";
  const selectedSavedSearch =
    savedSearches.find((saved) => saved.name === savedSearchName) ?? null;

  return (
    <section className={styles.section} data-testid="export-scope">
      <div className={styles.sectionHeader}>
        <h2>Scope</h2>
        <span className={styles.sectionMeta}>
          {kinds.length === 1
            ? scopeKindLabel(kinds[0]!)
            : "Narrow what the file contains."}
        </span>
      </div>
      <div className={styles.fieldGrid}>
        {kinds.length > 1 ? (
          <label className={styles.field}>
            <span>Scope</span>
            <select
              data-testid="export-scope-kind"
              value={scopeKind}
              disabled={disabled}
              onChange={(event) =>
                onScopeKind(event.target.value as ExportScopeKind)
              }
            >
              {kinds.map((kind) => (
                <option key={kind} value={kind}>
                  {scopeKindLabel(kind)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className={styles.scopeFixed}>{scopeKindLabel(kinds[0]!)}</p>
        )}

        {needsDeck ? (
          <label className={styles.field}>
            <span>Deck</span>
            <select
              data-testid="export-deck"
              value={deckId}
              disabled={disabled}
              onChange={(event) => onDeckId(event.target.value)}
            >
              <option value="">Choose a deck</option>
              {decks.map((deck) => (
                <option key={deck.deck_id} value={deck.deck_id}>
                  {deckPathLabel(deck, deckById)}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {scopeKind === "search" ? (
          <label className={`${styles.field} ${styles.fieldWide}`}>
            <span>Search</span>
            <input
              data-testid="export-search"
              value={search}
              disabled={disabled}
              placeholder="tag:pharmacology or deck:Medicine"
              onChange={(event) => onSearch(event.target.value)}
            />
          </label>
        ) : null}

        {scopeKind === "saved_search" ? (
          <label className={styles.field}>
            <span>Saved search</span>
            <select
              data-testid="export-saved-search"
              value={savedSearchName}
              disabled={disabled}
              onChange={(event) => onSavedSearchName(event.target.value)}
            >
              <option value="">Choose a saved search</option>
              {savedSearches.map((saved) => (
                <option key={saved.name} value={saved.name}>
                  {saved.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {scopeKind === "notes" ? (
          <label className={`${styles.field} ${styles.fieldWide}`}>
            <span>Note GUIDs</span>
            <textarea
              data-testid="export-note-list"
              rows={3}
              value={noteList}
              disabled={disabled}
              placeholder="One GUID per line or comma-separated"
              onChange={(event) => onNoteList(event.target.value)}
            />
          </label>
        ) : null}
      </div>

      {scopeKind === "browser_selection" ? (
        <p className={styles.hint} data-testid="export-selection-hint">
          {browseNoteCount} note{browseNoteCount === 1 ? "" : "s"} selected in
          the Browser.
          {browseNoteCount === 0
            ? " Select cards there to enable this scope."
            : ""}
        </p>
      ) : null}

      {scopeKind === "saved_search" && selectedSavedSearch?.rsd ? (
        <p className={styles.hint} data-testid="export-saved-search-rsd">
          This saved search is read-only here and also filters by{" "}
          {describeRsd(selectedSavedSearch.rsd)}.
        </p>
      ) : null}

      {scopeKind === "saved_search" && savedSearches.length === 0 ? (
        <p className={styles.hint}>
          No saved searches with a browser query yet. Save one from the Browser
          search bar.
        </p>
      ) : null}
    </section>
  );
}
