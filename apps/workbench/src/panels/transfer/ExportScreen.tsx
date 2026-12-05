import type {
  DeckOut,
  FszcExportSummary,
  FszSummary,
  NoteTypeOut,
  TableSummary,
} from "@fsrs-cards/api-client";
import { useEffect, useMemo, useRef, useState } from "react";

import { exportedFileNotice } from "../../platform/saveLocation";
import type { SaveBinaryOptions } from "../../platform/types";
import { getBrowseSelection } from "../../shell/browseSelection";
import { deckPathLabel } from "../../shell/deckPath";
import { usePlatform, useServices } from "../../shell/PanelServicesContext";
import { describeRsd, rsdToScope } from "../../shell/rsd";
import {
  grammarSavedSearches,
  loadSavedSearches,
  type SavedSearch,
} from "../../shell/savedSearches";
import type { TransferExportIntent } from "../../shell/transferExport";
import {
  readTransferExportDelimiter,
  writeTransferExportDelimiter,
} from "../../transfer/transferPreferences";
import { ArchiveProgressBar } from "./ArchiveProgressBar";
import { ExportOptionsSection } from "./export/ExportOptionsSection";
import { ExportResult, type ExportResultState } from "./export/ExportResult";
import { ExportSummary } from "./export/ExportSummary";
import {
  buildCardsTableRequest,
  buildNotesTableRequest,
  countNotesRequest,
  defaultExportOptions,
  exportBlockingReason,
  exportFileName,
  exportScopeLabel,
  exportStateFromIntent,
  fszcAvailability,
  filenameFromDisposition,
  formatOption,
  normalizeScopeKind,
  outcomeDetail,
  resolveExportScope,
  type ExportFormatId,
  type ExportOptionsState,
  type ExportScopeKind,
  type ExportSummaryData,
  type ResolvedExportScope,
} from "./export/exportModel";
import { FormatSelector } from "./export/FormatSelector";
import { ScopeSection } from "./export/ScopeSection";
import {
  importProgressId,
  startProgressPolling,
  type FszcProgressState,
} from "./fszcProgress";
import { applyProgressSnapshot, withLocalStage } from "./transferProgress";
import styles from "./TransferPanel.module.css";

interface ExportScreenProps {
  decks: DeckOut[];
  noteTypes: NoteTypeOut[];
  initialDeckId: string;
  intent?: TransferExportIntent | null;
  intentNonce?: number;
  hidden?: boolean;
}

const BINARY_SAVE_OPTIONS: Record<
  "fsz" | "fszd" | "fszc",
  SaveBinaryOptions
> = {
  fsz: {
    mime: "application/zip",
    description: "FSRS Cards collection archive",
    extension: "fsz",
  },
  fszd: {
    mime: "application/zip",
    description: "FSRS Cards deck archive",
    extension: "fszd",
  },
  fszc: {
    mime: "application/zip",
    description: "FSRS Cards UWorld container",
    extension: "fszc",
  },
};

function messageOf(caught: unknown, fallback: string): string {
  return caught instanceof Error && caught.message ? caught.message : fallback;
}

function quotedLabel(format: ExportFormatId): string {
  return `“${formatOption(format).label.toLowerCase()}”`;
}

function initialProgress(recordTotal: number | null): FszcProgressState {
  const now = Date.now();
  return {
    partIndex: 0,
    partCount: 1,
    baseProcessed: 0,
    overallTotal: recordTotal ?? 0,
    snapshot: null,
    cancelling: false,
    failure: null,
    startedAt: now,
    endedAt: null,
    samples: [],
    lastActivityAt: now,
    lastKey: null,
    summary: null,
    localStage: null,
  };
}

/**
 * The unified Export surface: five formats over one shared scope control, a
 * live summary, a single save path, and one result banner.
 */
