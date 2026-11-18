import type { FszExportMode, FszSummary } from "@fsrs-cards/api-client";
import { useEffect, useRef, useState } from "react";

import { useServices } from "../../shell/PanelServicesContext";
import {
  saveResponseToFile,
  pickSaveTarget,
  writeResponseToTarget,
  type SaveTarget,
} from "../../platform/saveStream";
import { ArchiveProgressBar } from "./ArchiveProgressBar";
import {
  importProgressId,
  startProgressPolling,
  type FszcProgressState,
  type ProgressSample,
} from "./fszcProgress";
import { HelpButton } from "../../shell/HelpButton";
import styles from "./TransferPanel.module.css";

export function FullCollectionExport() {
  const { client } = useServices();
  const [mode, setMode] = useState<FszExportMode>("full");
  const [includeMedia, setIncludeMedia] = useState(true);
  const [summary, setSummary] = useState<FszSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [progress, setProgress] = useState<FszcProgressState | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const progressIdRef = useRef<string | null>(null);
  const stopPollingRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    let cancelled = false;
    client
      .fszSummary(mode)
      .then((value) => {
        if (!cancelled) {
          setSummary(value);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSummary(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [client, mode]);

  useEffect(
    () => () => {
      controllerRef.current?.abort();
      stopPollingRef.current?.();
    },
    [],
  );

  async function runExport() {
    if (busy) {
      return;
    }
    const suggestedName =
      mode === "fresh"
        ? "fsrs-cards-fresh.fsz"
        : "fsrs-cards-collection.fsz";
    let target: SaveTarget;
    try {
      target = await pickSaveTarget(suggestedName, {
        mime: "application/zip",
        description: "FSRS Cards collection archive",
        extension: "fsz",
      });
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not choose a file.",
      );
      return;
    }
    if (target.cancelled) {
      setResult("Export cancelled.");
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    const controller = new AbortController();
    controllerRef.current = controller;
    const progressId = importProgressId();
    progressIdRef.current = progressId;
    const samples: ProgressSample[] = [];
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
      (id) => client.getFszProgress(id),
      progressId,
      (snapshot) => {
        samples.push({
          at: Date.now(),
          processed: snapshot.processed,
        });
        setProgress((current) =>
          current === null
            ? current
            : {
                ...current,
                snapshot,
                overallTotal:
                  snapshot.phase === "media" && snapshot.total > 0
                    ? snapshot.total
                    : current.overallTotal,
              },
        );
      },
    );
    try {
      const response = await client.exportFsz(
        { mode, includeMedia, progressId },
        controller.signal,
      );
      const disposition = response.headers.get("content-disposition") ?? "";
      const filename =
        /filename="?([^";]+)"?/.exec(disposition)?.[1] ??
        (mode === "fresh"
          ? "fsrs-cards-fresh.fsz"
          : "fsrs-cards-collection.fsz");
      const saved =
        target.handle !== null
          ? await writeResponseToTarget(target.handle, response, (bytes) => {
              setProgress((current) =>
                current === null
                  ? current
                  : {
                      ...current,
                      snapshot: current.snapshot
                        ? {
                            ...current.snapshot,
                            current: `${bytes} bytes written`,
                          }
                        : current.snapshot,
                    },
              );
            }).then(() => ({
              saved: true,
              fileName: target.handle?.name || suggestedName,
            }))
          : await saveResponseToFile(
              response,
              filename,
              {
                mime: "application/zip",
                description: "FSRS Cards collection archive",
                extension: "fsz",
              },
              (bytes) => {
                setProgress((current) =>
                  current === null
                    ? current
                    : {
                        ...current,
                        snapshot: current.snapshot
                          ? {
                              ...current.snapshot,
                              current: `${bytes} bytes written`,
                            }
                          : current.snapshot,
                      },
                );
              },
            );
      stopPollingRef.current?.();
      stopPollingRef.current = null;
      setProgress((current) =>
        current === null
          ? current
          : {
              ...current,
              snapshot: {
                phase: "done",
                processed: current.overallTotal,
                total: current.overallTotal,
                done: true,
                cancelled: false,
                current: null,
                message: null,
              },
            },
      );
      if (saved.saved) {
        setResult(`Saved ${saved.fileName}.`);
      } else {
        setResult("Export cancelled.");
      }
    } catch (caught) {
      stopPollingRef.current?.();
      stopPollingRef.current = null;
      if (controller.signal.aborted) {
        setResult("Export cancelled.");
      } else {
        setError(
          caught instanceof Error ? caught.message : "Could not export the archive.",
        );
      }
    } finally {
      controllerRef.current = null;
      progressIdRef.current = null;
      setBusy(false);
    }
  }

  async function cancel() {
    setProgress((current) =>
      current === null ? current : { ...current, cancelling: true },
    );
    controllerRef.current?.abort();
    const progressId = progressIdRef.current;
    if (progressId !== null) {
      try {
        await client.cancelFszExport(progressId);
      } catch {
        // The request already ended.
      }
    }
  }

  return (
    <section className={styles.block} data-testid="fsz-export">
      <h2>
        Full collection (.fsz){" "}
        <HelpButton
          topic="transfer"
          hint="A .fsz archive carries notes, note types, decks, tags, scheduling state, history, and referenced media. A fresh copy strips review history and resets presets and settings."
          subject="Full collection export"
        />
      </h2>
      <p className={styles.hint}>
        One portable archive for backup, moving to another install, or handing
        the collection to someone. Full keeps scheduling and history; a fresh
        copy starts the recipient with new cards.
      </p>
      <div className={styles.row}>
        <label>
          Contents
          <select
            data-testid="fsz-export-mode"
            value={mode}
            disabled={busy}
            onChange={(event) => {
              setMode(event.target.value === "fresh" ? "fresh" : "full");
              setResult(null);
            }}
          >
            <option value="full">Full collection</option>
            <option value="fresh">Shareable copy (fresh)</option>
          </select>
        </label>
        <label className={styles.checkboxLabel}>
          <input
            type="checkbox"
            data-testid="fsz-export-media"
            checked={includeMedia}
            disabled={busy}
            onChange={(event) => setIncludeMedia(event.target.checked)}
          />
          Include referenced media
        </label>
      </div>
      {mode === "fresh" ? (
        <p className={styles.notice} data-testid="fsz-fresh-warning">
          A fresh copy removes review history, FSRS state and due dates, flags,
          suspensions, burials, sessions, presentations, plans, assistant
          proposals, groups, priorities, and weight profiles. Presets, FSRS
          parameters and settings return to defaults; cards become new.
        </p>
      ) : null}
      {!includeMedia ? (
        <p className={styles.notice}>
          Media bytes are left out. Notes keep their references and will show a
          missing-media placeholder until the bytes are added separately.
        </p>
      ) : null}
      {summary ? (
        <p className={styles.hint} data-testid="fsz-export-summary">
          {summary.notes} notes · {summary.cards} cards ·{" "}
          {mode === "fresh" ? 0 : summary.review_logs} review logs ·{" "}
          {summary.media} media ({formatBytes(summary.media_bytes)})
        </p>
      ) : null}
      <div className={styles.actions}>
        <button
          className={styles.primary}
          type="button"
          data-testid="fsz-export-button"
          disabled={busy}
          onClick={() => void runExport()}
        >
          {busy ? "Exporting…" : "Export .fsz"}
        </button>
      </div>
      {progress ? (
        <ArchiveProgressBar state={progress} kind="export" onCancel={() => void cancel()} />
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {result ? <p className={styles.hint}>{result}</p> : null}
    </section>
  );
}

function formatBytes(value: number): string {
  if (value <= 0) {
    return "0 B";
  }
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = value;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  return `${size.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}
