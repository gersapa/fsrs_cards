import type {
  DeckOut,
  FszcInspectOut,
  FszcProgress,
  ImportReport,
  NoteTypeOut,
} from "@fsrs-cards/api-client";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";

import { deckPathLabel } from "../../shell/deckPath";
import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import {
  importedNoteCount,
  mergeImportReports,
  truncateText,
} from "./fszcImport";
import {
  buildProgressView,
  formatEta,
  importProgressId,
  overallProcessed,
  startProgressPolling,
  throughput,
  type FszcProgressState,
  type ProgressSample,
} from "./fszcProgress";
import {
  aggregateInspects,
  detectFszcSelection,
  formatFileSize,
  type FszcInspectEntry,
  type FszcPartStatus,
  type FszcSelection,
} from "./fszcSet";
import { parseRetention, splitTags } from "./importMapping";
import {
  MAX_SOURCE_LENGTH,
  loadTransferSources,
  rememberTransferSource,
  sourceSuggestions,
  type TransferSources,
} from "./transferSources";
import styles from "./TransferPanel.module.css";

type ExistingNotes = "update" | "ignore" | "duplicate";
type MatchScope = "notetype" | "notetype_and_deck";

export interface SpecializedImportProps {
  decks: DeckOut[];
  noteTypes: NoteTypeOut[];
  defaultDeckId?: string;
  onImported: (count: number) => void;
}

function errorMessage(caught: unknown, fallback: string): string {
  return caught instanceof Error && caught.message ? caught.message : fallback;
}

