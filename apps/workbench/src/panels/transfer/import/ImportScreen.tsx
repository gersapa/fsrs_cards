import type {
  DeckOut,
  FileInspectOut,
  ImportReport,
  NoteTypeOut,
} from "@fsrs-cards/api-client";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  isTransferDelimiter,
  readTransferImportDelimiter,
  writeTransferImportDelimiter,
  type TransferDelimiter,
} from "../../../transfer/transferPreferences";
import { usePlatform, useServices } from "../../../shell/PanelServicesContext";
import { ArchiveProgressBar } from "../ArchiveProgressBar";
import {
  importProgressId,
  startProgressPolling,
  type FszcProgressState,
} from "../fszcProgress";
import {
  loadTransferBehavior,
  writeTransferBehavior,
} from "../transferBehavior";
import type { ColumnMapping } from "../importMapping";
import { EMPTY_COLUMN_MAPPING } from "../importMapping";
import { ActionBar } from "../ActionBar";
import { DestinationSection } from "./DestinationSection";
import { FieldMappingSection } from "./FieldMappingSection";
import { FileSection } from "./FileSection";
import { ImportResult } from "./ImportResult";
import { OptionsSection, type ImportOptionsState } from "./OptionsSection";
import { PreflightSummary } from "./PreflightSummary";
import {
  buildArchiveOptions,
  buildCsvImport,
  buildFszcOptions,
  csvHtmlDetected,
  csvTypePreview,
  detectImport,
  detectTextDelimiter,
  extensionMismatch,
  firstRowLooksLikeHeader,
  importBlockingReason,
  resolveHtmlOption,
  retentionProblem,
  setFormatOf,
  suggestCsvMapping,
  uworldHasSourceField,
} from "./importModel";
import {
  EMPTY_SET_IMPORT_STATE,
  runSetImport,
  setStagedLabel,
  type SetImportState,
} from "./setImport";
import styles from "../TransferPanel.module.css";

interface ImportScreenProps {
  decks: DeckOut[];
  noteTypes: NoteTypeOut[];
  requestedDeckId?: string | null;
  requestNonce?: number;
  active?: boolean;
  onImported(count: number): void;
}

const MAX_PASTED_TEXT_BYTES = 10 * 1024 * 1024;

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") {
    return true;
  }
  return (
    target.closest('[contenteditable="true"], .cm-editor, .cm-content') !== null
  );
}

function messageOf(caught: unknown, fallback: string): string {
  return caught instanceof Error && caught.message ? caught.message : fallback;
}

function doneProgress(
  state: FszcProgressState | null,
  report: ImportReport,
  total: number,
): FszcProgressState | null {
  if (state === null) {
    return state;
  }
  const processed = Math.max(
    total,
    report.added + report.updated + report.unchanged + report.ignored,
  );
  return {
    ...state,
    cancelling: false,
    overallTotal: processed,
    snapshot: {
      phase: report.cancelled ? "cancelled" : "done",
      processed,
      total: processed,
      done: true,
      cancelled: report.cancelled,
      current: null,
      message: null,
    },
  };
}

