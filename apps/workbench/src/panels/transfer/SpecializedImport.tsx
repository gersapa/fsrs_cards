import type {
  DeckOut,
  FszcInspectOut,
  ImportReport,
  NoteTypeOut,
} from "@fsrs-cards/api-client";
import {
  useEffect,
  useMemo,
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
import { parseRetention, splitTags } from "./importMapping";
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
  const [files, setFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<FszcInspectOut | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [noteTypeKey, setNoteTypeKey] = useState("");
  const [deckId, setDeckId] = useState(defaultDeckId ?? "");
  const [existingNotes, setExistingNotes] =
    useState<ExistingNotes>("update");
  const [matchScope, setMatchScope] =
    useState<MatchScope>("notetype");
  const [tagAll, setTagAll] = useState("");
  const [defaultPriority, setDefaultPriority] = useState("3");
  const [defaultRetention, setDefaultRetention] = useState("");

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

  async function inspect(file: File) {
    setInspecting(true);
    setInspectError(null);
    try {
      const result = await client.inspectFszc(file);
      setPreview(result);
      const candidates = result.note_types ?? [];
      const match =
        candidates.find((type) => type.matches_hint) ?? candidates[0];
      if (!noteTypeKey && match) {
        setNoteTypeKey(match.key);
      }
    } catch (caught) {
      setPreview(null);
      setInspectError(
        errorMessage(caught, "The container could not be read."),
      );
    } finally {
      setInspecting(false);
    }
  }

  async function chooseFiles(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length === 0) {
      return;
    }
    const first = picked[0];
    if (!first) {
      return;
    }
    setFiles(picked);
    setReport(null);
    setError(null);
    setProgress(null);
    await inspect(first);
  }

  async function importContainers() {
    if (files.length === 0) {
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
    const options = {
      note_type: noteTypeKey,
      deck_id: deckId,
      existing_notes: existingNotes,
      match_scope: matchScope,
      tag_all: splitTags(tagAll),
      tag_updated: [] as string[],
      default_priority: Number(defaultPriority) || 3,
      default_retention: parseRetention(defaultRetention),
    };
    setBusy(true);
    setError(null);
    setReport(null);
    setProgress({ done: 0, total: files.length });
    let aggregate: ImportReport | null = null;
    for (const [index, file] of files.entries()) {
      try {
        const result = await client.importFszc(file, options);
        aggregate = mergeImportReports(aggregate, result);
        setReport(aggregate);
      } catch (caught) {
        setError(
          errorMessage(
            caught,
            `Container ${index + 1} could not be imported.`,
          ),
        );
      }
      setProgress({ done: index + 1, total: files.length });
    }
    setBusy(false);
    onImported(importedNoteCount(aggregate));
  }

  const importable = files.length > 0 && noteTypeKey !== "" && deckId !== "";
  const errors = report?.errors ?? [];
  const warnings = report?.warnings ?? [];
  const previewTypes = preview?.note_types ?? [];
  const previewWarnings = preview?.warnings ?? [];
  const previewErrors = preview?.errors ?? [];
  const previewSamples = preview?.samples ?? [];
  const selectedType = multipleChoice.find((type) => type.key === noteTypeKey);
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

  return (
    <div data-testid="fszc-specialized">
      <section className={styles.block}>
        <h2>
          UWorld container{" "}
          <HelpButton
            topic="transfer"
            hint="A .fszc is a ZIP with manifest.json, records/*.json, and the media those records use. Specialized import is one-way."
            subject="Specialized import"
          />
        </h2>
        <p className={styles.hint}>
          Import .fszc containers for the UWorld Multiple Choice note type.
          Images inside the container are added to the Media Library and
          deduplicated by content; the ZIP itself is not kept.
        </p>
        <div className={styles.actions}>
          <label className={styles.fileLabel}>
            Choose containers
            <input
              accept=".fszc,application/zip,application/x-zip-compressed"
              data-testid="fszc-file-input"
              multiple
              onChange={(event) => void chooseFiles(event)}
              type="file"
            />
          </label>
          {files.length > 0 ? (
            <span className={styles.hint} data-testid="fszc-files">
              {files.map((file) => file.name).join(", ")}
            </span>
          ) : null}
        </div>
        {inspecting ? (
          <p className={styles.hint}>Reading the container…</p>
        ) : null}
        {inspectError ? (
          <p className={styles.error} role="alert">
            {inspectError}
          </p>
        ) : null}
      </section>

      {preview ? (
        <section className={styles.block} data-testid="fszc-preview">
          <h2>Preview</h2>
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
              : files.length === 0
                ? "Import containers"
                : `Import ${files.length} container${
                    files.length === 1 ? "" : "s"
                  }`}
          </button>
          {progress ? (
            <span className={styles.hint} data-testid="fszc-progress">
              Importing {Math.min(progress.done + (busy ? 1 : 0), progress.total)} of{" "}
              {progress.total}…
            </span>
          ) : null}
        </div>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
      </section>

      {report ? (
        <section className={styles.block} data-testid="fszc-report">
          <h2>Import result</h2>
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
