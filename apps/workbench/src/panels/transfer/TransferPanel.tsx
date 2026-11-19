import type {
  CsvExportScope,
  CsvImport,
  CsvInspectOut,
  DeckOut,
  ExportScope,
  ImportInspectOut,
  ImportReport,
  LibraryJsonImport,
  LibraryJsonInspectOut,
  NoteTypeOut,
} from "@fsrs-cards/api-client";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";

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
import type { PanelProps } from "../../shell/types";
import { deckPathLabel } from "../../shell/deckPath";
import { MappingPreview } from "./MappingPreview";
import { PreviewTable } from "./PreviewTable";
import { DeckArchiveExport } from "./DeckArchiveExport";
import { DeckArchiveImport } from "./DeckArchiveImport";
import { FullCollectionExport } from "./FullCollectionExport";
import { FullCollectionImport } from "./FullCollectionImport";
import { SpecializedImport } from "./SpecializedImport";
import {
  countCsvRows,
  noteGuidsFromList,
  safeFileBase,
} from "./exportScopes";
import {
  mappingIsReady,
  normalizeLabel,
  parseRetention,
  splitTags,
  suggestedMapping,
  type ColumnMapping,
} from "./importMapping";
import SAMPLE_CSV from "./sample-cards.csv?raw";
import {
  readTransferExportDelimiter,
  readTransferImportDelimiter,
  subscribeTransferDelimiters,
} from "../../transfer/transferPreferences";
import styles from "./TransferPanel.module.css";

type ExistingNotes = "update" | "ignore" | "duplicate";
type MatchScope = "notetype" | "notetype_and_deck";
type Tab = "import" | "export";
type TransferMode = "standard" | "specialized";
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

const EMPTY_MAPPING: ColumnMapping = {
  fieldColumns: [],
  guidColumn: null,
  tagsColumn: null,
  priorityColumn: null,
  retentionColumn: null,
};

function isCsv(
  inspection: ImportInspectOut | null,
): inspection is CsvInspectOut {
  return inspection?.format === "csv";
}

function isLibraryJson(
  inspection: ImportInspectOut | null,
): inspection is LibraryJsonInspectOut {
  return inspection?.format === "library-json";
}

