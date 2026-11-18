import type {
  FszImportOptions,
  FszInspectOut,
  ImportReport,
} from "@fsrs-cards/api-client";
import { useEffect, useRef, useState } from "react";

import { useServices } from "../../shell/PanelServicesContext";
import { ArchiveProgressBar } from "./ArchiveProgressBar";
import {
  importProgressId,
  startProgressPolling,
  type FszcProgressState,
} from "./fszcProgress";
import { splitTags } from "./importMapping";
import styles from "./TransferPanel.module.css";

export function FullCollectionImport() {
  const { client, events } = useServices();
  const [file, setFile] = useState<File | null>(null);
  const [inspection, setInspection] = useState<FszInspectOut | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [mode, setMode] = useState<"auto" | "restore" | "merge">("auto");
  const [existingNotes, setExistingNotes] = useState<
    "update" | "ignore" | "duplicate"
  >("update");
  const [matchScope, setMatchScope] = useState<"notetype" | "notetype_and_deck">(
    "notetype",
  );
  const [tagAll, setTagAll] = useState("");
  const [tagUpdated, setTagUpdated] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [progress, setProgress] = useState<FszcProgressState | null>(null);
  const progressIdRef = useRef<string | null>(null);
  const stopPollingRef = useRef<(() => void) | null>(null);

  useEffect(
    () => () => {
      stopPollingRef.current?.();
    },
    [],
  );

  async function chooseFile(next: File | null) {
    setFile(next);
    setInspection(null);
    setInspectError(null);
    setReport(null);
    setError(null);
    if (next === null) {
      return;
    }
    setInspecting(true);
    try {
      setInspection(await client.inspectFsz(next));
    } catch (caught) {
      setInspectError(
        caught instanceof Error
          ? caught.message
          : "Could not read the archive.",
      );
    } finally {
      setInspecting(false);
    }
  }

  async function runImport() {
    if (file === null || busy) {
      return;
    }
    setBusy(true);
    setError(null);
    setReport(null);
    const progressId = importProgressId();
    progressIdRef.current = progressId;
    setProgress({
      partIndex: 0,
      partCount: 1,
      baseProcessed: 0,
      overallTotal: 0,
      snapshot: null,
      cancelling: false,
      failure: null,
    });
    stopPollingRef.current = startProgressPolling(
      (id) => client.getFszImportProgress(id),
      progressId,
      (snapshot) => {
        setProgress((current) =>
          current === null
            ? current
            : {
                ...current,
                snapshot,
                overallTotal:
                  snapshot.total > 0 ? snapshot.total : current.overallTotal,
              },
        );
      },
    );
    const options: FszImportOptions = {
      mode,
      existing_notes: existingNotes,
      match_scope: matchScope,
      tag_all: splitTags(tagAll),
      tag_updated: splitTags(tagUpdated),
    };
    try {
      const result = await client.importFsz(file, options, progressId);
      setReport(result);
      const total = Math.max(
        result.total_rows,
        result.added + result.updated + result.unchanged + result.skipped,
      );
      setProgress((current) =>
        current === null
          ? current
          : {
              ...current,
              overallTotal: total,
              snapshot: {
                phase: result.cancelled ? "cancelled" : "done",
                processed: total,
                total,
                done: true,
                cancelled: result.cancelled,
                current: null,
                message: null,
              },
            },
      );
      if (result.added + result.updated > 0) {
        events.emit("library.changed", {
          imported: result.added + result.updated,
        });
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not import the archive.",
      );
    } finally {
      stopPollingRef.current?.();
      stopPollingRef.current = null;
      progressIdRef.current = null;
      setBusy(false);
    }
  }

  async function cancel() {
    setProgress((current) =>
      current === null ? current : { ...current, cancelling: true },
    );
    const progressId = progressIdRef.current;
    if (progressId !== null) {
      try {
        await client.cancelFszImport(progressId);
      } catch {
        // The request already ended.
      }
    }
  }

  return (
    <section className={styles.block} data-testid="fsz-import">
      <h2>Full collection (.fsz)</h2>
      <p className={styles.hint}>
        Restore a full archive into an empty library, or merge its content into
        this one. Merge adds active notes with fresh cards and ignores
        scheduling, history, presets, settings, and soft-deleted items.
      </p>
      <div className={styles.actions}>
        <label className={styles.fileLabel}>
          Choose .fsz
          <input
            accept=".fsz,.zip,application/zip,application/x-zip-compressed"
            data-testid="fsz-file-input"
            disabled={busy || inspecting}
            onChange={(event) => {
              const next = event.target.files?.[0] ?? null;
              event.target.value = "";
              void chooseFile(next);
            }}
            type="file"
          />
        </label>
        {file ? <span className={styles.hint}>{file.name}</span> : null}
      </div>
      {inspecting ? <p className={styles.hint}>Reading the archive…</p> : null}
      {inspectError ? (
        <p className={styles.error} role="alert">
          {inspectError}
        </p>
      ) : null}
      {inspection ? (
        <>
          <div className={styles.summary} data-testid="fsz-summary">
            <p>
              {inspection.mode === "fresh" ? "Fresh copy" : "Full collection"} ·
              schema {inspection.schema_version} ·{" "}
              {inspection.counts?.notes ?? 0} notes ·{" "}
              {inspection.counts?.cards ?? 0} cards ·{" "}
              {inspection.counts?.review_logs ?? 0} review logs
            </p>
            <p>
              {inspection.media_count} media files
              {inspection.media_included ? "" : " (bytes excluded)"} ·{" "}
              {inspection.can_restore
                ? "This library is empty, so Restore is available."
                : "This library already has content; use Merge."}
            </p>
            {(inspection.warnings ?? []).length > 0 ? (
              <ul className={styles.hint}>
                {(inspection.warnings ?? []).map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            ) : null}
          </div>
          <div className={styles.row}>
            <label>
              Import mode
              <select
                data-testid="fsz-import-mode"
                value={mode}
                onChange={(event) =>
                  setMode(event.target.value as "auto" | "restore" | "merge")
                }
              >
                <option value="auto">Auto (restore if empty)</option>
                <option value="restore">Restore into an empty library</option>
                <option value="merge">Merge content</option>
              </select>
            </label>
            <label>
              Existing notes
              <select
                value={existingNotes}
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
              Match by
              <select
                value={matchScope}
                onChange={(event) =>
                  setMatchScope(
                    event.target.value as "notetype" | "notetype_and_deck",
                  )
                }
              >
                <option value="notetype">Note type</option>
                <option value="notetype_and_deck">Note type and deck</option>
              </select>
            </label>
          </div>
          <div className={styles.row}>
            <label>
              Tag every imported note
              <input
                value={tagAll}
                onChange={(event) => setTagAll(event.target.value)}
                placeholder="tag1; tag2"
              />
            </label>
            <label>
              Tag updated notes
              <input
                value={tagUpdated}
                onChange={(event) => setTagUpdated(event.target.value)}
                placeholder="tag1; tag2"
              />
            </label>
          </div>
          <div className={styles.actions}>
            <button
              className={styles.primary}
              type="button"
              data-testid="fsz-import-button"
              disabled={busy}
              onClick={() => void runImport()}
            >
              {busy ? "Importing…" : "Import .fsz"}
            </button>
          </div>
        </>
      ) : null}
      {progress ? (
        <ArchiveProgressBar state={progress} kind="import" onCancel={() => void cancel()} />
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {report ? (
        <div className={styles.summary} data-testid="fsz-report">
          <p>
            {report.mode === "restore" ? "Restored" : "Merged"} ·{" "}
            {report.added} added · {report.updated} updated · {report.skipped}{" "}
            skipped
          </p>
          {(report.warnings ?? []).length > 0 ? (
            <ul className={styles.hint}>
              {(report.warnings ?? []).slice(0, 10).map((issue, index) => (
                <li key={`warning-${index}`}>{issue.message}</li>
              ))}
            </ul>
          ) : null}
          {(report.errors ?? []).length > 0 ? (
            <ul className={styles.error}>
              {(report.errors ?? []).slice(0, 10).map((issue, index) => (
                <li key={`${issue.code}-${index}`}>
                  {issue.field ? `${issue.field}: ` : ""}
                  {issue.message}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
