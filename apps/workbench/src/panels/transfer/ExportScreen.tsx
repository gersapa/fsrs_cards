import type {
  CsvExportScope,
  DeckOut,
  ExportScope,
  NoteTypeOut,
} from "@fsrs-cards/api-client";
import { useEffect, useMemo, useState } from "react";

import { exportedFileNotice } from "../../platform/saveLocation";
import { getBrowseSelection } from "../../shell/browseSelection";
import { HelpButton } from "../../shell/HelpButton";
import { usePlatform, useServices } from "../../shell/PanelServicesContext";
import {
  grammarSavedSearches,
  loadSavedSearches,
  type SavedSearch,
} from "../../shell/savedSearches";
import {
  takePendingExportIntent,
  type TransferExportIntent,
} from "../../shell/transferExport";
import { deckPathLabel } from "../../shell/deckPath";
import { DeckArchiveExport } from "./DeckArchiveExport";
import { FullCollectionExport } from "./FullCollectionExport";
import {
  countCsvRows,
  noteGuidsFromList,
  safeFileBase,
} from "./exportScopes";
import {
  readTransferExportDelimiter,
  subscribeTransferDelimiters,
} from "../../transfer/transferPreferences";
import styles from "./TransferPanel.module.css";

type JsonScopeKind =
  | "collection"
  | "deck"
  | "deck_subtrees"
  | "search"
  | "browser_selection"
  | "saved_search"
  | "notes";
type CsvSourceKind =
  | "collection"
  | "deck"
  | "deck_subtrees"
  | "search"
  | "browser_selection"
  | "saved_search"
  | "notes";
type CsvFormat = "qa" | "simple";

interface ExportScreenProps {
  decks: DeckOut[];
  noteTypes: NoteTypeOut[];
  initialDeckId: string;
  intent?: TransferExportIntent | null;
  intentNonce?: number;
  hidden?: boolean;
}

/**
 * Export surface. Slice 10 replaces these three blocks with the unified
 * five-format export screen; for now the existing export flows are preserved.
 */
