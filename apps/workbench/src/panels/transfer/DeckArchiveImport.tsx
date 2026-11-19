import type { FszImportOptions, ImportReport } from "@fsrs-cards/api-client";
import { useRef, useState, type ChangeEvent } from "react";

import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import { importProgressId, startProgressPolling } from "./fszcProgress";
import { importedNoteCount, mergeImportReports } from "./fszcImport";
import { ArchiveProgressBar } from "./ArchiveProgressBar";
import {
  aggregateFszdInspects,
  detectFszdSelection,
  type FszdAggregate,
  type FszdInspectEntry,
  type FszdSelection,
} from "./fszdSet";
import type { FszcProgressState } from "./fszcProgress";
import { formatFileSize } from "./fszcSet";
import { splitTags } from "./importMapping";
import styles from "./TransferPanel.module.css";

const EMPTY_REPORT: ImportReport = {
  format: "fszd",
  added: 0,
  updated: 0,
  unchanged: 0,
  ignored: 0,
  skipped: 0,
  total_rows: 0,
  counts: {},
  errors: [],
  errors_total: 0,
  errors_truncated: false,
  warnings: [],
  cancelled: false,
  rolled_back: false,
};

interface DeckArchiveImportProps {
  onImported: (count: number) => void;
}

export function DeckArchiveImport({ onImported }: DeckArchiveImportProps) {
  const { client } = useServices();
  const progressIdRef = useRef<string | null>(null);
  const [selection, setSelection] = useState<FszdSelection | null>(null);
  const [inspection, setInspection] = useState<FszdAggregate | null>(null);
  const [mode, setMode] = useState<"auto" | "restore" | "merge">("auto");
  const [existingNotes, setExistingNotes] = useState<
    "update" | "ignore" | "duplicate"
  >("update");
  const [matchScope, setMatchScope] = useState<
    "notetype" | "notetype_and_deck"
  >("notetype");
  const [tagAll, setTagAll] = useState("");
  const [tagUpdated, setTagUpdated] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [partErrors, setPartErrors] = useState<string[]>([]);
  const [progress, setProgress] = useState<FszcProgressState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function chooseFiles(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length === 0) {
      return;
    }
    setReport(null);
    setError(null);
    setNotice(null);
    setPartErrors([]);
    setInspection(null);
    const detected = await detectFszdSelection(picked);
    setSelection(detected);
    if (detected.errors.length > 0) {
      setError(detected.errors.join(" "));
    }
    const files =
      detected.kind === "set" ? detected.parts : detected.files;
    if (files.length === 0) {
      return;
    }
    setBusy(true);
    try {
      const entries: FszdInspectEntry[] = [];
      for (const file of files) {
        try {
          entries.push({
            file,
            preview: await client.inspectFszd(file),
          });
        } catch (caught) {
          entries.push({
            file,
            error:
              caught instanceof Error
                ? caught.message
                : "Could not inspect this part.",
          });
        }
      }
      setInspection(aggregateFszdInspects(entries));
    } finally {
      setBusy(false);
    }
  }

  function optionsForPart(index: number): FszImportOptions {
    return {
      mode: index === 0 ? mode : "merge",
      existing_notes: existingNotes,
      match_scope: matchScope,
      tag_all: splitTags(tagAll),
      tag_updated: splitTags(tagUpdated),
    };
  }

  async function runImport() {
    if (!selection || busy) {
      return;
    }
    if (selection.errors.length > 0) {
      setError(selection.errors.join(" "));
      return;
    }
    const files =
      selection.kind === "set" ? selection.parts : selection.files;
    if (files.length === 0) {
      setError("Choose at least one .fszd archive.");
      return;
    }
    setBusy(true);
    setError(null);
    setReport(null);
    setPartErrors([]);
    setNotice(null);
    let merged: ImportReport = EMPTY_REPORT;
    const errors: string[] = [];
    const totalNotes = inspection?.preview.counts?.notes ?? 0;
    let processed = 0;
    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index]!;
        const progressId = importProgressId();
        progressIdRef.current = progressId;
        setProgress({
          partIndex: index,
          partCount: files.length,
          baseProcessed: processed,
          overallTotal: totalNotes,
          snapshot: null,
          cancelling: false,
          failure: null,
        });
        const stopPolling = startProgressPolling(
          (id) => client.getFszdImportProgress(id),
          progressId,
          (snapshot) => {
            setProgress((current) =>
              current === null
                ? current
                : { ...current, snapshot },
            );
          },
        );
        try {
          const result = await client.importFszd(
            file,
            optionsForPart(index),
            progressId,
          );
          merged = index === 0 ? result : mergeImportReports(merged, result);
          processed += result.total_rows;
          setReport(merged);
          if (result.cancelled) {
            setNotice("Import cancelled.");
            break;
          }
        } catch (caught) {
          errors.push(
            `[${file.name}] ${
              caught instanceof Error
                ? caught.message
                : "Import failed."
            }`,
          );
        } finally {
          stopPolling();
          progressIdRef.current = null;
        }
      }
      setPartErrors(errors);
      if (errors.length > 0) {
        setError(
          `${errors.length} part(s) failed; the successful parts were kept.`,
        );
      }
      if (merged.added + merged.updated > 0) {
        onImported(importedNoteCount(merged));
      }
    } finally {
      setProgress(null);
      setBusy(false);
    }
  }

  async function cancel() {
    setProgress((current) =>
      current === null ? current : { ...current, cancelling: true },
    );
    const progressId = progressIdRef.current;
    if (progressId) {
      try {
        await client.cancelFszdImport(progressId);
      } catch {
        // Cancellation is best-effort.
      }
    }
  }

  const files =
    selection?.kind === "set"
      ? selection.parts
      : selection?.files ?? [];
  const selectionBlocked = (selection?.errors.length ?? 0) > 0;
  const canRestore = inspection?.preview.can_restore ?? false;
  const previewNotes = inspection?.preview.notes_preview ?? [];
  const reportErrors = report?.errors ?? [];
  const reportWarnings = report?.warnings ?? [];

  return (
    <section className={styles.block} data-testid="deck-archive-import">
      <h2>
        Deck archive (.fszd){" "}
        <HelpButton
          topic="transfer"
          hint="Import one .fszd deck archive, several independent parts, or a .fszd-set.json plus its fsNN.fszd parts. Auto restores an empty library and merges otherwise."
          subject="Deck archive import"
        />
      </h2>
      <div className={styles.actions}>
        <label className={styles.fileLabel}>
          Choose deck archive
          <input
            accept=".fszd,.json,application/zip,application/json"
            data-testid="fszd-file-input"
            multiple
            onChange={(event) => void chooseFiles(event)}
            type="file"
          />
        </label>
      </div>
      {busy || inspection ? (
        <p className={styles.hint}>
          {files.length} part{files.length === 1 ? "" : "s"}
          {inspection
            ? ` · ${inspection.preview.counts?.notes ?? 0} notes · ${
                inspection.preview.counts?.cards ?? 0
              } cards · ${inspection.preview.media_count} media (${formatFileSize(
                inspection.preview.media_bytes,
              )})`
            : ""}
        </p>
      ) : null}
      {inspection?.errors.length ? (
        <ul className={styles.issues}>
          {inspection.errors.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      ) : null}
      {previewNotes.length ? (
        <ul className={styles.previewList}>
          {previewNotes.slice(0, 5).map((note, index) => (
            <li key={index}>
              <strong>{note.first_field || "(empty first field)"}</strong>
              {note.deck ? ` · ${note.deck}` : ""}
            </li>
          ))}
        </ul>
      ) : null}
      <div className={styles.row}>
        <label>
          Import mode
          <select
            value={mode}
            data-testid="fszd-import-mode"
            onChange={(event) =>
              setMode(event.target.value as "auto" | "restore" | "merge")
            }
          >
            <option value="auto">Auto (restore when empty)</option>
            <option value="restore" disabled={!canRestore}>
              Restore (empty library only)
            </option>
            <option value="merge">Merge content</option>
          </select>
        </label>
        <label>
          Existing notes
          <select
            value={existingNotes}
            data-testid="fszd-existing-notes"
            onChange={(event) =>
              setExistingNotes(
                event.target.value as "update" | "ignore" | "duplicate",
              )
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
            data-testid="fszd-match-scope"
            onChange={(event) =>
              setMatchScope(
                event.target.value as "notetype" | "notetype_and_deck",
              )
            }
          >
            <option value="notetype">Note Type</option>
            <option value="notetype_and_deck">Note Type and Deck</option>
          </select>
        </label>
        <label>
          Tag all notes
          <input
            value={tagAll}
            placeholder="tag; another"
            onChange={(event) => setTagAll(event.target.value)}
          />
        </label>
        <label>
          Tag updated notes
          <input
            value={tagUpdated}
            placeholder="tag; another"
            onChange={(event) => setTagUpdated(event.target.value)}
          />
        </label>
      </div>
      <div className={styles.actions}>
        <button
          className={styles.primary}
          type="button"
          data-testid="fszd-import-button"
          disabled={busy || files.length === 0 || selectionBlocked}
          onClick={() => void runImport()}
        >
          Import deck archive
        </button>
      </div>
      {progress ? (
        <ArchiveProgressBar state={progress} kind="import" onCancel={cancel} />
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {notice ? <p className={styles.message}>{notice}</p> : null}
      {partErrors.length ? (
        <ul className={styles.issues}>
          {partErrors.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      ) : null}
      {report ? (
        <div className={styles.summary} data-testid="fszd-import-report">
          <p>
            {report.added} added · {report.updated} updated ·{" "}
            {report.unchanged} unchanged · {report.ignored} ignored ·{" "}
            {report.skipped} skipped
          </p>
          {reportErrors.length ? (
            <details open>
              <summary>{reportErrors.length} error(s)</summary>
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
              <summary>{reportWarnings.length} warning(s)</summary>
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
        </div>
      ) : null}
      <p className={styles.hint}>
        Auto restores an empty library and merges otherwise. Restore keeps
        scheduling and history; merge adds content with fresh cards. A set
        restores with its first part and merges the rest.
      </p>
    </section>
  );
}