export function SpecializedImport({
  decks,
  noteTypes,
  defaultDeckId,
  onImported,
}: SpecializedImportProps) {
  const { client, events } = useServices();
  const [selection, setSelection] = useState<FszcSelection | null>(null);
  const [orderedFiles, setOrderedFiles] = useState<File[]>([]);
  const [partStatuses, setPartStatuses] = useState<FszcPartStatus[]>([]);
  const [inspectErrors, setInspectErrors] = useState<string[]>([]);
  const [inspectProgress, setInspectProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [preview, setPreview] = useState<FszcInspectOut | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [importProgress, setImportProgress] =
    useState<FszcProgressState | null>(null);
  const pollerRef = useRef<(() => void) | null>(null);
  const progressIdRef = useRef<string | null>(null);
  const samplesRef = useRef<ProgressSample[]>([]);
  const [noteTypeKey, setNoteTypeKey] = useState("");
  const [deckId, setDeckId] = useState(defaultDeckId ?? "");
  const [existingNotes, setExistingNotes] =
    useState<ExistingNotes>("update");
  const [matchScope, setMatchScope] =
    useState<MatchScope>("notetype");
  const [tagAll, setTagAll] = useState("");
  const [defaultPriority, setDefaultPriority] = useState("3");
  const [defaultRetention, setDefaultRetention] = useState("");
  const [sources, setSources] = useState<TransferSources>(
    () => loadTransferSources(),
  );
  const [source, setSource] = useState(() => sources.last);
  const [replaceSource, setReplaceSource] = useState(false);
  const sourceTouchedRef = useRef(false);
  const inspectGeneration = useRef(0);

  const setManifest =
    selection?.kind === "set" ? selection.manifest : null;
  const selectionErrors = selection?.errors ?? [];
  const selectionWarnings = selection?.warnings ?? [];
  const selectedBytes = orderedFiles.reduce(
    (total, file) => total + file.size,
    0,
  );
  const importable =
    orderedFiles.length > 0 &&
    noteTypeKey !== "" &&
    deckId !== "" &&
    selectionErrors.length === 0 &&
    inspectErrors.length === 0;

  const multipleChoice = useMemo(
    () => noteTypes.filter((type) => type.kind === "multiple_choice"),
    [noteTypes],
  );
  const deckById = useMemo(
    () => new Map(decks.map((deck) => [deck.deck_id, deck])),
    [decks],
  );

  useEffect(() => {
    if (noteTypeKey) {
      return;
    }
    if (preview) {
      const candidates = preview.note_types ?? [];
      const match =
        candidates.find((type) => type.matches_hint) ?? candidates[0];
      if (match) {
        setNoteTypeKey(match.key);
        return;
      }
    }
    if (multipleChoice[0]) {
      setNoteTypeKey(multipleChoice[0].key);
    }
  }, [multipleChoice, noteTypeKey, preview]);

  useEffect(() => {
    if (deckId) {
      return;
    }
    const first = defaultDeckId || decks[0]?.deck_id;
    if (first) {
      setDeckId(first);
    }
  }, [deckId, defaultDeckId, decks]);

  useEffect(() => () => stopPolling(), []);

  function stopPolling() {
    pollerRef.current?.();
    pollerRef.current = null;
  }

  async function inspectAll(files: readonly File[]) {
    const generation = ++inspectGeneration.current;
    setInspecting(true);
    setInspectError(null);
    setInspectErrors([]);
    setPreview(null);
    setPartStatuses(
      files.map((file) => ({
        name: file.name,
        size: file.size,
        recordCount: 0,
        mediaCount: 0,
        mediaBytes: 0,
        state: "pending" as const,
      })),
    );
    const entries: FszcInspectEntry[] = [];
    for (const [index, file] of files.entries()) {
      if (generation !== inspectGeneration.current) {
        return;
      }
      setInspectProgress({ done: index, total: files.length });
      try {
        const result = await client.inspectFszc(file);
        entries.push({ file, preview: result });
      } catch (caught) {
        entries.push({
          file,
          error: errorMessage(caught, `${file.name} could not be read.`),
        });
      }
    }
    if (generation !== inspectGeneration.current) {
      return;
    }
    const aggregate = aggregateInspects(entries);
    if (!sourceTouchedRef.current && !source.trim()) {
      const nextSource = aggregate.preview.source ?? sources.last;
      if (nextSource) {
        setSource(nextSource);
      }
    }
    const anySucceeded = entries.some((entry) => "preview" in entry);
    setPreview(anySucceeded ? aggregate.preview : null);
    setPartStatuses(aggregate.parts);
    setInspectErrors(aggregate.errors);
    setInspectProgress(null);
    setInspecting(false);
  }

  async function chooseFiles(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length === 0) {
      return;
    }
    const next = await detectFszcSelection(picked);
    setSelection(next);
    setReport(null);
    setError(null);
    setImportErrors([]);
    stopPolling();
    samplesRef.current = [];
    setImportProgress(null);
    setPartStatuses([]);
    setInspectErrors([]);
    const files = next.kind === "set" ? next.parts : next.files;
    setOrderedFiles(files);
    if (next.errors.length > 0) {
      setPreview(null);
      setInspectError(next.errors.join(" "));
      return;
    }
    setInspectError(null);
    await inspectAll(files);
  }

  async function importContainers() {
    if (orderedFiles.length === 0) {
      setError("Choose at least one .fszc container.");
      return;
    }
    if (!noteTypeKey) {
      setError("Choose a Multiple Choice note type.");
      return;
    }
    if (!deckId) {
      setError("Choose the destination deck.");
      return;
    }
    const hasSource =
      multipleChoice
        .find((type) => type.key === noteTypeKey)
        ?.fields.some((field) => field.name === "source") ?? false;
    const options = {
      note_type: noteTypeKey,
      deck_id: deckId,
      existing_notes: existingNotes,
      match_scope: matchScope,
      tag_all: splitTags(tagAll),
      tag_updated: [] as string[],
      default_priority: Number(defaultPriority) || 3,
      default_retention: parseRetention(defaultRetention),
      source: hasSource ? source : undefined,
      replace_existing_source: hasSource ? replaceSource : false,
    };
    setBusy(true);
    setError(null);
    setReport(null);
    setImportErrors([]);
    const partRecords = orderedFiles.map(
      (_, index) => partStatuses[index]?.recordCount ?? 0,
    );
    const overallTotal =
      preview?.record_count ??
      setManifest?.total_records ??
      partRecords.reduce((total, count) => total + count, 0);
    const partCount = orderedFiles.length;
    let base = 0;
    let cancelled = false;
    let aggregate: ImportReport | null = null;
    const failures: string[] = [];
    for (const [index, file] of orderedFiles.entries()) {
      const partTotal = partRecords[index] ?? 0;
      const partBase = base;
      const progressId = importProgressId();
      progressIdRef.current = progressId;
      samplesRef.current = [];
      setImportProgress({
        partIndex: index,
        partCount,
        baseProcessed: partBase,
        overallTotal,
        snapshot: null,
        cancelling: false,
        failure: null,
      });
      stopPolling();
      pollerRef.current = startProgressPolling(
        (id) => client.getFszcProgress(id),
        progressId,
        (snapshot: FszcProgress) => {
          setImportProgress((current) =>
            current === null ? current : { ...current, snapshot },
          );
          if (snapshot.phase === "notes" && snapshot.total > 0) {
            const now = Date.now();
            const overall = Math.min(
              overallTotal,
              partBase + snapshot.processed,
            );
            samplesRef.current = [
              ...samplesRef.current.filter(
                (sample) => now - sample.at <= 6_000,
              ),
              { at: now, processed: overall },
            ];
          }
        },
      );
      try {
        const result = await client.importFszc(
          file,
          options,
          progressId,
        );
        aggregate = mergeImportReports(aggregate, result);
        setReport(aggregate);
        cancelled = result.cancelled === true;
        base = Math.min(
          overallTotal,
          base + (partTotal || result.total_rows || 0),
        );
        const processedFallback =
          (result.added ?? 0) +
          (result.updated ?? 0) +
          (result.unchanged ?? 0) +
          (result.ignored ?? 0) +
          (result.skipped ?? 0);
        setImportProgress((current) => {
          if (current === null) {
            return current;
          }
          const snapshot = current.snapshot;
          if (cancelled) {
            return {
              ...current,
              baseProcessed: base,
              cancelling: false,
              snapshot: {
                phase: "cancelled",
                processed: snapshot?.processed ?? processedFallback,
                total: snapshot?.total || partTotal,
                current: null,
                done: true,
                cancelled: true,
                message: null,
              },
            };
          }
          if (snapshot === null) {
            return {
              ...current,
              baseProcessed: base,
              snapshot: {
                phase: "done",
                processed: partTotal,
                total: partTotal,
                current: null,
                done: true,
                cancelled: false,
                message: null,
              },
            };
          }
          return {
            ...current,
            baseProcessed: base,
            snapshot: {
              ...snapshot,
              phase: "done",
              processed: snapshot.total || partTotal,
              total: snapshot.total || partTotal,
              done: true,
              cancelled: false,
            },
          };
        });
      } catch (caught) {
        const message = errorMessage(caught, "could not be imported.");
        failures.push(`${file.name}: ${message}`);
        setImportErrors([...failures]);
        base = Math.min(overallTotal, base + partTotal);
        setImportProgress((current) =>
          current === null
            ? current
            : { ...current, baseProcessed: base, failure: message },
        );
      } finally {
        stopPolling();
        progressIdRef.current = null;
      }
      if (cancelled) {
        break;
      }
    }
    setBusy(false);
    if (hasSource && source.trim()) {
      setSources(rememberTransferSource(source));
    }
    onImported(importedNoteCount(aggregate));
  }

  async function cancelImport() {
    const progressId = progressIdRef.current;
    if (progressId === null || !busy) {
      return;
    }
    setImportProgress((current) =>
      current === null ? current : { ...current, cancelling: true },
    );
    try {
      const snapshot = await client.cancelFszcProgress(progressId);
      setImportProgress((current) => {
        if (current === null) {
          return current;
        }
        return {
          ...current,
          cancelling: true,
          snapshot: snapshot.done ? snapshot : current.snapshot,
        };
      });
    } catch {
      // The import may already be finishing; the request result is final.
    }
  }

  const errors = report?.errors ?? [];
  const warnings = report?.warnings ?? [];
  const previewTypes = preview?.note_types ?? [];
  const previewWarnings = preview?.warnings ?? [];
  const previewErrors = preview?.errors ?? [];
  const previewSamples = preview?.samples ?? [];
  const selectedType = multipleChoice.find((type) => type.key === noteTypeKey);
  const hasSourceField =
    selectedType?.fields.some((field) => field.name === "source") ?? false;
  const sourceOptions = useMemo(() => {
    const values = new Set<string>();
    if (preview?.source) {
      values.add(preview.source);
    }
    for (const option of sourceSuggestions(sources)) {
      values.add(option);
    }
    return [...values];
  }, [preview?.source, sources]);
  const batchTag = useMemo(() => {
    const name = selectedType?.name ?? preview?.note_type_hint ?? "uworld";
    const slug =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || "uworld";
    return `import::${slug}::${new Date().toISOString().slice(0, 10)}`;
  }, [selectedType?.name, preview?.note_type_hint]);
  const unknownFields =
    selectedType && preview
      ? preview.field_names.filter(
          (name) => !selectedType.fields.some((field) => field.name === name),
        )
      : [];
  const absentRequired =
    selectedType && preview
      ? selectedType.fields
          .filter(
            (field) =>
              field.required && !preview.field_names.includes(field.name),
          )
          .map((field) => field.name)
      : [];
  const progressView = importProgress
    ? buildProgressView(importProgress)
    : null;
  const progressRate =
    importProgress &&
    progressView &&
    importProgress.snapshot?.phase === "notes" &&
    !progressView.indeterminate
      ? throughput(
          samplesRef.current,
          Date.now(),
          importProgress.overallTotal,
          overallProcessed(importProgress),
        )
      : null;
  const partLabel =
    importProgress && importProgress.partCount > 1
      ? `Part ${importProgress.partIndex + 1} of ${importProgress.partCount}`
      : null;
  const canCancel =
    busy &&
    importProgress !== null &&
    importProgress.snapshot !== null &&
    progressView?.tone === "active";
  const toneClass =
    progressView?.tone === "success"
      ? styles.progressSuccess
      : progressView?.tone === "warning"
        ? styles.progressWarning
        : progressView?.tone === "danger"
          ? styles.progressDanger
          : styles.progressActive;

  function appendBatchTag() {
    setTagAll((current) => {
      const tags = splitTags(current);
      if (tags.includes(batchTag)) {
        return current;
      }
      return [...tags, batchTag].join("; ");
    });
  }

  return (
    <div data-testid="fszc-specialized">
      <section className={styles.block}>
        <h2>
          UWorld container{" "}
          <HelpButton
            topic="transfer"
            hint="A .fszc is a ZIP with manifest.json, records/*.json, and the media those records use. Large containers can be split into fs01.fszc, fs02.fszc, … parts plus a .fszc-set.json manifest. Specialized import is one-way."
            subject="Specialized import"
          />
        </h2>
        <p className={styles.hint}>
          Import .fszc containers, or a set manifest plus its fs01, fs02, …
          parts, for the UWorld Multiple Choice note type. Media inside the
          container is added to the Media Library and deduplicated by content;
          the ZIP itself is not kept.
        </p>
        <div className={styles.actions}>
          <label className={styles.fileLabel}>
            Choose containers or a set
            <input
              accept=".fszc,.json,application/zip,application/json,application/x-zip-compressed"
              data-testid="fszc-file-input"
              disabled={busy || inspecting}
              multiple
              onChange={(event) => void chooseFiles(event)}
              type="file"
            />
          </label>
          {orderedFiles.length > 0 ? (
            <span className={styles.hint} data-testid="fszc-files">
              {selection?.kind === "set" && setManifest
                ? `${setManifest.container_name}: ${orderedFiles.length} part${
                    orderedFiles.length === 1 ? "" : "s"
                  }`
                : orderedFiles.map((file) => file.name).join(", ")}
            </span>
          ) : null}
        </div>
        {selection ? (
          <p className={styles.hint} data-testid="fszc-selection-mode">
            {selection.kind === "set" && setManifest
              ? `Set of ${orderedFiles.length} part${
                  orderedFiles.length === 1 ? "" : "s"
                }`
              : `${orderedFiles.length} independent container${
                  orderedFiles.length === 1 ? "" : "s"
                }`}
          </p>
        ) : null}
        {selectionWarnings.length > 0 ? (
          <div className={styles.warning} data-testid="fszc-selection-warnings">
            {selectionWarnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        ) : null}
        {selectionErrors.length > 0 ? (
          <div
            className={styles.error}
            data-testid="fszc-set-errors"
            role="alert"
          >
            {selectionErrors.map((message) => (
              <p key={message}>{message}</p>
            ))}
          </div>
        ) : null}
        {inspecting ? (
          <p className={styles.hint}>
            {inspectProgress
              ? `Inspecting part ${Math.min(
                  inspectProgress.done + 1,
                  inspectProgress.total,
                )} of ${inspectProgress.total}…`
              : "Reading the container…"}
          </p>
        ) : null}
        {inspectError ? (
          <p className={styles.error} role="alert">
            {inspectError}
          </p>
        ) : null}
        {inspectErrors.length > 0 ? (
          <div
            className={styles.error}
            data-testid="fszc-part-error"
            role="alert"
          >
            {inspectErrors.map((message) => (
              <p key={message}>{message}</p>
            ))}
          </div>
        ) : null}
      </section>

      {selection?.kind === "set" && setManifest ? (
        <section className={styles.block} data-testid="fszc-set-summary">
          <h2>Set summary</h2>
          <div className={styles.summary}>
            <p>
              <strong>{setManifest.container_name}</strong> ·{" "}
              {orderedFiles.length} part
              {orderedFiles.length === 1 ? "" : "s"} ·{" "}
              {preview
                ? `${preview.record_count} record${
                    preview.record_count === 1 ? "" : "s"
                  } · ${preview.media_count} media entr${
                    preview.media_count === 1 ? "y" : "ies"
                  }`
                : `${setManifest.total_records ?? 0} records · ${
                    setManifest.total_media ?? 0
                  } media entries`}{" "}
              · {formatFileSize(selectedBytes)} total · cap{" "}
              {formatFileSize(setManifest.part_size)}
            </p>
          </div>
        </section>
      ) : null}

      {partStatuses.length > 0 ? (
        <section className={styles.block} data-testid="fszc-set-parts">
          <h2>{selection?.kind === "set" ? "Set parts" : "Containers"}</h2>
          <div className={styles.previewWrap}>
            <table className={styles.preview}>
              <thead>
                <tr>
                  <th>Part</th>
                  <th>Size</th>
                  <th>Records</th>
                  <th>Media</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {partStatuses.map((part) => (
                  <tr key={part.name} data-testid="fszc-part-row">
                    <td>{part.name}</td>
                    <td>{formatFileSize(part.size)}</td>
                    <td>{part.state === "ok" ? part.recordCount : "—"}</td>
                    <td>{part.state === "ok" ? part.mediaCount : "—"}</td>
                    <td>
                      {part.state === "pending"
                        ? "Reading…"
                        : part.state === "ok"
                          ? "Ready"
                          : "Error"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {preview ? (
        <section className={styles.block} data-testid="fszc-preview">
          <h2>{selection?.kind === "set" ? "Set preview" : "Preview"}</h2>
          <div className={styles.summary}>
            <p>
              {preview.record_count} record
              {preview.record_count === 1 ? "" : "s"} ·{" "}
              {preview.media_count} media item
              {preview.media_count === 1 ? "" : "s"}
              {preview.media_count > 0
                ? ` (${Math.ceil(preview.media_bytes / 1024)} KB)`
                : ""}{" "}
              · target hint <strong>{preview.note_type_hint}</strong>
              {preview.source ? (
                <>
                  {" "}
                  · source <strong>{preview.source}</strong>
                </>
              ) : null}
            </p>
            <p className={styles.hint}>
              Fields: {preview.field_names.join(", ") || "none"}
            </p>
          </div>
          {previewTypes.length === 0 ? (
            <p className={styles.warning}>
              No Multiple Choice note type is available. Clone Multiple Choice
              in the Note types panel first.
            </p>
          ) : null}
          {unknownFields.length > 0 ? (
            <p className={styles.warning}>
              The container uses fields this note type does not have:{" "}
              {unknownFields.join(", ")}. Those records will be skipped.
            </p>
          ) : null}
          {absentRequired.length > 0 ? (
            <p className={styles.warning}>
              These required fields are absent from the container:{" "}
              {absentRequired.join(", ")}. Records missing them will be skipped.
            </p>
          ) : null}
          {previewWarnings.length > 0 ? (
            <details className={styles.issues}>
              <summary>Warnings ({previewWarnings.length})</summary>
              <ul>
                {previewWarnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </details>
          ) : null}
          {previewErrors.length > 0 ? (
            <details className={styles.issues} open>
              <summary>
                Records that will be skipped ({previewErrors.length})
              </summary>
              <ul>
                {previewErrors.map((item) => (
                  <li key={`${item.record}-${item.code}`}>
                    Record {item.record}: {item.message}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {previewSamples.length > 0 ? (
            <div className={styles.previewWrap}>
              <table className={styles.preview}>
                <thead>
                  <tr>
                    <th>Record</th>
                    <th>First field</th>
                  </tr>
                </thead>
                <tbody>
                  {previewSamples.map((sample) => (
                    <tr key={sample.record}>
                      <td>{sample.record}</td>
                      <td>
                        {truncateText(
                          sample.fields.front ??
                            Object.values(sample.fields)[0] ??
                            "",
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}

      <section className={styles.block}>
        <h2>Import options</h2>
        <div className={styles.row}>
          <label>
            Note type
            <select
              data-testid="fszc-note-type-select"
              value={noteTypeKey}
              onChange={(event) => setNoteTypeKey(event.target.value)}
            >
              {multipleChoice.map((type) => (
                <option key={type.key} value={type.key}>
                  {type.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Deck
            <select
              data-testid="fszc-deck-select"
              value={deckId}
              onChange={(event) => setDeckId(event.target.value)}
            >
              {decks.map((deck) => (
                <option key={deck.deck_id} value={deck.deck_id}>
                  {deckPathLabel(deck, deckById)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Existing notes
            <select
              data-testid="fszc-existing-notes"
              value={existingNotes}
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
              data-testid="fszc-match-scope"
              value={matchScope}
              onChange={(event) =>
                setMatchScope(event.target.value as MatchScope)
              }
            >
              <option value="notetype">Note type</option>
              <option value="notetype_and_deck">Note type and deck</option>
            </select>
          </label>
        </div>
        <div className={styles.row}>
          <label>
            Tag all notes
            <input
              data-testid="fszc-tag-all"
              placeholder="uworld; imported"
              value={tagAll}
              onChange={(event) => setTagAll(event.target.value)}
            />
          </label>
          <label>
            Default priority
            <input
              data-testid="fszc-default-priority"
              max={5}
              min={1}
              type="number"
              value={defaultPriority}
              onChange={(event) => setDefaultPriority(event.target.value)}
            />
          </label>
          <label>
            Default retention
            <input
              data-testid="fszc-default-retention"
              placeholder="0.90 or 90%"
              value={defaultRetention}
              onChange={(event) => setDefaultRetention(event.target.value)}
            />
          </label>
        </div>
        {hasSourceField ? (
          <>
            <div className={styles.row}>
              <label>
                Source
                <input
                  data-testid="fszc-source"
                  list="fszc-source-options"
                  maxLength={MAX_SOURCE_LENGTH}
                  placeholder="UWorld Step 1"
                  value={source}
                  onChange={(event) => {
                    setSource(event.target.value);
                    sourceTouchedRef.current = true;
                  }}
                />
                <datalist id="fszc-source-options">
                  {sourceOptions.map((option) => (
                    <option key={option} value={option} />
                  ))}
                </datalist>
              </label>
              <label className={styles.checkboxLabel}>
                <input
                  data-testid="fszc-replace-source"
                  type="checkbox"
                  checked={replaceSource}
                  onChange={(event) => setReplaceSource(event.target.checked)}
                />
                Replace existing source values
              </label>
            </div>
            <p className={styles.hint}>
              Fills empty source fields only; a value already in a record or
              note wins. Leave it empty to import without a source.
            </p>
            {preview &&
            (preview.records_without_source ?? 0) > 0 &&
            !source.trim() ? (
              <div
                className={styles.warning}
                data-testid="fszc-source-warning"
              >
                <p>
                  {preview.records_without_source} record
                  {preview.records_without_source === 1 ? " has" : "s have"} no
                  source. Enter one above, or tag this import to find them
                  later.
                </p>
                <button
                  className={styles.ghost}
                  data-testid="fszc-use-batch-tag"
                  type="button"
                  onClick={appendBatchTag}
                >
                  Use batch tag {batchTag}
                </button>
              </div>
            ) : null}
          </>
        ) : null}
        <div className={styles.actions}>
          <button
            className={styles.primary}
            data-testid="fszc-import"
            disabled={busy || inspecting || !importable}
            type="button"
            onClick={() => void importContainers()}
          >
            {busy
              ? "Importing…"
              : orderedFiles.length === 0
                ? "Import containers"
                : selection?.kind === "set"
                  ? `Import set (${orderedFiles.length} part${
                      orderedFiles.length === 1 ? "" : "s"
                    })`
                  : `Import ${orderedFiles.length} container${
                      orderedFiles.length === 1 ? "" : "s"
                    }`}
          </button>
          {progressView && importProgress ? (
            <div
              className={styles.importProgress}
              data-testid="fszc-progress"
            >
              <div className={styles.progressTop}>
                <span className={styles.progressTitle}>
                  {progressView.title}
                </span>
                <span className={styles.progressMeta}>
                  {partLabel ? <span>{partLabel}</span> : null}
                  {canCancel ? (
                    <button
                      className={styles.progressCancel}
                      data-testid="fszc-cancel"
                      disabled={importProgress.cancelling}
                      type="button"
                      onClick={() => void cancelImport()}
                    >
                      {importProgress.cancelling
                        ? "Cancelling…"
                        : "Cancel"}
                    </button>
                  ) : null}
                </span>
              </div>
              <div className={styles.progressRow}>
                <div
                  className={`${styles.progressTrack}${
                    progressView.indeterminate
                      ? ` ${styles.progressIndeterminate}`
                      : ""
                  }`}
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={Math.max(
                    importProgress.overallTotal,
                    overallProcessed(importProgress),
                  )}
                  aria-valuenow={overallProcessed(importProgress)}
                  aria-valuetext={`${progressView.count}, ${
                    progressView.percent ?? 0
                  } percent`}
                  data-testid="fszc-progress-bar"
                >
                  <span
                    className={`${styles.progressFill} ${toneClass}`}
                    style={{
                      width: progressView.indeterminate
                        ? "35%"
                        : `${progressView.percent ?? 0}%`,
                    }}
                  />
                </div>
                <span
                  className={`${styles.progressPercent} ${toneClass}`}
                  data-testid="fszc-progress-percent"
                >
                  {progressView.percent === null
                    ? "—"
                    : `${progressView.percent}%`}
                </span>
              </div>
              <div className={styles.progressFoot}>
                <span
                  className={styles.progressCount}
                  data-testid="fszc-progress-count"
                >
                  {progressView.count}
                </span>
                {progressView.ticker ? (
                  <span
                    className={styles.progressTicker}
                    title={progressView.ticker}
                  >
                    {progressView.ticker}
                  </span>
                ) : null}
                {progressRate ? (
                  <span className={styles.progressRate}>
                    {Math.round(progressRate.perSecond)} rec/s
                    {progressRate.remainingSeconds === null
                      ? ""
                      : ` · ${formatEta(
                          progressRate.remainingSeconds,
                        )} left`}
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
        {importErrors.length > 0 ? (
          <div
            className={styles.error}
            data-testid="fszc-import-errors"
            role="alert"
          >
            {importErrors.map((message) => (
              <p key={message}>{message}</p>
            ))}
          </div>
        ) : null}
      </section>

      {report ? (
        <section className={styles.block} data-testid="fszc-report">
          <h2>Import result</h2>
          {report.cancelled ? (
            <p className={styles.warning} data-testid="fszc-cancelled">
              Import cancelled. Notes already committed remain in the
              library; records after the cancellation point were not
              processed.
            </p>
          ) : null}
          <p className={styles.message}>
            {report.added ?? 0} added, {report.updated ?? 0} updated,{" "}
            {report.unchanged ?? 0} unchanged, {report.ignored ?? 0} ignored,{" "}
            {report.skipped ?? 0} skipped across {report.total_rows ?? 0}{" "}
            record{(report.total_rows ?? 0) === 1 ? "" : "s"}.
          </p>
          <p className={styles.hint}>
            Media: {report.counts?.media_imported ?? 0} added,{" "}
            {report.counts?.media_reused ?? 0} reused,{" "}
            {report.counts?.media_restored ?? 0} restored,{" "}
            {report.counts?.media_invalid ?? 0} unusable.
          </p>
          <p className={styles.hint} data-testid="fszc-source-report">
            Source: {report.counts?.source_filled ?? 0} filled,{" "}
            {report.counts?.source_replaced ?? 0} replaced,{" "}
            {report.counts?.source_kept ?? 0} kept,{" "}
            {report.counts?.source_missing ?? 0} missing.
          </p>
          {errors.length > 0 ? (
            <details className={styles.issues} open>
              <summary>Errors ({report.errors_total ?? errors.length})</summary>
              <ul>
                {errors.map((item, index) => (
                  <li key={`${item.row ?? "x"}-${item.code}-${index}`}>
                    {item.row ? `Record ${item.row}: ` : ""}
                    {item.message}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {warnings.length > 0 ? (
            <details className={styles.issues}>
              <summary>Warnings ({warnings.length})</summary>
              <ul>
                {warnings.map((item, index) => (
                  <li key={`${item.code}-${index}`}>{item.message}</li>
                ))}
              </ul>
            </details>
          ) : null}
          <div className={styles.actions}>
            <button
              className={styles.ghost}
              data-testid="fszc-review-imported"
              type="button"
              onClick={() => events.emit("review.requested", {})}
            >
              Review imported cards
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