export function ExportScreen({
  decks,
  noteTypes,
  initialDeckId,
  intent,
  intentNonce,
  hidden = false,
}: ExportScreenProps) {
  const { client } = useServices();
  const platform = usePlatform();
  const [exportDeckId, setExportDeckId] = useState(initialDeckId);
  const [exportNoteType, setExportNoteType] = useState("");
  const [exportDelimiter, setExportDelimiter] = useState<string>(
    () => readTransferExportDelimiter() || ",",
  );
  const [exportJsonScope, setExportJsonScope] =
    useState<JsonScopeKind>("collection");
  const [exportCsvSource, setExportCsvSource] =
    useState<CsvSourceKind>("search");
  const [exportCsvFormat, setExportCsvFormat] = useState<CsvFormat>("qa");
  const [exportIncludeGuid, setExportIncludeGuid] = useState(true);
  const [exportSearch, setExportSearch] = useState("");
  const [exportSavedSearch, setExportSavedSearch] = useState("");
  const [exportNoteList, setExportNoteList] = useState("");
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>([]);
  const [browseNoteIds, setBrowseNoteIds] = useState<string[]>(() =>
    getBrowseSelection(),
  );
  const [exportJsonCount, setExportJsonCount] = useState<number | null>(null);
  const [exportCsvRows, setExportCsvRows] = useState<number | null>(null);
  const [jsonDownloadName, setJsonDownloadName] = useState(
    "fsrs-cards-library.json",
  );
  const [csvDownloadName, setCsvDownloadName] = useState("fsrs-cards.csv");
  const [jsonText, setJsonText] = useState("");
  const [csvText, setCsvText] = useState("");
  const [jsonNotice, setJsonNotice] = useState<string | null>(null);
  const [csvNotice, setCsvNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const deckById = useMemo(
    () => new Map(decks.map((deck) => [deck.deck_id, deck])),
    [decks],
  );

  useEffect(() => {
    if (initialDeckId) {
      setExportDeckId(initialDeckId);
    }
  }, [initialDeckId]);

  useEffect(
    () =>
      subscribeTransferDelimiters(() => {
        setExportDelimiter(readTransferExportDelimiter() || ",");
      }),
    [],
  );

  useEffect(() => {
    setSavedSearches(loadSavedSearches());
  }, []);

  useEffect(() => {
    setBrowseNoteIds(getBrowseSelection());
  }, []);

  function applyIntent(next: TransferExportIntent) {
    if (next.format === "json") {
      setExportJsonScope(next.scopeKind);
      if (next.deckId) {
        setExportDeckId(next.deckId);
      }
    } else {
      setExportCsvSource(next.sourceKind);
    }
  }

  useEffect(() => {
    const pending = takePendingExportIntent();
    if (pending) {
      applyIntent(pending);
    }
  }, []);

  useEffect(() => {
    if (intent) {
      applyIntent(intent);
    }
    // A nonce applies the same intent again on a repeated request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intentNonce]);

  const exportableSavedSearches = useMemo(
    () => grammarSavedSearches(savedSearches),
    [savedSearches],
  );
  const selectedSavedSearch = useMemo(
    () =>
      exportableSavedSearches.find(
        (search) => search.name === exportSavedSearch,
      ) ?? null,
    [exportSavedSearch, exportableSavedSearches],
  );

  function resolvedJsonScope(): ExportScope | null {
    switch (exportJsonScope) {
      case "collection":
        return { kind: "collection" };
      case "deck":
        return exportDeckId
          ? { kind: "deck", deck_id: exportDeckId, include_subdecks: false }
          : null;
      case "deck_subtrees":
        return exportDeckId
          ? { kind: "deck", deck_id: exportDeckId, include_subdecks: true }
          : null;
      case "search":
        return { kind: "search", query: exportSearch };
      case "browser_selection":
        return browseNoteIds.length > 0
          ? { kind: "notes", note_ids: browseNoteIds }
          : null;
      case "saved_search":
        return selectedSavedSearch
          ? { kind: "search", query: selectedSavedSearch.query }
          : null;
      case "notes": {
        const guids = noteGuidsFromList(exportNoteList);
        return guids.length > 0
          ? { kind: "notes", note_guids: guids }
          : null;
      }
    }
  }

  function resolvedCsvScope(): CsvExportScope | null {
    switch (exportCsvSource) {
      case "collection":
        return { kind: "collection" };
      case "deck":
        return exportDeckId
          ? { kind: "deck", deck_id: exportDeckId, include_subdecks: false }
          : null;
      case "deck_subtrees":
        return exportDeckId
          ? { kind: "deck", deck_id: exportDeckId, include_subdecks: true }
          : null;
      case "search":
        return { kind: "search", query: exportSearch };
      case "browser_selection":
        return browseNoteIds.length > 0
          ? { kind: "notes", note_ids: browseNoteIds }
          : null;
      case "saved_search":
        return selectedSavedSearch
          ? { kind: "search", query: selectedSavedSearch.query }
          : null;
      case "notes": {
        const guids = noteGuidsFromList(exportNoteList);
        return guids.length > 0
          ? { kind: "notes", note_guids: guids }
          : null;
      }
    }
  }

  const jsonScope = resolvedJsonScope();
  const csvScope = resolvedCsvScope();

  function exportDeckLabel(): string {
    const deck = decks.find((entry) => entry.deck_id === exportDeckId);
    return deck ? deckPathLabel(deck, deckById) : "deck";
  }

  function jsonFileName(): string {
    switch (exportJsonScope) {
      case "collection":
        return "fsrs-cards-library.json";
      case "deck":
      case "deck_subtrees":
        return `${safeFileBase(exportDeckLabel())}.json`;
      case "search":
        return "fsrs-cards-search.json";
      case "browser_selection":
        return "fsrs-cards-selection.json";
      case "saved_search":
        return `${safeFileBase(selectedSavedSearch?.name ?? "search")}.json`;
      case "notes":
        return "fsrs-cards-note-list.json";
    }
  }

  function csvFileName(): string {
    return exportCsvFormat === "simple"
      ? "fsrs-cards-fields.csv"
      : "fsrs-cards-qa.csv";
  }

  async function exportJson() {
    const scope = resolvedJsonScope();
    if (!scope) {
      return;
    }
    setBusy(true);
    setError(null);
    setJsonNotice(null);
    setExportJsonCount(null);
    try {
      const payload = await client.exportJson({ scope });
      const text = JSON.stringify(payload, null, 2);
      const suggestedName = jsonFileName();
      setJsonText(text);
      setJsonDownloadName(suggestedName);
      const result = await platform.saveTextFile(suggestedName, text, {
        mime: "application/json",
        description: "FSRS Cards Library JSON",
        extension: "json",
      });
      if (!result.saved) {
        setJsonNotice("Export cancelled.");
      } else {
        setJsonDownloadName(result.fileName);
        setJsonNotice(exportedFileNotice("“Library JSON”", result));
      }
      const notes = payload.notes;
      setExportJsonCount(Array.isArray(notes) ? notes.length : null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Export failed.");
    } finally {
      setBusy(false);
    }
  }

  async function saveJsonAs() {
    if (!jsonText) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await platform.saveTextFile(jsonDownloadName, jsonText, {
        mime: "application/json",
        description: "FSRS Cards Library JSON",
        extension: "json",
      });
      if (!result.saved) {
        setJsonNotice("Export cancelled.");
        return;
      }
      setJsonDownloadName(result.fileName);
      setJsonNotice(exportedFileNotice("“Library JSON”", result));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Export failed.");
    } finally {
      setBusy(false);
    }
  }

  async function exportCsv() {
    const scope = resolvedCsvScope();
    if (!scope) {
      return;
    }
    setBusy(true);
    setError(null);
    setCsvNotice(null);
    setExportCsvRows(null);
    try {
      const csv = await client.exportCsv({
        scope,
        noteType: exportNoteType || undefined,
        delimiter: exportDelimiter,
        format: exportCsvFormat,
        includeGuid: exportIncludeGuid,
      });
      const suggestedName = csvFileName();
      setCsvText(csv);
      setCsvDownloadName(suggestedName);
      const simple = exportCsvFormat === "simple";
      const result = await platform.saveTextFile(suggestedName, csv, {
        mime: "text/csv",
        description: simple
          ? "FSRS Cards fields-only CSV"
          : "FSRS Cards Q&A CSV",
        extension: "csv",
      });
      if (!result.saved) {
        setCsvNotice("Export cancelled.");
      } else {
        setCsvDownloadName(result.fileName);
        setCsvNotice(
          exportedFileNotice(simple ? "“fields-only CSV”" : "“Q&A CSV”", result),
        );
      }
      setExportCsvRows(countCsvRows(csv));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "CSV export failed.");
    } finally {
      setBusy(false);
    }
  }

  async function saveCsvAs() {
    if (!csvText) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const simple = exportCsvFormat === "simple";
      const result = await platform.saveTextFile(csvDownloadName, csvText, {
        mime: "text/csv",
        description: simple
          ? "FSRS Cards fields-only CSV"
          : "FSRS Cards Q&A CSV",
        extension: "csv",
      });
      if (!result.saved) {
        setCsvNotice("Export cancelled.");
        return;
      }
      setCsvDownloadName(result.fileName);
      setCsvNotice(
        exportedFileNotice(simple ? "“fields-only CSV”" : "“Q&A CSV”", result),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "CSV export failed.");
    } finally {
      setBusy(false);
    }
  }

  function searchControl(testId: string) {
    return (
      <label>
        Search
        <input
          data-testid={testId}
          value={exportSearch}
          onChange={(event) => setExportSearch(event.target.value)}
          placeholder="tag:pharmacology or deck:Medicine"
        />
      </label>
    );
  }

  function savedSearchControl(testId: string) {
    return (
      <label>
        Saved search
        <select
          data-testid={testId}
          value={exportSavedSearch}
          onChange={(event) => setExportSavedSearch(event.target.value)}
        >
          <option value="">Choose a saved search</option>
          {exportableSavedSearches.map((search) => (
            <option key={search.name} value={search.name}>
              {search.name}
            </option>
          ))}
        </select>
      </label>
    );
  }

  function selectionHint() {
    const count = browseNoteIds.length;
    return (
      <p className={styles.hint}>
        {count} note{count === 1 ? "" : "s"} selected in the Browser.
        {count === 0 ? " Select cards there to enable this scope." : ""}
      </p>
    );
  }

  function noteListControl(testId: string) {
    return (
      <label>
        Note GUIDs
        <textarea
          data-testid={testId}
          rows={3}
          value={exportNoteList}
          placeholder="One GUID per line or comma-separated"
          onChange={(event) => setExportNoteList(event.target.value)}
        />
      </label>
    );
  }

  return (
    <div
      role="tabpanel"
      id="transfer-panel-export"
      aria-labelledby="transfer-tab-export"
      data-testid="export-surface"
      hidden={hidden}
    >
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      <section className={styles.block}>
        <h2>
          Library JSON{" "}
          <HelpButton
            topic="transfer"
            hint="Library JSON at the selected scope: the whole collection, a deck or its subdecks, a search, the Browser selection, a saved search, or a note GUID list."
            subject="Library JSON export"
          />
        </h2>
        <div className={styles.row}>
          <label>
            Scope
            <select
              data-testid="export-json-scope"
              value={exportJsonScope}
              onChange={(event) =>
                setExportJsonScope(event.target.value as JsonScopeKind)
              }
            >
              <option value="collection">Whole collection</option>
              <option value="deck">Deck</option>
              <option value="deck_subtrees">Deck + subdecks</option>
              <option value="search">Search</option>
              <option value="browser_selection">Browser selection</option>
              <option value="saved_search">Saved search</option>
              <option value="notes">Note list</option>
            </select>
          </label>
          {exportJsonScope === "deck" ||
          exportJsonScope === "deck_subtrees" ? (
            <label>
              Deck
              <select
                data-testid="export-json-deck"
                value={exportDeckId}
                onChange={(event) => setExportDeckId(event.target.value)}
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
          {exportJsonScope === "saved_search"
            ? savedSearchControl("export-json-saved-search")
            : null}
        </div>
        {exportJsonScope === "search"
          ? searchControl("export-json-search")
          : null}
        {exportJsonScope === "browser_selection" ? selectionHint() : null}
        {exportJsonScope === "notes"
          ? noteListControl("export-json-note-list")
          : null}
        {exportJsonScope === "saved_search" &&
        exportableSavedSearches.length === 0 ? (
          <p className={styles.hint}>
            {savedSearches.length === 0
              ? "No saved searches yet. Save one from the Browser search bar."
              : "Saved searches with a semantic meaning are Browse-only and cannot be used as export scopes."}
          </p>
        ) : null}
        <div className={styles.actions}>
          <button
            className={styles.primary}
            type="button"
            onClick={() => void exportJson()}
            disabled={busy || jsonScope === null}
          >
            Export JSON
          </button>
          <button
            className={styles.ghost}
            type="button"
            disabled={busy || !jsonText}
            onClick={() => void saveJsonAs()}
          >
            Save as…
          </button>
        </div>
        {jsonNotice ? (
          <p className={styles.message} data-testid="export-json-notice">
            {jsonNotice}
          </p>
        ) : null}
        {exportJsonCount !== null ? (
          <p className={styles.message}>
            Exported {exportJsonCount} note
            {exportJsonCount === 1 ? "" : "s"}.
          </p>
        ) : null}
        <p className={styles.hint}>
          A scoped Library JSON still restores into an empty library or merges
          content into an existing one. Deck scopes are exact unless “Deck +
          subdecks” is selected.
        </p>
        <textarea
          aria-label="JSON payload"
          rows={12}
          value={jsonText}
          placeholder="Library JSON appears here."
          onChange={(event) => setJsonText(event.target.value)}
        />
      </section>

      <section className={styles.block}>
        <h2>
          Q&amp;A CSV / TSV{" "}
          <HelpButton
            topic="transfer"
            hint="One row per note, one note type and one destination deck. Q&A writes fields plus tags, priority, and retention; Fields only writes raw fields for another SRS."
            subject="CSV export"
          />
        </h2>
        <div className={styles.row}>
          <label>
            Source
            <select
              data-testid="export-csv-source"
              value={exportCsvSource}
              onChange={(event) =>
                setExportCsvSource(event.target.value as CsvSourceKind)
              }
            >
              <option value="collection">Whole collection</option>
              <option value="deck">Deck</option>
              <option value="deck_subtrees">Deck + subdecks</option>
              <option value="search">Search</option>
              <option value="browser_selection">Browser selection</option>
              <option value="saved_search">Saved search</option>
              <option value="notes">Note list</option>
            </select>
          </label>
          {exportCsvSource === "deck" ||
          exportCsvSource === "deck_subtrees" ? (
            <label>
              Deck
              <select
                data-testid="export-csv-deck"
                value={exportDeckId}
                onChange={(event) => setExportDeckId(event.target.value)}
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
          <label>
            Format
            <select
              data-testid="export-csv-format"
              value={exportCsvFormat}
              onChange={(event) =>
                setExportCsvFormat(event.target.value as CsvFormat)
              }
            >
              <option value="qa">
                Q&amp;A (fields + tags, priority, retention)
              </option>
              <option value="simple">Fields only (external SRS)</option>
            </select>
          </label>
          <label>
            Note type
            <select
              value={exportNoteType}
              data-testid="export-note-type"
              onChange={(event) => setExportNoteType(event.target.value)}
            >
              <option value="">
                {exportCsvFormat === "qa"
                  ? "Choose a note type"
                  : "All note types"}
              </option>
              {noteTypes.map((type) => (
                <option key={type.key} value={type.key}>
                  {type.name}
                </option>
              ))}
            </select>
          </label>
          {exportCsvFormat === "qa" ? (
            <label className={styles.checkboxLabel}>
              <input
                type="checkbox"
                data-testid="export-include-guid"
                checked={exportIncludeGuid}
                onChange={(event) =>
                  setExportIncludeGuid(event.target.checked)
                }
              />
              Include note GUID
            </label>
          ) : null}
          <label>
            Delimiter
            <select
              value={exportDelimiter}
              onChange={(event) => setExportDelimiter(event.target.value)}
            >
              <option value=",">Comma</option>
              <option value={"\t"}>Tab</option>
              <option value=";">Semicolon</option>
              <option value="|">Pipe</option>
            </select>
          </label>
        </div>
        {exportCsvSource === "search"
          ? searchControl("export-csv-search")
          : null}
        {exportCsvSource === "browser_selection" ? selectionHint() : null}
        {exportCsvSource === "saved_search"
          ? savedSearchControl("export-csv-saved-search")
          : null}
        {exportCsvSource === "notes"
          ? noteListControl("export-csv-note-list")
          : null}
        {exportCsvSource === "saved_search" &&
        exportableSavedSearches.length === 0 ? (
          <p className={styles.hint}>
            {savedSearches.length === 0
              ? "No saved searches yet. Save one from the Browser search bar."
              : "Saved searches with a semantic meaning are Browse-only and cannot be used as export scopes."}
          </p>
        ) : null}
        {exportCsvFormat === "qa" && !exportNoteType ? (
          <p className={styles.hint}>
            Choose a note type for Q&amp;A export.
          </p>
        ) : null}
        {exportCsvFormat === "qa" &&
        (exportCsvSource === "collection" ||
          exportCsvSource === "deck_subtrees") ? (
          <p className={styles.hint}>
            CSV does not carry per-note deck placement. Import puts these rows
            in the deck you choose; use the deck archive (.fszd) when the deck
            tree matters.
          </p>
        ) : null}
        <div className={styles.actions}>
          <button
            className={styles.primary}
            type="button"
            onClick={() => void exportCsv()}
            disabled={
              busy ||
              csvScope === null ||
              (exportCsvFormat === "qa" && !exportNoteType)
            }
          >
            Export CSV
          </button>
          <button
            className={styles.ghost}
            type="button"
            disabled={busy || !csvText}
            onClick={() => void saveCsvAs()}
          >
            Save as…
          </button>
        </div>
        {csvNotice ? (
          <p className={styles.message} data-testid="export-csv-notice">
            {csvNotice}
          </p>
        ) : null}
        {exportCsvRows !== null ? (
          <p className={styles.message}>
            Exported {exportCsvRows} row{exportCsvRows === 1 ? "" : "s"}.
          </p>
        ) : null}
        <p className={styles.hint}>
          {exportCsvFormat === "simple"
            ? "Fields only writes the selected note type’s raw field columns, with no GUID, deck, tags, priority, or retention. It is for another SRS and is not a round-trip format."
            : "Q&A writes one row per note: fields, note GUID, tags, priority, and retention, with a # header block. Choose one note type and a destination deck. It carries no scheduling or media bytes; use the deck archive (.fszd) or collection archive (.fsz) for those."}
        </p>
        <textarea
          aria-label="CSV payload"
          rows={12}
          value={csvText}
          placeholder="CSV/TSV text appears here."
          onChange={(event) => setCsvText(event.target.value)}
        />
      </section>
      <FullCollectionExport />
      <DeckArchiveExport decks={decks} defaultDeckId={exportDeckId} />
    </div>
  );
}