export function TransferPanel({ instance }: PanelProps) {
  const { client, events } = useServices();
  const platform = usePlatform();
  const initialDeckId =
    instance.type === "transfer" ? instance.config.deckId ?? "" : "";
  const [tab, setTab] = useState<Tab>("import");
  const [mode, setMode] = useState<TransferMode>("standard");
  const [decks, setDecks] = useState<DeckOut[]>([]);
  const [noteTypes, setNoteTypes] = useState<NoteTypeOut[]>([]);
  const [deckId, setDeckId] = useState(initialDeckId);
  const [deckTouched, setDeckTouched] = useState(false);
  const [noteTypeKey, setNoteTypeKey] = useState("basic");
  const [filename, setFilename] = useState("");
  const [content, setContent] = useState("");
  const [inspection, setInspection] = useState<ImportInspectOut | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [delimiterChoice, setDelimiterChoice] = useState<string>(
    () => readTransferImportDelimiter() || "auto",
  );
  const [customDelimiter, setCustomDelimiter] = useState("");
  const [hasHeader, setHasHeader] = useState(true);
  const [headerTouched, setHeaderTouched] = useState(false);
  const [mapping, setMapping] = useState<ColumnMapping>(EMPTY_MAPPING);
  const [mappingTouched, setMappingTouched] = useState(false);
  const [existingNotes, setExistingNotes] = useState<ExistingNotes>("update");
  const [matchScope, setMatchScope] = useState<MatchScope>("notetype");
  const [tagAll, setTagAll] = useState("");
  const [tagUpdated, setTagUpdated] = useState("");
  const [defaultPriority, setDefaultPriority] = useState(3);
  const [defaultRetention, setDefaultRetention] = useState("");
  const [libraryMode, setLibraryMode] = useState<"auto" | "restore" | "merge">(
    "auto",
  );
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastImported, setLastImported] = useState(0);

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
  const inspectSequence = useRef(0);
  const headerApplied = useRef(false);

  useEffect(() => {
    let mounted = true;
    Promise.all([client.listDecks(), client.listNoteTypes()])
      .then(([deckList, typeList]) => {
        if (!mounted) {
          return;
        }
        setDecks(deckList);
        setNoteTypes(typeList);
        const firstDeck = deckList[0]?.deck_id ?? "";
        setDeckId((current) =>
          deckList.some((deck) => deck.deck_id === current) ? current : firstDeck,
        );
        setExportDeckId((current) =>
          deckList.some((deck) => deck.deck_id === current) ? current : firstDeck,
        );
        setNoteTypeKey((current) =>
          typeList.some((type) => type.key === current)
            ? current
            : (typeList[0]?.key ?? "basic"),
        );
      })
      .catch((caught: unknown) => {
        if (mounted) {
          setError(
            caught instanceof Error ? caught.message : "Could not load the library.",
          );
        }
      });
    return () => {
      mounted = false;
    };
  }, [client]);

  useEffect(() => {
    return events.on("transfer.deckRequested", ({ deckId: requested }) => {
      setMode("standard");
      setDeckId(requested);
      setExportDeckId(requested);
      setTab("import");
    });
  }, [events]);

  useEffect(
    () =>
      subscribeTransferDelimiters(() => {
        setDelimiterChoice(readTransferImportDelimiter() || "auto");
        setExportDelimiter(readTransferExportDelimiter() || ",");
      }),
    [],
  );

  useEffect(() => {
    if (tab !== "export") {
      return;
    }
    setSavedSearches(loadSavedSearches());
  }, [tab]);

  useEffect(() => {
    setBrowseNoteIds(getBrowseSelection());
    return events.on("browse.selectionChanged", ({ noteIds }) => {
      setBrowseNoteIds(noteIds);
    });
  }, [events]);

  useEffect(() => {
    const apply = (intent: TransferExportIntent) => {
      setMode("standard");
      setTab("export");
      if (intent.format === "json") {
        setExportJsonScope(intent.scopeKind);
        if (intent.deckId) {
          setExportDeckId(intent.deckId);
        }
      } else {
        setExportCsvSource(intent.sourceKind);
      }
    };
    const pending = takePendingExportIntent();
    if (pending) {
      apply(pending);
    }
    return events.on("transfer.exportIntent", apply);
  }, [events]);

  const selectedType = useMemo(
    () => noteTypes.find((type) => type.key === noteTypeKey),
    [noteTypeKey, noteTypes],
  );
  const deckById = useMemo(
    () => new Map(decks.map((deck) => [deck.deck_id, deck])),
    [decks],
  );
  const headerDeckPath = isCsv(inspection)
    ? inspection.header?.deck ?? null
    : null;
  const headerDeckExists =
    headerDeckPath === null ||
    decks.some(
      (deck) => deckPathLabel(deck, deckById) === headerDeckPath,
    );

  const effectiveDelimiter =
    delimiterChoice === "auto"
      ? null
      : delimiterChoice === "custom"
        ? customDelimiter || null
        : delimiterChoice;

  useEffect(() => {
    if (!content.trim()) {
      setInspection(null);
      setInspectError(null);
      setInspecting(false);
      return;
    }
    const timer = window.setTimeout(() => {
      const sequence = inspectSequence.current + 1;
      inspectSequence.current = sequence;
      setInspecting(true);
      client
        .inspectImport({
          content,
          note_type: noteTypeKey,
          delimiter: effectiveDelimiter,
          has_header: headerTouched ? hasHeader : null,
        })
        .then((result) => {
          if (inspectSequence.current !== sequence) {
            return;
          }
          setInspection(result);
          setInspectError(null);
          if (result.format === "csv") {
            if (!headerTouched) {
              setHasHeader(result.has_header);
            }
            if (!headerApplied.current) {
              const header = result.header;
              if (header?.note_type) {
                const hinted = noteTypes.find(
                  (type) =>
                    type.key === header.note_type ||
                    normalizeLabel(type.name) ===
                      normalizeLabel(header.note_type ?? ""),
                );
                if (hinted && hinted.key !== noteTypeKey) {
                  headerApplied.current = true;
                  setNoteTypeKey(hinted.key);
                  setMappingTouched(false);
                  return;
                }
              }
              if (header?.deck) {
                const match = decks.find(
                  (deck) => deckPathLabel(deck, deckById) === header.deck,
                );
                if (match) {
                  setDeckId(match.deck_id);
                  setDeckTouched(false);
                }
              }
              const headerTags = header?.tags ?? [];
              if (headerTags.length) {
                setTagAll((current) =>
                  current.trim() ? current : headerTags.join("; "),
                );
              }
              headerApplied.current = true;
            }
            if (!mappingTouched) {
              const next = suggestedMapping(
                result.columns,
                selectedType?.fields ?? [],
                result.header,
              );
              setMapping(next);
            }
          }
        })
        .catch((caught: unknown) => {
          if (inspectSequence.current !== sequence) {
            return;
          }
          setInspection(null);
          setInspectError(
            caught instanceof Error ? caught.message : "Could not read the file.",
          );
        })
        .finally(() => {
          if (inspectSequence.current === sequence) {
            setInspecting(false);
          }
        });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [
    client,
    content,
    deckById,
    decks,
    effectiveDelimiter,
    hasHeader,
    headerTouched,
    mappingTouched,
    noteTypeKey,
    noteTypes,
    selectedType,
  ]);

  function announceImported(count: number) {
    setLastImported(count);
    if (count > 0) {
      events.emit("library.changed", { imported: count });
    }
  }

  async function loadFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    try {
      const text = await file.text();
      setFilename(file.name);
      setContent(text);
      setReport(null);
      setError(null);
      setMappingTouched(false);
      setHeaderTouched(false);
      setHasHeader(true);
      setDeckTouched(false);
      headerApplied.current = false;
      setDelimiterChoice(readTransferImportDelimiter() || "auto");
      setCustomDelimiter("");
      setTab("import");
    } catch {
      setError("Could not read the file.");
    }
  }

  function loadSampleCsv() {
    setFilename("sample-cards.csv");
    setContent(SAMPLE_CSV);
    setReport(null);
    setError(null);
    setMappingTouched(false);
    setHeaderTouched(false);
    setHasHeader(true);
    setDeckTouched(false);
    headerApplied.current = false;
    setDelimiterChoice(readTransferImportDelimiter() || "auto");
    setNoteTypeKey("basic");
    setTab("import");
  }

  function changeNoteType(key: string) {
    setNoteTypeKey(key);
    setMappingTouched(false);
    setInspection(null);
    setReport(null);
  }

  function changeMapping(update: Partial<ColumnMapping>) {
    setMappingTouched(true);
    setMapping((current) => ({ ...current, ...update }));
  }

  function importBlockedReason(): string | null {
    if (!inspection) {
      return "Choose a file first.";
    }
    if (inspection.format === "csv") {
      if (!deckId) {
        return "Choose a deck for imported notes.";
      }
      if (!selectedType) {
        return "Choose a note type.";
      }
      if (!mappingIsReady(mapping, inspection.column_count)) {
        return "Map the first note-type field to a column.";
      }
    }
    return null;
  }

  async function importFile() {
    const blocked = importBlockedReason();
    if (blocked || busy || !inspection) {
      if (blocked) {
        setError(blocked);
      }
      return;
    }
    setBusy(true);
    setError(null);
    setReport(null);
    setLastImported(0);
    try {
      let result: ImportReport;
      const tagsAll = splitTags(tagAll);
      const tagsUpdated = splitTags(tagUpdated);
      if (inspection.format === "csv") {
        const headerDeckPath = inspection.header?.deck ?? null;
        const body: CsvImport = {
          content,
          note_type: noteTypeKey,
          deck_id: deckId,
          deck_path:
            !deckTouched && headerDeckPath ? headerDeckPath : undefined,
          create_missing_decks: true,
          field_columns: mapping.fieldColumns,
          delimiter: effectiveDelimiter,
          has_header: hasHeader,
          guid_column: mapping.guidColumn,
          tags_column: mapping.tagsColumn,
          priority_column: mapping.priorityColumn,
          retention_column: mapping.retentionColumn,
          existing_notes: existingNotes,
          match_scope: matchScope,
          tag_all: tagsAll,
          tag_updated: tagsUpdated,
          default_priority: defaultPriority,
          default_retention: parseRetention(defaultRetention),
          single_transaction: true,
          tag_separator: "semicolon",
        };
        result = await client.importCsv(body);
      } else {
        const body: LibraryJsonImport = {
          content,
          mode: libraryMode,
          existing_notes: existingNotes,
          match_scope: matchScope,
          tag_all: tagsAll,
          tag_updated: tagsUpdated,
        };
        result = await client.importLibraryJson(body);
      }
      setReport(result);
      announceImported(result.added + result.updated);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  /** Semantic saved searches are Browse-only; exports have no semantic scope. */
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

  const blocked = importBlockedReason();
  const reportErrors = report?.errors ?? [];
  const reportWarnings = report?.warnings ?? [];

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
        {count === 0
          ? " Select cards there to enable this scope."
          : ""}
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
    <section
      className={styles.panel}
      data-testid="transfer-panel"
      aria-label={instance.title}
    >
      <header className={styles.header}>
        <h1>Import / export</h1>
        <p>
          Standard transfers use Q&amp;A CSV/TSV for text notes and Library JSON
          for a structured document; the default field separator is in Settings.
          Specialized imports read .fszc UWorld containers, including split
          fs01.fszc… sets, with their media. Full content and media travel in the
          archives below.
        </p>
      </header>

      <div className={styles.tabs} role="tablist" aria-label="Transfer type">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "standard"}
          data-testid="transfer-mode-standard"
          className={mode === "standard" ? styles.tabActive : styles.tab}
          onClick={() => setMode("standard")}
        >
          Standard
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "specialized"}
          data-testid="transfer-mode-specialized"
          className={mode === "specialized" ? styles.tabActive : styles.tab}
          onClick={() => setMode("specialized")}
        >
          Specialized
        </button>
      </div>

      {mode === "specialized" ? (
        <SpecializedImport
          decks={decks}
          noteTypes={noteTypes}
          defaultDeckId={deckId}
          onImported={announceImported}
        />
      ) : null}

      <div hidden={mode !== "standard"}>
        <div className={styles.tabs} role="tablist" aria-label="Transfer mode">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "import"}
          data-testid="import-tab"
          className={tab === "import" ? styles.tabActive : styles.tab}
          onClick={() => setTab("import")}
        >
          Import
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "export"}
          data-testid="export-tab"
          className={tab === "export" ? styles.tabActive : styles.tab}
          onClick={() => setTab("export")}
        >
          Export
        </button>
      </div>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      {tab === "import" ? (
        <>
          <section className={styles.block}>
            <h2>
              File{" "}
              <HelpButton
                topic="transfer"
                hint="Choose a CSV/TSV or Library JSON file. The separator is guessed; check the preview."
                subject="Import file"
              />
            </h2>
            <div className={styles.actions}>
              <label className={styles.fileLabel}>
                Choose file
                <input
                  accept=".csv,.tsv,.txt,.json,text/csv,text/tab-separated-values,application/json"
                  data-testid="csv-file-input"
                  onChange={(event) => void loadFile(event)}
                  type="file"
                />
              </label>
              <button
                className={styles.ghost}
                type="button"
                onClick={loadSampleCsv}
                disabled={busy}
              >
                Load sample CSV
              </button>
              {filename ? (
                <span className={styles.hint} data-testid="import-filename">
                  {filename}
                </span>
              ) : null}
            </div>

            {inspecting ? <p className={styles.hint}>Reading the file…</p> : null}
            {inspectError ? (
              <p className={styles.error} role="alert">
                {inspectError}
              </p>
            ) : null}

            {isCsv(inspection) ? (
              <>
                <div className={styles.row}>
                  <label>
                    Field separator{" "}
                    {inspection.delimiter_guessed &&
                    delimiterChoice === "auto"
                      ? "(guessed)"
                      : ""}
                    <select
                      value={delimiterChoice}
                      data-testid="separator-select"
                      onChange={(event) => setDelimiterChoice(event.target.value)}
                    >
                      <option value="auto">Auto (guessed)</option>
                      <option value=",">Comma</option>
                      <option value={"\t"}>Tab</option>
                      <option value=";">Semicolon</option>
                      <option value="|">Pipe</option>
                      <option value=":">Colon</option>
                      <option value=" ">Space</option>
                      <option value="custom">Custom…</option>
                    </select>
                  </label>
                  {delimiterChoice === "custom" ? (
                    <label>
                      Custom separator
                      <input
                        maxLength={1}
                        value={customDelimiter}
                        onChange={(event) =>
                          setCustomDelimiter(event.target.value)
                        }
                      />
                    </label>
                  ) : null}
                  <label className={styles.checkboxLabel}>
                    <input
                      type="checkbox"
                      checked={hasHeader}
                      data-testid="header-toggle"
                      onChange={(event) => {
                        setHeaderTouched(true);
                        setHasHeader(event.target.checked);
                        setMappingTouched(false);
                      }}
                    />
                    First row contains column names
                  </label>
                </div>
                <PreviewTable inspection={inspection} />
                <p className={styles.hint}>
                  {inspection.column_count} column
                  {inspection.column_count === 1 ? "" : "s"} ·{" "}
                  {inspection.data_row_count} row
                  {inspection.data_row_count === 1 ? "" : "s"}
                  {inspection.blank_row_count
                    ? ` · ${inspection.blank_row_count} blank`
                    : ""}
                </p>
                {inspection.header ? (
                  <div
                    className={styles.summary}
                    data-testid="csv-header-hints"
                  >
                    <p>File header hints</p>
                    <ul className={styles.previewList}>
                      {inspection.header.note_type ? (
                        <li>Note type: {inspection.header.note_type}</li>
                      ) : null}
                      {inspection.header.deck ? (
                        <li>Deck: {inspection.header.deck}</li>
                      ) : null}
                      {(inspection.header.tags ?? []).length ? (
                        <li>
                          Fixed tags:{" "}
                          {(inspection.header.tags ?? []).join("; ")}
                        </li>
                      ) : null}
                      {inspection.header.separator_label ? (
                        <li>
                          Separator: {inspection.header.separator_label}
                        </li>
                      ) : null}
                    </ul>
                  </div>
                ) : null}
                {!headerDeckExists && headerDeckPath ? (
                  <p className={styles.hint}>
                    The file names deck “{headerDeckPath}”. Import will create
                    it unless you choose a different deck.
                  </p>
                ) : null}
                {inspection.warnings.length ? (
                  <ul
                    className={styles.issues}
                    data-testid="csv-warnings"
                  >
                    {inspection.warnings.map((warning, index) => (
                      <li key={index}>{warning}</li>
                    ))}
                  </ul>
                ) : null}
              </>
            ) : null}

            {isLibraryJson(inspection) ? (
              <div className={styles.summary} data-testid="library-json-summary">
                <p>
                  Library JSON · format {inspection.format_version} · schema{" "}
                  {inspection.schema_version} · {inspection.note_count} notes ·{" "}
                  {inspection.card_count} cards
                </p>
                <p className={styles.hint}>
                  {inspection.note_type_count} note types · {inspection.deck_count}{" "}
                  decks · {inspection.review_log_count} review logs
                  {inspection.exported_at ? ` · exported ${inspection.exported_at}` : ""}
                </p>
                <ul className={styles.previewList}>
                  {inspection.notes_preview.map((note, index) => (
                    <li key={index}>
                      <strong>{note.first_field || "(empty first field)"}</strong>
                      {note.deck ? ` · ${note.deck}` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          <section className={styles.block}>
              <h2>
                Import options{" "}
                <HelpButton
                  topic="transfer"
                  hint="Update refreshes matching notes and keeps their scheduling; Ignore skips them; Duplicate always creates new notes."
                  subject="Import options"
                />
              </h2>
              <div className={styles.row}>
                {!isLibraryJson(inspection) ? (
                  <label>
                    Note type
                    <select
                      value={noteTypeKey}
                      data-testid="note-type-select"
                      onChange={(event) => changeNoteType(event.target.value)}
                    >
                      {noteTypes.map((type) => (
                        <option key={type.key} value={type.key}>
                          {type.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {!isLibraryJson(inspection) ? (
                  <label>
                    Deck
                    <select
                      value={deckId}
                      data-testid="deck-select"
                      onChange={(event) => {
                        setDeckTouched(true);
                        setDeckId(event.target.value);
                      }}
                    >
                      {decks.map((deck) => (
                        <option key={deck.deck_id} value={deck.deck_id}>
                          {deckPathLabel(deck, deckById)}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label>
                    Import mode
                    <select
                      value={libraryMode}
                      data-testid="library-mode"
                      onChange={(event) =>
                        setLibraryMode(
                          event.target.value as "auto" | "restore" | "merge",
                        )
                      }
                    >
                      <option value="auto">Auto (restore when empty)</option>
                      <option value="restore" disabled={!inspection.can_restore}>
                        Restore library (empty library only)
                      </option>
                      <option value="merge">Add notes to this library</option>
                    </select>
                  </label>
                )}
                <label>
                  Existing notes
                  <select
                    value={existingNotes}
                    data-testid="existing-notes"
                    onChange={(event) =>
                      setExistingNotes(event.target.value as ExistingNotes)
                    }
                  >
                    <option value="update">Update</option>
                    <option value="ignore">Ignore</option>
                    <option value="duplicate">Duplicate</option>
                  </select>
                </label>
                <label>
                  Match scope
                  <select
                    value={matchScope}
                    data-testid="match-scope"
                    disabled={existingNotes === "duplicate"}
                    onChange={(event) =>
                      setMatchScope(event.target.value as MatchScope)
                    }
                  >
                    <option value="notetype">Note Type</option>
                    <option value="notetype_and_deck">Note Type and Deck</option>
                  </select>
                </label>
              </div>
              <div className={styles.row}>
                <label>
                  Tag all notes
                  <input
                    value={tagAll}
                    data-testid="tag-all"
                    placeholder="tag; another"
                    onChange={(event) => setTagAll(event.target.value)}
                  />
                </label>
                <label>
                  Tag updated notes
                  <input
                    value={tagUpdated}
                    data-testid="tag-updated"
                    placeholder="tag; another"
                    onChange={(event) => setTagUpdated(event.target.value)}
                  />
                </label>
                {!isLibraryJson(inspection) ? (
                  <>
                    <label>
                      Default priority
                      <select
                        value={defaultPriority}
                        data-testid="default-priority"
                        onChange={(event) =>
                          setDefaultPriority(Number(event.target.value))
                        }
                      >
                        {[1, 2, 3, 4, 5].map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Default retention
                      <select
                        value={defaultRetention}
                        data-testid="default-retention"
                        onChange={(event) =>
                          setDefaultRetention(event.target.value)
                        }
                      >
                        <option value="">Inherit</option>
                        {[80, 85, 90, 95, 97].map((value) => (
                          <option key={value} value={`${value}`}>
                            {value}%
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                ) : null}
              </div>
              <p className={styles.hint}>
                An empty first field is an error. A CSV without a GUID matches by
                the first field; a changed first field therefore becomes a new note.
              </p>
          </section>

          {isCsv(inspection) ? (
            <section className={styles.block}>
              <h2>
                Field mapping{" "}
                <HelpButton
                  topic="transfer"
                  hint="Drag file columns onto the note-type fields and the GUID, tags, priority, and retention targets. Header names only suggest the mapping."
                  subject="Field mapping"
                />
              </h2>
              <MappingPreview
                inspection={inspection}
                fields={selectedType?.fields ?? []}
                mapping={mapping}
                onChange={changeMapping}
              />
              {mapping.fieldColumns[0] === null ||
              mapping.fieldColumns[0] === undefined ? (
                <p className={styles.warning}>
                  The first note-type field must be mapped before importing.
                </p>
              ) : null}
            </section>
          ) : null}

          <div className={styles.actions}>
            <button
              className={styles.primary}
              type="button"
              data-testid="import-button"
              onClick={() => void importFile()}
              disabled={busy || blocked !== null}
            >
              {busy ? "Importing…" : "Import"}
            </button>
            {blocked ? <span className={styles.hint}>{blocked}</span> : null}
          </div>

          {report ? (
            <section className={styles.block} data-testid="import-report">
              <h2>Import result</h2>
              <p className={styles.message}>
                {report.added} added · {report.updated} updated ·{" "}
                {report.unchanged} unchanged · {report.ignored} ignored
                {report.skipped ? ` · ${report.skipped} blank rows` : ""}.
              </p>
              {reportErrors.length ? (
                <details>
                  <summary>
                    {report.errors_total ?? reportErrors.length} row error
                    {(report.errors_total ?? reportErrors.length) === 1
                      ? ""
                      : "s"}
                  </summary>
                  <ul className={styles.issues}>
                    {reportErrors.map((issue, index) => (
                      <li key={index}>
                        {issue.row ? `row ${issue.row}: ` : ""}
                        {issue.message}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
              {reportWarnings.length ? (
                <details>
                  <summary>
                    {reportWarnings.length} warning
                    {reportWarnings.length === 1 ? "" : "s"}
                  </summary>
                  <ul className={styles.issues}>
                    {reportWarnings.map((issue, index) => (
                      <li key={index}>
                        {issue.row ? `row ${issue.row}: ` : ""}
                        {issue.message}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
              {lastImported > 0 ? (
                <div className={styles.actions}>
                  <button
                    className={styles.primary}
                    data-testid="review-imported"
                    type="button"
                    onClick={() => events.emit("review.requested", {})}
                  >
                    Review these cards
                  </button>
                </div>
              ) : null}
            </section>
          ) : null}
          <FullCollectionImport />
          <DeckArchiveImport onImported={announceImported} />
        </>
      ) : (
        <>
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
              A scoped Library JSON still restores into an empty library or
              merges content into an existing one. Deck scopes are exact
              unless “Deck + subdecks” is selected.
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
                CSV does not carry per-note deck placement. Import puts these
                rows in the deck you choose; use the deck archive (.fszd) when
                the deck tree matters.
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
          <DeckArchiveExport decks={decks} defaultDeckId={deckId} />
        </>
      )}
      </div>
    </section>
  );
}