export function ImportScreen({
  decks,
  noteTypes,
  requestedDeckId,
  requestNonce,
  active = true,
  onImported,
}: ImportScreenProps) {
  const { client, events } = useServices();
  const platform = usePlatform();
  const [behavior] = useState(() => loadTransferBehavior());

  const [file, setFile] = useState<File | null>(null);
  const [inspection, setInspection] = useState<FileInspectOut | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [headerDetected, setHeaderDetected] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [progress, setProgress] = useState<FszcProgressState | null>(null);
  const [setState, setSetState] = useState<SetImportState | null>(null);
  const [setCancelling, setSetCancelling] = useState(false);

  const [deckId, setDeckId] = useState(requestedDeckId ?? "");
  const [defaultNoteType, setDefaultNoteType] = useState(
    noteTypes[0]?.key ?? "",
  );
  const [createMissingDecks, setCreateMissingDecks] = useState(
    behavior.csvCreateMissingDecks,
  );
  const [mapping, setMapping] = useState<ColumnMapping>(
    EMPTY_COLUMN_MAPPING,
  );
  const [mappingTouched, setMappingTouched] = useState(false);
  const [mismatchConfirmed, setMismatchConfirmed] = useState(false);
  const [uworldDeckPath, setUworldDeckPath] = useState("");
  const [options, setOptions] = useState<ImportOptionsState>(() => ({
    firstRowHeader: behavior.csvFirstRowHeader,
    delimiter: readTransferImportDelimiter(),
    tagSeparator: behavior.csvTagSeparator,
    htmlMode: behavior.csvHtmlMode,
    existingNotes: behavior.csvExistingNotes,
    matchScope: behavior.csvMatchScope,
    tagAll: "",
    tagUpdated: "",
    defaultPriority: behavior.defaultPriority,
    defaultRetention: behavior.defaultRetention,
    archiveMode: behavior.archiveMode,
    includeLearningProgress: behavior.includeLearningProgress,
    notesUpdate: behavior.notesUpdate,
    noteTypesUpdate: behavior.noteTypesUpdate,
    uworldTypeMode: behavior.uworldNoteTypeMode,
    uworldNoteTypeKey: "",
    uworldSource: "",
    replaceExistingSource: false,
  }));

  const inspectSequence = useRef(0);
  const uworldDeckTouched = useRef(false);
  const sourceTouched = useRef(false);
  const progressIdRef = useRef<string | null>(null);
  const stopPollingRef = useRef<(() => void) | null>(null);
  const setAbortRef = useRef<AbortController | null>(null);
  const setIdRef = useRef<string | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const rememberedHeaderRef = useRef(behavior.csvFirstRowHeader);
  const chooseSequenceRef = useRef(0);
  const chooseFileRef = useRef<(next: File) => void>(() => undefined);

  const allFieldNames = useMemo(
    () => noteTypes.flatMap((type) => type.fields.map((field) => field.name)),
    [noteTypes],
  );

  const effectiveDelimiter = options.delimiter || null;
  const csvInspection = inspection?.format === "csv" ? inspection : null;
  const detection = useMemo(() => detectImport(inspection), [inspection]);
  const mismatch = Boolean(
    file && inspection && extensionMismatch(file.name, inspection),
  );
  const typePreview = useMemo(
    () =>
      csvInspection
        ? csvTypePreview(
            csvInspection,
            noteTypes,
            defaultNoteType,
            mapping.notetypeColumn,
          )
        : null,
    [csvInspection, defaultNoteType, mapping.notetypeColumn, noteTypes],
  );
  const mixed = typePreview?.mixed ?? false;
  const fieldLabels = typePreview?.fieldLabels ?? [];
  const htmlDetected = csvHtmlDetected(csvInspection);
  const retentionError = retentionProblem(options.defaultRetention);
  const canRestore =
    inspection?.format === "fsz" || inspection?.format === "fszd"
      ? inspection.can_restore
      : false;
  const supportedKind: "csv" | "archive" | "fszc" =
    detection.kind === "unsupported" ? "csv" : detection.kind;

  useEffect(() => {
    writeTransferBehavior({
      csvFirstRowHeader: rememberedHeaderRef.current,
      csvTagSeparator: options.tagSeparator,
      csvHtmlMode: options.htmlMode,
      csvExistingNotes: options.existingNotes,
      csvCreateMissingDecks: createMissingDecks,
      csvMatchScope: options.matchScope,
      defaultPriority: options.defaultPriority,
      defaultRetention: options.defaultRetention,
      archiveMode: options.archiveMode,
      includeLearningProgress: options.includeLearningProgress,
      notesUpdate: options.notesUpdate,
      noteTypesUpdate: options.noteTypesUpdate,
      uworldNoteTypeMode: options.uworldTypeMode,
    });
  }, [
    createMissingDecks,
    options.archiveMode,
    options.defaultPriority,
    options.defaultRetention,
    options.existingNotes,
    options.firstRowHeader,
    options.htmlMode,
    options.includeLearningProgress,
    options.matchScope,
    options.noteTypesUpdate,
    options.notesUpdate,
    options.tagSeparator,
    options.uworldTypeMode,
  ]);

  useEffect(() => {
    if (requestNonce === undefined || !requestedDeckId) {
      return;
    }
    setDeckId(requestedDeckId);
  }, [requestNonce, requestedDeckId]);

  useEffect(() => {
    setDeckId((current) => {
      if (current && decks.some((deck) => deck.deck_id === current)) {
        return current;
      }
      if (
        requestedDeckId &&
        decks.some((deck) => deck.deck_id === requestedDeckId)
      ) {
        return requestedDeckId;
      }
      return decks[0]?.deck_id ?? "";
    });
  }, [decks, requestedDeckId]);

  useEffect(() => {
    setDefaultNoteType((current) =>
      noteTypes.some((type) => type.key === current)
        ? current
        : (noteTypes[0]?.key ?? ""),
    );
  }, [noteTypes]);

  useEffect(() => {
    if (!file) {
      setInspection(null);
      setInspectError(null);
      setInspecting(false);
      return;
    }
    const sequence = inspectSequence.current + 1;
    inspectSequence.current = sequence;
    setInspecting(true);
    setInspectError(null);
    const timer = window.setTimeout(() => {
      client
        .inspectImportFile(file, {
          delimiter: effectiveDelimiter ?? undefined,
          hasHeader: options.firstRowHeader,
        })
        .then((result) => {
          if (inspectSequence.current !== sequence) {
            return;
          }
          setInspection(result);
          setMismatchConfirmed(false);
          setMappingTouched(false);
          setSetState(null);
          if (result.format === "fszc") {
            if (!uworldDeckTouched.current) {
              setUworldDeckPath(result.deck_path ?? "");
            }
            if (!sourceTouched.current) {
              setOptions((current) => ({
                ...current,
                uworldSource: result.source ?? "",
              }));
            }
            setOptions((current) => {
              if (current.uworldTypeMode !== "existing") {
                return current;
              }
              const candidates = result.note_types ?? [];
              if (
                current.uworldNoteTypeKey &&
                candidates.some(
                  (type) => type.key === current.uworldNoteTypeKey,
                )
              ) {
                return current;
              }
              const key =
                result.matched_note_type_key ?? candidates[0]?.key ?? "";
              return key ? { ...current, uworldNoteTypeKey: key } : current;
            });
          }
        })
        .catch((caught: unknown) => {
          if (inspectSequence.current !== sequence) {
            return;
          }
          setInspection(null);
          setInspectError(messageOf(caught, "Could not read the file."));
        })
        .finally(() => {
          if (inspectSequence.current === sequence) {
            setInspecting(false);
          }
        });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [client, effectiveDelimiter, file, options.firstRowHeader]);

  useEffect(() => {
    if (!csvInspection || mappingTouched) {
      return;
    }
    const suggestion = suggestCsvMapping(
      csvInspection,
      noteTypes,
      defaultNoteType,
    );
    setMapping(suggestion.mapping);
  }, [csvInspection, defaultNoteType, mappingTouched, noteTypes]);

  useEffect(() => {
    setMapping((current) => {
      if (current.fieldColumns.length >= fieldLabels.length) {
        // Do not trim: the suggestion may have mapped more fields than the
        // first render's labels knew about, and extra slots are ignored by a
        // note type with fewer fields.
        return current;
      }
      return {
        ...current,
        fieldColumns: [
          ...current.fieldColumns,
          ...Array.from(
            { length: fieldLabels.length - current.fieldColumns.length },
            () => null,
          ),
        ],
      };
    });
  }, [fieldLabels.length]);

  useEffect(
    () => () => {
      stopPollingRef.current?.();
      stopPollingRef.current = null;
      setAbortRef.current?.abort();
      const setId = setIdRef.current;
      if (setId) {
        void client.deleteImportSet(setId).catch(() => undefined);
      }
    },
    // Cleanup runs on unmount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  function updateOptions(update: Partial<ImportOptionsState>) {
    if (typeof update.firstRowHeader === "boolean") {
      rememberedHeaderRef.current = update.firstRowHeader;
      setHeaderDetected(null);
    }
    if ("firstRowHeader" in update || "delimiter" in update) {
      setMappingTouched(false);
      setMismatchConfirmed(false);
    }
    if (
      "delimiter" in update &&
      typeof update.delimiter === "string" &&
      isTransferDelimiter(update.delimiter)
    ) {
      writeTransferImportDelimiter(update.delimiter as TransferDelimiter);
    }
    if ("uworldSource" in update) {
      sourceTouched.current = true;
    }
    setOptions((current) => ({ ...current, ...update }));
  }

  async function chooseFile(next: File) {
    const sequence = chooseSequenceRef.current + 1;
    chooseSequenceRef.current = sequence;
    stopPollingRef.current?.();
    stopPollingRef.current = null;
    progressIdRef.current = null;
    setAbortRef.current?.abort();
    setAbortRef.current = null;
    setInspection(null);
    setInspectError(null);
    setMapping(EMPTY_COLUMN_MAPPING);
    setMappingTouched(false);
    setMismatchConfirmed(false);
    setUworldDeckPath("");
    setReport(null);
    setError(null);
    setNotice(null);
    setProgress(null);
    setSetState(null);
    setSetCancelling(false);
    uworldDeckTouched.current = false;
    sourceTouched.current = false;

    let header = rememberedHeaderRef.current;
    let detected: boolean | null = null;
    let detectedDelimiter: string | null = null;
    if (/\.(?:csv|tsv|txt)$/i.test(next.name)) {
      try {
        const prefix = await next.slice(0, 64 * 1024).text();
        if (chooseSequenceRef.current !== sequence) {
          return;
        }
        detected = firstRowLooksLikeHeader(prefix, allFieldNames);
        detectedDelimiter = detectTextDelimiter(prefix);
        header = detected;
      } catch {
        // Keep the remembered setting if the file cannot be read as text.
      }
    }
    setHeaderDetected(detected);
    setOptions((current) => ({
      ...current,
      firstRowHeader: header,
      ...(current.delimiter === "" &&
      detectedDelimiter !== null &&
      isTransferDelimiter(detectedDelimiter)
        ? { delimiter: detectedDelimiter }
        : {}),
    }));
    setFile(next);
  }

  function selectFile(next: File) {
    void chooseFile(next).catch((caught: unknown) => {
      setError(messageOf(caught, "Could not read the file."));
    });
  }

  chooseFileRef.current = selectFile;

  useEffect(() => {
    if (!active) {
      return;
    }
    const onPaste = (event: ClipboardEvent) => {
      if (file !== null || isEditableTarget(event.target)) {
        return;
      }
      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (text.trim() === "") {
        return;
      }
      event.preventDefault();
      if (text.length > MAX_PASTED_TEXT_BYTES) {
        setError("The pasted text is too large to import. Choose a file instead.");
        return;
      }
      const stamp = new Date()
        .toISOString()
        .replace(/[:.]/g, "-")
        .slice(0, 19);
      const pasted = new File([text], `pasted-${stamp}.txt`, {
        type: "text/plain",
      });
      chooseFileRef.current(pasted);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [active, file]);

  function announce(result: ImportReport) {
    setReport(result);
    const count = (result.added ?? 0) + (result.updated ?? 0);
    if (count > 0) {
      onImported(count);
    }
    if (result.cancelled) {
      setNotice(
        result.rolled_back
          ? "Import cancelled. No changes were made."
          : "Import cancelled. Notes already committed remain.",
      );
    }
  }

  async function runCsv(snapshot: FileInspectOut) {
    if (!file || snapshot.format !== "csv") {
      return;
    }
    const content = await file.text();
    const body = buildCsvImport(content, mapping, {
      defaultNoteType,
      deckId,
      createMissingDecks,
      firstRowHeader: options.firstRowHeader,
      delimiter: effectiveDelimiter,
      tagSeparator: options.tagSeparator,
      html: resolveHtmlOption(options.htmlMode),
      existingNotes: options.existingNotes,
      matchScope: options.matchScope,
      tagAll: options.tagAll,
      tagUpdated: options.tagUpdated,
      defaultPriority: options.defaultPriority,
      defaultRetention: options.defaultRetention,
    });
    setNotice("Importing CSV…");
    try {
      const result = await client.importCsv(body);
      setNotice(null);
      announce(result);
    } catch (caught) {
      setNotice(null);
      throw caught;
    }
  }

  function startArchivePolling(snapshot: FileInspectOut): void {
    const progressId = importProgressId();
    progressIdRef.current = progressId;
    const total =
      snapshot.format === "fsz" || snapshot.format === "fszd"
        ? (snapshot.counts?.notes ?? 0)
        : 0;
    setProgress({
      partIndex: 0,
      partCount: 1,
      baseProcessed: 0,
      overallTotal: total,
      snapshot: null,
      cancelling: false,
      failure: null,
    });
    const fetchProgress =
      snapshot.format === "fsz"
        ? (id: string) => client.getFszImportProgress(id)
        : (id: string) => client.getFszdImportProgress(id);
    stopPollingRef.current = startProgressPolling(
      fetchProgress,
      progressId,
      (next) => {
        setProgress((current) =>
          current === null
            ? current
            : {
                ...current,
                snapshot: next,
                overallTotal:
                  next.total > 0 ? next.total : current.overallTotal,
              },
        );
      },
    );
  }

  async function runArchive(snapshot: FileInspectOut) {
    if (
      !file ||
      (snapshot.format !== "fsz" && snapshot.format !== "fszd")
    ) {
      return;
    }
    startArchivePolling(snapshot);
    const archiveOptions = buildArchiveOptions({
      mode: options.archiveMode,
      includeLearningProgress: options.includeLearningProgress,
      notesUpdate: options.notesUpdate,
      noteTypesUpdate: options.noteTypesUpdate,
      existingNotes: options.existingNotes,
      matchScope: options.matchScope,
      tagAll: options.tagAll,
      tagUpdated: options.tagUpdated,
    });
    const progressId = progressIdRef.current ?? undefined;
    const result =
      snapshot.format === "fsz"
        ? await client.importFsz(file, archiveOptions, progressId)
        : await client.importFszd(file, archiveOptions, progressId);
    setProgress((current) =>
      doneProgress(
        current,
        result,
        snapshot.counts?.notes ?? result.total_rows,
      ),
    );
    announce(result);
  }

  async function runContainer(snapshot: FileInspectOut) {
    if (!file || snapshot.format !== "fszc") {
      return;
    }
    const progressId = importProgressId();
    progressIdRef.current = progressId;
    setProgress({
      partIndex: 0,
      partCount: 1,
      baseProcessed: 0,
      overallTotal: snapshot.record_count,
      snapshot: null,
      cancelling: false,
      failure: null,
    });
    stopPollingRef.current = startProgressPolling(
      (id) => client.getFszcProgress(id),
      progressId,
      (next) => {
        setProgress((current) =>
          current === null
            ? current
            : {
                ...current,
                snapshot: next,
                overallTotal:
                  next.total > 0 ? next.total : current.overallTotal,
              },
        );
      },
    );
    const key =
      options.uworldTypeMode === "existing"
        ? options.uworldNoteTypeKey
        : "";
    const containerOptions = buildFszcOptions({
      noteTypeMode: options.uworldTypeMode,
      noteTypeKey: key,
      deckId,
      deckPath: uworldDeckPath,
      existingNotes: options.existingNotes,
      matchScope: options.matchScope,
      tagAll: options.tagAll,
      defaultPriority: options.defaultPriority,
      defaultRetention: options.defaultRetention,
      source: options.uworldSource,
      replaceExistingSource: options.replaceExistingSource,
      hasSourceField: uworldHasSourceField(snapshot, key, noteTypes),
    });
    const result = await client.importFszc(
      file,
      containerOptions,
      progressId,
    );
    setProgress((current) =>
      doneProgress(current, result, snapshot.record_count),
    );
    announce(result);
  }

  async function runSet(snapshot: FileInspectOut) {
    if (!file) {
      return;
    }
    const format = setFormatOf(snapshot);
    if (!format) {
      throw new Error("This split set format cannot be imported.");
    }
    const key =
      options.uworldTypeMode === "existing"
        ? options.uworldNoteTypeKey
        : "";
    const setOptions =
      format === "fszc"
        ? JSON.stringify(
            buildFszcOptions({
              noteTypeMode: options.uworldTypeMode,
              noteTypeKey: key,
              deckId,
              deckPath: uworldDeckPath,
              existingNotes: options.existingNotes,
              matchScope: options.matchScope,
              tagAll: options.tagAll,
              defaultPriority: options.defaultPriority,
              defaultRetention: options.defaultRetention,
              source: options.uworldSource,
              replaceExistingSource: options.replaceExistingSource,
              hasSourceField: uworldHasSourceField(snapshot, key, noteTypes),
            }),
          )
        : JSON.stringify(
            buildArchiveOptions({
              mode: options.archiveMode,
              includeLearningProgress: options.includeLearningProgress,
              notesUpdate: options.notesUpdate,
              noteTypesUpdate: options.noteTypesUpdate,
              existingNotes: options.existingNotes,
              matchScope: options.matchScope,
              tagAll: options.tagAll,
              tagUpdated: options.tagUpdated,
            }),
          );
    const controller = new AbortController();
    setAbortRef.current = controller;
    setSetCancelling(false);
    setSetState({ ...EMPTY_SET_IMPORT_STATE });
    const outcome = await runSetImport(
      {
        begin: (parent) => client.beginImportSet(parent),
        addPart: (setId, part) => client.addImportSetPart(setId, part),
        commit: (setId, encoded) => client.commitImportSet(setId, encoded),
        remove: (setId) => client.deleteImportSet(setId),
        resolve: (parent, expected) =>
          platform.resolveArchiveSet(parent, expected),
      },
      {
        parent: file,
        options: setOptions,
        signal: controller.signal,
        onState: (next) => {
          setIdRef.current = next.setId;
          setSetState(next);
        },
      },
    );
    setSetState(outcome.state);
    setIdRef.current = null;
    if (outcome.kind === "imported") {
      announce(outcome.report);
    } else if (outcome.kind === "cancelled") {
      setNotice("Import cancelled. No changes were made.");
    } else {
      throw outcome.error;
    }
  }

  async function runImport() {
    const snapshot = inspection;
    const blocked = importBlockingReason({
      inspecting,
      inspection: snapshot,
      detection,
      mismatch,
      mismatchConfirmed,
      csv: csvInspection
        ? {
            deckId,
            defaultNoteType,
            mapping,
            columnCount: csvInspection.column_count,
            defaultRetention: options.defaultRetention,
          }
        : null,
      archive:
        snapshot?.format === "fsz" || snapshot?.format === "fszd"
          ? { mode: options.archiveMode, canRestore }
          : null,
      fszc:
        snapshot?.format === "fszc"
          ? {
              noteTypeMode: options.uworldTypeMode,
              noteTypeKey: options.uworldNoteTypeKey,
              deckId,
              deckPath: uworldDeckPath,
            }
          : null,
    });
    if (blocked || busy || !snapshot || !file) {
      if (blocked) {
        setError(blocked);
      }
      return;
    }
    setBusy(true);
    setError(null);
    setReport(null);
    setNotice(null);
    setProgress(null);
    try {
      if (detection.isSet) {
        await runSet(snapshot);
      } else if (snapshot.format === "csv") {
        await runCsv(snapshot);
      } else if (snapshot.format === "fsz" || snapshot.format === "fszd") {
        await runArchive(snapshot);
      } else if (snapshot.format === "fszc") {
        await runContainer(snapshot);
      }
    } catch (caught) {
      setError(messageOf(caught, "Import failed."));
    } finally {
      stopPollingRef.current?.();
      stopPollingRef.current = null;
      progressIdRef.current = null;
      setAbortRef.current = null;
      setBusy(false);
    }
  }

  async function cancelImport() {
    if (!busy) {
      return;
    }
    if (detection.isSet) {
      setSetCancelling(true);
      setAbortRef.current?.abort();
      return;
    }
    setProgress((current) =>
      current === null ? current : { ...current, cancelling: true },
    );
    const progressId = progressIdRef.current;
    if (!progressId) {
      return;
    }
    try {
      if (detection.kind === "archive" && detection.archiveFormat === "fsz") {
        await client.cancelFszImport(progressId);
      } else if (
        detection.kind === "archive" &&
        detection.archiveFormat === "fszd"
      ) {
        await client.cancelFszdImport(progressId);
      } else if (detection.kind === "fszc") {
        await client.cancelFszcProgress(progressId);
      }
    } catch {
      // The request may already have finished; its result is final.
    }
  }

  const blocked = importBlockingReason({
    inspecting,
    inspection,
    detection,
    mismatch,
    mismatchConfirmed,
    csv: csvInspection
      ? {
          deckId,
          defaultNoteType,
          mapping,
          columnCount: csvInspection.column_count,
          defaultRetention: options.defaultRetention,
        }
      : null,
    archive:
      inspection?.format === "fsz" || inspection?.format === "fszd"
        ? { mode: options.archiveMode, canRestore }
        : null,
    fszc:
      inspection?.format === "fszc"
        ? {
            noteTypeMode: options.uworldTypeMode,
            noteTypeKey: options.uworldNoteTypeKey,
            deckId,
            deckPath: uworldDeckPath,
          }
        : null,
  });

  const setPercent =
    setState && setState.partCount > 0
      ? Math.round(
          (setState.staged.length / setState.partCount) * 100,
        )
      : 0;

  return (
    <div
      ref={surfaceRef}
      className={styles.importSurface}
      data-testid="import-surface"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => event.preventDefault()}
    >
      <FileSection
        filename={file?.name ?? null}
        inspecting={inspecting}
        inspectError={inspectError}
        disabled={busy}
        onChoose={selectFile}
      />

      {inspection && file ? (
        <PreflightSummary
          filename={file.name}
          inspection={inspection}
          detection={detection}
          mismatch={mismatch}
          mismatchConfirmed={mismatchConfirmed}
          onConfirmMismatch={setMismatchConfirmed}
        />
      ) : null}

      {inspection && detection.supported ? (
        <>
          <DestinationSection
            kind={supportedKind}
            decks={decks}
            noteTypes={noteTypes}
            deckId={deckId}
            onDeckId={setDeckId}
            defaultNoteType={defaultNoteType}
            onDefaultNoteType={(value) => {
              setDefaultNoteType(value);
              setMappingTouched(false);
            }}
            createMissingDecks={createMissingDecks}
            onCreateMissingDecks={setCreateMissingDecks}
            uworldDeckPath={uworldDeckPath}
            onUworldDeckPath={(value) => {
              uworldDeckTouched.current = true;
              setUworldDeckPath(value);
            }}
            hasNoteTypeColumn={mapping.notetypeColumn !== null}
            hasDeckColumn={mapping.deckColumn !== null}
          />

          <OptionsSection
            kind={supportedKind}
            inspection={inspection}
            noteTypes={noteTypes}
            options={options}
            onChange={updateOptions}
            canRestore={canRestore}
            htmlDetected={htmlDetected}
            retentionError={retentionError}
            firstRowHeaderDetected={headerDetected}
          />

          {csvInspection ? (
            <FieldMappingSection
              inspection={csvInspection}
              fieldLabels={fieldLabels}
              mixed={mixed}
              groups={typePreview?.groups ?? []}
              totalTypes={typePreview?.totalTypes ?? 1}
              truncated={typePreview?.truncated ?? false}
              partial={typePreview?.partial ?? false}
              singleTypeLabel={typePreview?.singleTypeLabel ?? null}
              singleTypeKnown={typePreview?.singleTypeKnown ?? true}
              mapping={mapping}
              onChange={(next) => {
                setMappingTouched(true);
                setMapping(next);
              }}
            />
          ) : null}

          {detection.isSet ? (
            <section
              className={styles.section}
              data-testid="set-staging"
              aria-live="polite"
            >
              <div className={styles.sectionHeader}>
                <h2>Split set</h2>
                <span className={styles.sectionMeta}>
                  {setState
                    ? `${setState.staged.length} / ${setState.partCount} parts staged`
                    : "part01 selected"}
                </span>
              </div>
              <div className={styles.progressRow}>
                <div
                  className={styles.progressTrack}
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={setPercent}
                  aria-valuetext={`${setPercent} percent`}
                  data-testid="set-progress-bar"
                >
                  <span
                    className={`${styles.progressFill} ${styles.progressActive}`}
                    style={{ width: `${setPercent}%` }}
                  />
                </div>
                <span className={styles.progressPercent}>{setPercent}%</span>
              </div>
              {setState ? (
                <p className={styles.hint}>{setStagedLabel(setState.staged, setState.missing)}</p>
              ) : null}
              {busy && detection.isSet ? (
                <button
                  className={styles.ghost}
                  type="button"
                  data-testid="set-cancel"
                  onClick={() => void cancelImport()}
                  disabled={setCancelling || setState?.phase === "committing"}
                >
                  {setCancelling ? "Cancelling…" : "Cancel set import"}
                </button>
              ) : null}
            </section>
          ) : null}
        </>
      ) : null}

      <ActionBar
        blockedReason={blocked}
        busy={busy}
        onImport={() => void runImport()}
        status={
          file ? `Ready to import ${detection.label}` : "Choose a file to begin."
        }
        progress={
          progress ? (
            <ArchiveProgressBar
              state={progress}
              kind="import"
              onCancel={() => void cancelImport()}
            />
          ) : null
        }
        notice={notice}
      />

      {error ? (
        <p className={styles.error} role="alert" data-testid="import-error">
          {error}
        </p>
      ) : null}

      {report ? (
        <ImportResult
          report={report}
          onReview={() => events.emit("review.requested", {})}
        />
      ) : null}
    </div>
  );
}