export function ExportScreen({
  decks,
  noteTypes,
  initialDeckId,
  intent,
  intentNonce,
  hidden = false,
}: ExportScreenProps) {
  const { client, events } = useServices();
  const platform = usePlatform();

  const [format, setFormat] = useState<ExportFormatId>("fszd");
  const [scopeKind, setScopeKind] = useState<ExportScopeKind>("deck");
  const [deckId, setDeckId] = useState(initialDeckId || decks[0]?.deck_id || "");
  const [search, setSearch] = useState("");
  const [savedSearchName, setSavedSearchName] = useState("");
  const [noteList, setNoteList] = useState("");
  const [browseNoteIds, setBrowseNoteIds] = useState<string[]>(() =>
    getBrowseSelection(),
  );
  const [savedSearches] = useState<SavedSearch[]>(() => loadSavedSearches());
  const [options, setOptions] = useState<ExportOptionsState>(() =>
    defaultExportOptions(readTransferExportDelimiter()),
  );

  const [fsz, setFsz] = useState<FszSummary | null>(null);
  const [deckNotes, setDeckNotes] = useState<number | null>(null);
  const [notes, setNotes] = useState<TableSummary | null>(null);
  const [cards, setCards] = useState<TableSummary | null>(null);
  const [fszc, setFszc] = useState<FszcExportSummary | null>(null);

  const [fszLoading, setFszLoading] = useState(false);
  const [deckNotesLoading, setDeckNotesLoading] = useState(false);
  const [notesLoading, setNotesLoading] = useState(false);
  const [cardsLoading, setCardsLoading] = useState(false);
  const [fszcLoading, setFszcLoading] = useState(false);

  const [fszError, setFszError] = useState<string | null>(null);
  const [deckNotesError, setDeckNotesError] = useState<string | null>(null);
  const [notesError, setNotesError] = useState<string | null>(null);
  const [cardsError, setCardsError] = useState<string | null>(null);
  const [fszcError, setFszcError] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<FszcProgressState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ExportResultState | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const progressIdRef = useRef<string | null>(null);
  const stopPollingRef = useRef<(() => void) | null>(null);

  const deckById = useMemo(
    () => new Map(decks.map((deck) => [deck.deck_id, deck])),
    [decks],
  );
  const exportableSavedSearches = useMemo(
    () => grammarSavedSearches(savedSearches),
    [savedSearches],
  );
  const selectedSavedSearch = useMemo(
    () =>
      exportableSavedSearches.find(
        (saved) => saved.name === savedSearchName,
      ) ?? null,
    [exportableSavedSearches, savedSearchName],
  );

  const scope = useMemo<ResolvedExportScope | null>(
    () =>
      resolveExportScope({
        kind: scopeKind,
        deckId,
        search,
        savedSearchQuery: selectedSavedSearch?.query ?? null,
        savedSearchRsd: selectedSavedSearch?.rsd
          ? rsdToScope(selectedSavedSearch.rsd)
          : null,
        browseNoteIds,
        noteList,
      }),
    [
      browseNoteIds,
      deckId,
      noteList,
      scopeKind,
      search,
      selectedSavedSearch,
    ],
  );

  const selectedDeck = deckId ? deckById.get(deckId) : undefined;
  const scopeLabel = exportScopeLabel({
    kind: scopeKind,
    deckLabel: selectedDeck
      ? deckPathLabel(selectedDeck, deckById)
      : null,
    savedSearchName: selectedSavedSearch?.name ?? null,
  });

  const availability = useMemo(
    () => fszcAvailability(fszc, noteTypes),
    [fszc, noteTypes],
  );

  const blocked = exportBlockingReason({
    format,
    scope,
    scopeKind,
    options,
    fszc,
    noteTypes,
  });

  const summaryData: ExportSummaryData = {
    fsz,
    deckNotes,
    notes,
    cards,
    fszc,
    mode: options.mode,
    rsd: selectedSavedSearch?.rsd
      ? describeRsd(selectedSavedSearch.rsd)
      : null,
  };

  const summaryLoading =
    format === "fsz"
      ? fszLoading
      : format === "fszd"
        ? deckNotesLoading
        : format === "notes"
          ? notesLoading
          : format === "cards"
            ? cardsLoading
            : fszcLoading;
  const summaryError =
    format === "fsz"
      ? fszError
      : format === "fszd"
        ? deckNotesError
        : format === "notes"
          ? notesError
          : format === "cards"
            ? cardsError
            : fszcError;

  useEffect(() => {
    if (initialDeckId) {
      setDeckId(initialDeckId);
    }
  }, [initialDeckId]);

  useEffect(() => {
    if (decks.length === 0) {
      return;
    }
    if (!deckId || !decks.some((deck) => deck.deck_id === deckId)) {
      setDeckId(decks[0]!.deck_id);
    }
  }, [deckId, decks]);

  useEffect(() => {
    return events.on("browse.selectionChanged", ({ noteIds }) => {
      setBrowseNoteIds(noteIds);
    });
  }, [events]);

  function applyIntent(next: TransferExportIntent) {
    const state = exportStateFromIntent(next);
    setFormat(state.format);
    setScopeKind(state.scopeKind);
    if (state.deckId !== undefined) {
      setDeckId(state.deckId);
    }
    if (state.search !== undefined) {
      setSearch(state.search);
    }
    if (state.noteIds !== undefined) {
      setBrowseNoteIds(state.noteIds);
    }
    if (state.noteGuids !== undefined) {
      setNoteList(state.noteGuids.join("\n"));
    }
    if (state.mode !== undefined) {
      const mode = state.mode;
      setOptions((current) => ({ ...current, mode }));
    }
  }

  useEffect(() => {
    if (intent) {
      applyIntent(intent);
    }
    // A nonce applies the same intent again on a repeated request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intentNonce]);

  useEffect(() => {
    if (hidden || format !== "fsz") {
      return;
    }
    let active = true;
    setFszLoading(true);
    setFszError(null);
    const timer = setTimeout(() => {
      client
        .fszSummary(options.mode)
        .then((value) => {
          if (active) {
            setFsz(value);
          }
        })
        .catch((caught: unknown) => {
          if (active) {
            setFsz(null);
            setFszError(messageOf(caught, "Could not summarize the collection."));
          }
        })
        .finally(() => {
          if (active) {
            setFszLoading(false);
          }
        });
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [client, format, hidden, options.mode]);

  useEffect(() => {
    if (hidden || format !== "fszd" || !scope) {
      return;
    }
    let active = true;
    setDeckNotesLoading(true);
    setDeckNotesError(null);
    const timer = setTimeout(() => {
      client
        .notesTableSummary(countNotesRequest(scope))
        .then((value) => {
          if (active) {
            setDeckNotes(value.rows);
          }
        })
        .catch((caught: unknown) => {
          if (active) {
            setDeckNotes(null);
            setDeckNotesError(messageOf(caught, "Could not summarize the deck."));
          }
        })
        .finally(() => {
          if (active) {
            setDeckNotesLoading(false);
          }
        });
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [client, format, hidden, scope]);

  useEffect(() => {
    if (hidden || format !== "notes" || !scope) {
      return;
    }
    let active = true;
    setNotesLoading(true);
    setNotesError(null);
    const timer = setTimeout(() => {
      client
        .notesTableSummary(buildNotesTableRequest(options, scope))
        .then((value) => {
          if (active) {
            setNotes(value);
          }
        })
        .catch((caught: unknown) => {
          if (active) {
            setNotes(null);
            setNotesError(messageOf(caught, "Could not summarize the notes table."));
          }
        })
        .finally(() => {
          if (active) {
            setNotesLoading(false);
          }
        });
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [client, format, hidden, options, scope]);

  useEffect(() => {
    if (hidden || format !== "cards" || !scope) {
      return;
    }
    let active = true;
    setCardsLoading(true);
    setCardsError(null);
    const timer = setTimeout(() => {
      client
        .cardsTableSummary(buildCardsTableRequest(options, scope))
        .then((value) => {
          if (active) {
            setCards(value);
          }
        })
        .catch((caught: unknown) => {
          if (active) {
            setCards(null);
            setCardsError(messageOf(caught, "Could not summarize the cards table."));
          }
        })
        .finally(() => {
          if (active) {
            setCardsLoading(false);
          }
        });
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [client, format, hidden, options, scope]);

  // UWorld availability is checked for the shared scope even while another
  // format is selected, so the format option can gate itself correctly.
  useEffect(() => {
    if (hidden || !scope) {
      setFszc(null);
      setFszcError(null);
      setFszcLoading(false);
      return;
    }
    let active = true;
    setFszcLoading(true);
    setFszcError(null);
    const timer = setTimeout(() => {
      client
        .fszcExportSummary({ scope })
        .then((value) => {
          if (active) {
            setFszc(value);
          }
        })
        .catch((caught: unknown) => {
          if (active) {
            setFszc(null);
            setFszcError(messageOf(caught, "Could not summarize the container."));
          }
        })
        .finally(() => {
          if (active) {
            setFszcLoading(false);
          }
        });
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [client, hidden, scope]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      stopPollingRef.current?.();
    },
    [],
  );

  function chooseFormat(next: ExportFormatId) {
    if (next === format) {
      return;
    }
    setFormat(next);
    setScopeKind((current) => normalizeScopeKind(next, current));
    setResult(null);
  }

  function chooseScopeKind(next: ExportScopeKind) {
    setScopeKind(next);
    setResult(null);
  }

  function updateOptions(update: Partial<ExportOptionsState>) {
    setOptions((current) => ({ ...current, ...update }));
    if (update.delimiter !== undefined) {
      writeTransferExportDelimiter(update.delimiter);
    }
    setResult(null);
  }

  function stopProgress() {
    stopPollingRef.current?.();
    stopPollingRef.current = null;
  }

  async function runTextExport(target: ResolvedExportScope) {
    if (format !== "notes" && format !== "cards") {
      return;
    }
    setBusy(true);
    try {
      const text =
        format === "notes"
          ? await client.exportNotesTable(buildNotesTableRequest(options, target))
          : await client.exportCardsTable(buildCardsTableRequest(options, target));
      const extension = options.delimiter === "\t" ? "tsv" : "txt";
      const name = exportFileName({
        format,
        scopeLabel,
        mode: options.mode,
        qbankId: options.qbankId,
        year: options.year,
        delimiter: options.delimiter,
      });
      const saved = await platform.saveTextFile(name, text, {
        mime:
          options.delimiter === "\t"
            ? "text/tab-separated-values"
            : "text/plain",
        description:
          format === "notes"
            ? "FSRS Cards notes table"
            : "FSRS Cards cards table",
        extension,
      });
      if (!saved.saved) {
        setResult({
          format,
          saved: false,
          message: "Export cancelled.",
          detail: null,
        });
        return;
      }
      setResult({
        format,
        saved: true,
        message: exportedFileNotice(quotedLabel(format), saved),
        detail: outcomeDetail(format, summaryData),
        path: saved.path,
      });
    } finally {
      setBusy(false);
    }
  }

  async function runBinaryExport(target: ResolvedExportScope) {
    const id = format as "fsz" | "fszd" | "fszc";
    const suggestedName = exportFileName({
      format: id,
      scopeLabel,
      mode: options.mode,
      qbankId: options.qbankId,
      year: options.year,
      delimiter: options.delimiter,
    });
    const controller = new AbortController();
    abortRef.current = controller;
    const recordTotal =
      id === "fsz"
        ? (fsz?.notes ?? null)
        : id === "fszd"
          ? deckNotes
          : (fszc?.records ?? null);
    const progressId = importProgressId();
    setProgress(initialProgress(recordTotal));
    progressIdRef.current = progressId;
    stopPollingRef.current = startProgressPolling(
      id === "fsz"
        ? (value) => client.getFszProgress(value)
        : id === "fszd"
          ? (value) => client.getFszdProgress(value)
          : (value) => client.getFszcExportProgress(value),
      progressId,
      (snapshot) => {
        setProgress((current) =>
          current === null
            ? current
            : applyProgressSnapshot(current, snapshot, Date.now()),
        );
      },
    );
    try {
      let response: Response;
      if (id === "fsz") {
        response = await client.exportFsz(
          {
            mode: options.mode,
            includeMedia: options.includeMedia,
            includePresets: options.includePresets,
            progressId: progressId ?? undefined,
          },
          controller.signal,
        );
      } else if (id === "fszd") {
        if (target.kind === "collection") {
          throw new Error("A deck archive needs a deck scope.");
        }
        response = await client.exportFszd(
          {
            scope: target,
            mode: options.mode,
            includeMedia: options.includeMedia,
            includePresets: options.includePresets,
            progressId: progressId ?? undefined,
          },
          controller.signal,
        );
      } else {
        response = await client.exportFszc(
          {
            scope: target,
            qbankId: options.qbankId.trim(),
            year: options.year.trim(),
            deckPath: options.deckPath.trim() || null,
            includeMedia: options.includeMedia,
            progressId,
          },
          controller.signal,
        );
      }
      const name = filenameFromDisposition(
        response.headers.get("content-disposition"),
        suggestedName,
      );
      const contentLength = Number(
        response.headers.get("content-length") ?? "",
      );
      const totalBytes = Number.isFinite(contentLength) && contentLength > 0
        ? contentLength
        : null;
      const saved = await platform.saveBinaryResponse(
        response,
        name,
        BINARY_SAVE_OPTIONS[id],
        (bytes) => {
          setProgress((current) =>
            current === null
              ? current
              : withLocalStage(
                  current,
                  {
                    id: "save",
                    label: "Saving archive",
                    unit: "bytes",
                    completed: bytes,
                    total: totalBytes,
                    ticker: `${bytes} bytes written`,
                  },
                  Date.now(),
                ),
          );
        },
        controller.signal,
      );
      stopProgress();
      if (!saved.saved) {
        setProgress((current) =>
          current === null
            ? current
            : {
                ...current,
                cancelling: false,
                endedAt: Date.now(),
                summary: {
                  records: current.snapshot?.overall_processed ?? 0,
                },
                localStage: null,
                snapshot: {
                  phase: "cancelled",
                  processed: current.overallTotal,
                  total: current.overallTotal,
                  done: true,
                  cancelled: true,
                  current: null,
                  message: null,
                  stage: "save",
                  stage_index: 4,
                  stage_count: 4,
                  unit: "bytes",
                  overall_processed:
                    current.snapshot?.overall_processed ?? 0,
                  overall_unit: "records",
                },
              },
        );
        setResult({
          format: id,
          saved: false,
          message: "Export cancelled.",
          detail: null,
        });
        return;
      }
      setProgress((current) =>
        current === null
          ? current
          : {
              ...current,
              endedAt: Date.now(),
              summary: { records: current.overallTotal },
              localStage: null,
              snapshot: {
                phase: "done",
                processed: current.overallTotal,
                total: current.overallTotal,
                done: true,
                cancelled: false,
                current: null,
                message: null,
                stage: "save",
                stage_index: 4,
                stage_count: 4,
                unit: "bytes",
                overall_processed: current.overallTotal,
                overall_unit: "records",
              },
            },
      );
      setResult({
        format: id,
        saved: true,
        message: exportedFileNotice(quotedLabel(id), saved),
        detail: outcomeDetail(id, summaryData),
        path: saved.path,
      });
    } catch (caught) {
      stopProgress();
      if (controller.signal.aborted) {
        setProgress((current) =>
          current === null
            ? current
            : {
                ...current,
                cancelling: false,
                endedAt: Date.now(),
                summary: {
                  records: current.snapshot?.overall_processed ?? 0,
                },
                localStage: null,
                snapshot: {
                  phase: "cancelled",
                  processed: current.overallTotal,
                  total: current.overallTotal,
                  done: true,
                  cancelled: true,
                  current: null,
                  message: null,
                  stage: "save",
                  stage_index: 4,
                  stage_count: 4,
                  unit: "bytes",
                  overall_processed:
                    current.snapshot?.overall_processed ?? 0,
                  overall_unit: "records",
                },
              },
        );
        setResult({
          format: id,
          saved: false,
          message: "Export cancelled.",
          detail: null,
        });
        return;
      }
      const message = messageOf(caught, "Export failed.");
      setProgress((current) =>
        current === null
          ? current
          : {
              ...current,
              failure: message,
              endedAt: Date.now(),
              localStage: null,
              snapshot: current.snapshot
                ? { ...current.snapshot, phase: "failed" }
                : current.snapshot,
            },
      );
      throw caught;
    } finally {
      stopProgress();
      abortRef.current = null;
      progressIdRef.current = null;
      setBusy(false);
    }
  }

  async function runExport() {
    if (busy) {
      return;
    }
    const reason = exportBlockingReason({
      format,
      scope,
      scopeKind,
      options,
      fszc,
      noteTypes,
    });
    if (reason || !scope) {
      setError(reason ?? "Choose a scope to export.");
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    setProgress(null);
    try {
      if (format === "notes" || format === "cards") {
        await runTextExport(scope);
      } else {
        await runBinaryExport(scope);
      }
    } catch (caught) {
      setError(messageOf(caught, "Export failed."));
    } finally {
      setBusy(false);
    }
  }

  async function cancelExport() {
    if (!busy) {
      return;
    }
    setProgress((current) =>
      current === null ? current : { ...current, cancelling: true },
    );
    abortRef.current?.abort();
    const progressId = progressIdRef.current;
    if (!progressId) {
      return;
    }
    try {
      if (format === "fsz") {
        await client.cancelFszExport(progressId);
      } else if (format === "fszd") {
        await client.cancelFszdExport(progressId);
      }
    } catch {
      // The request may already have finished; its result is final.
    }
  }

  function reveal(path: string) {
    void platform
      .revealPath(path)
      .catch((caught: unknown) =>
        setError(messageOf(caught, "Could not open the folder.")),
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
      <div className={styles.importSurface}>
        <FormatSelector
          format={format}
          fszcReason={availability.reason}
          disabled={busy}
          onChange={chooseFormat}
        />

        <ScopeSection
          format={format}
          scopeKind={scopeKind}
          onScopeKind={chooseScopeKind}
          decks={decks}
          deckId={deckId}
          onDeckId={setDeckId}
          search={search}
          onSearch={setSearch}
          savedSearches={exportableSavedSearches}
          savedSearchName={savedSearchName}
          onSavedSearchName={setSavedSearchName}
          browseNoteCount={browseNoteIds.length}
          noteList={noteList}
          onNoteList={setNoteList}
          disabled={busy}
        />

        <ExportOptionsSection
          format={format}
          options={options}
          noteTypes={noteTypes}
          fszcNoteType={fszc?.note_type ?? null}
          disabled={busy}
          onChange={updateOptions}
        />

        <ExportSummary
          format={format}
          data={summaryData}
          loading={summaryLoading}
          error={summaryError}
        />

        {error ? (
          <p className={styles.error} role="alert" data-testid="export-error">
            {error}
          </p>
        ) : null}

        {result ? (
          <ExportResult
            result={result}
            busy={busy}
            onAgain={() => void runExport()}
            onReveal={reveal}
          />
        ) : null}

        <div className={styles.actionBar} data-testid="export-action-bar">
          <div className={styles.actionBarMain}>
            <button
              className={styles.primary}
              type="button"
              data-testid="export-button"
              disabled={busy || blocked !== null}
              onClick={() => void runExport()}
            >
              {busy ? "Exporting…" : `Export ${formatOption(format).label}`}
            </button>
            {blocked ? (
              <span className={styles.actionStatus} data-testid="export-blocked">
                {blocked}
              </span>
            ) : (
              <span className={styles.actionStatus}>
                Ready to export {formatOption(format).label.toLowerCase()}.
              </span>
            )}
          </div>
          {progress ? (
            <div className={styles.actionProgress}>
              <ArchiveProgressBar
                state={progress}
                kind="export"
                onCancel={() => void cancelExport()}
              />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
