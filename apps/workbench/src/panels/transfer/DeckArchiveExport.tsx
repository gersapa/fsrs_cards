import type { DeckOut, FszExportMode } from "@fsrs-cards/api-client";
import { useEffect, useRef, useState } from "react";

import { deckPathLabel } from "../../shell/deckPath";
import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import {
  pickSaveTarget,
  saveResponseToFile,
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
import { safeFileBase } from "./exportScopes";
import styles from "./TransferPanel.module.css";

interface DeckArchiveExportProps {
  decks: DeckOut[];
  defaultDeckId: string;
}

function suggestedName(deckPath: string): string {
  const base = safeFileBase(deckPath) || "deck";
  const stamp = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  return `${base}-${stamp}.fszd`;
}

export function DeckArchiveExport({
  decks,
  defaultDeckId,
}: DeckArchiveExportProps) {
  const { client } = useServices();
  const deckById = new Map(decks.map((deck) => [deck.deck_id, deck]));
  const [deckId, setDeckId] = useState(
    defaultDeckId || decks[0]?.deck_id || "",
  );
  const [includeSubdecks, setIncludeSubdecks] = useState(true);
  const [mode, setMode] = useState<FszExportMode>("full");
  const [includeMedia, setIncludeMedia] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [progress, setProgress] = useState<FszcProgressState | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const progressIdRef = useRef<string | null>(null);
  const stopPollingRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!deckId && decks[0]) {
      setDeckId(defaultDeckId || decks[0].deck_id);
    }
  }, [deckId, defaultDeckId, decks]);

  const lastDefaultDeckId = useRef(defaultDeckId);
  useEffect(() => {
    if (defaultDeckId !== lastDefaultDeckId.current) {
      lastDefaultDeckId.current = defaultDeckId;
      if (defaultDeckId) {
        setDeckId(defaultDeckId);
      }
    }
  }, [defaultDeckId]);

  useEffect(
    () => () => {
      controllerRef.current?.abort();
      stopPollingRef.current?.();
      if (progressIdRef.current) {
        void client.cancelFszdExport(progressIdRef.current).catch(() => {});
      }
    },
    [client],
  );

  async function runExport() {
    if (busy) {
      return;
    }
    const deck = decks.find((entry) => entry.deck_id === deckId);
    if (!deck) {
      setError("Choose a deck to export.");
      return;
    }
    const name = suggestedName(deckPathLabel(deck, deckById));
    let target: SaveTarget;
    try {
      target = await pickSaveTarget(name, {
        mime: "application/zip",
        description: "FSRS Cards deck archive",
        extension: "fszd",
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
      (id) => client.getFszdProgress(id),
      progressId,
      (snapshot) => {
        samples.push({ at: Date.now(), processed: snapshot.processed });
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
    try {
      const response = await client.exportFszd(
        {
          scope: {
            kind: "deck",
            deck_id: deckId,
            include_subdecks: includeSubdecks,
          },
          mode,
          includeMedia,
          progressId,
        },
        controller.signal,
      );
      const disposition = response.headers.get("content-disposition") ?? "";
      const filename =
        /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? name;
      const saved =
        target.handle !== null
          ? await writeResponseToTarget(target.handle, response).then(() => ({
              saved: true,
              fileName: target.handle?.name || name,
            }))
          : await saveResponseToFile(response, filename, {
              mime: "application/zip",
              description: "FSRS Cards deck archive",
              extension: "fszd",
            });
      stopPollingRef.current?.();
      stopPollingRef.current = null;
      return saved.saved
        ? setResult(`Saved ${saved.fileName}.`)
        : setResult("Export cancelled.");
    } catch (caught) {
      stopPollingRef.current?.();
      stopPollingRef.current = null;
      setError(
        caught instanceof Error ? caught.message : "Export failed.",
      );
    } finally {
      progressIdRef.current = null;
      controllerRef.current = null;
      setBusy(false);
    }
  }

  async function cancel() {
    controllerRef.current?.abort();
    const progressId = progressIdRef.current;
    if (progressId) {
      try {
        await client.cancelFszdExport(progressId);
      } catch {
        // Cancellation is best-effort.
      }
    }
    setProgress((current) =>
      current === null ? current : { ...current, cancelling: true },
    );
  }

  return (
    <section className={styles.block} data-testid="deck-archive-export">
      <h2>
        Deck archive (.fszd){" "}
        <HelpButton
          topic="transfer"
          hint="Export a deck or deck + subdecks with note types, scheduling, review history, and referenced media. Fresh strips repetition data for sharing."
          subject="Deck archive export"
        />
      </h2>
      <div className={styles.row}>
        <label>
          Deck
          <select
            data-testid="fszd-export-deck"
            value={deckId}
            onChange={(event) => setDeckId(event.target.value)}
          >
            <option value="">Choose a deck</option>
            {decks.map((deck) => (
              <option key={deck.deck_id} value={deck.deck_id}>
                {deckPathLabel(deck, deckById)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Mode
          <select
            data-testid="fszd-export-mode"
            value={mode}
            onChange={(event) =>
              setMode(event.target.value as FszExportMode)
            }
          >
            <option value="full">Full collection data</option>
            <option value="fresh">Fresh (strip repetition data)</option>
          </select>
        </label>
        <label className={styles.checkboxLabel}>
          <input
            type="checkbox"
            data-testid="fszd-export-subdecks"
            checked={includeSubdecks}
            onChange={(event) => setIncludeSubdecks(event.target.checked)}
          />
          Include subdecks
        </label>
        <label className={styles.checkboxLabel}>
          <input
            type="checkbox"
            data-testid="fszd-export-media"
            checked={includeMedia}
            onChange={(event) => setIncludeMedia(event.target.checked)}
          />
          Include referenced media
        </label>
      </div>
      <div className={styles.actions}>
        <button
          className={styles.primary}
          type="button"
          data-testid="fszd-export-button"
          disabled={busy || !deckId}
          onClick={() => void runExport()}
        >
          Export deck archive
        </button>
      </div>
      {progress ? (
        <ArchiveProgressBar state={progress} kind="export" onCancel={cancel} />
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {result ? <p className={styles.message}>{result}</p> : null}
      <p className={styles.hint}>
        The archive is unencrypted and is a transfer file, not a backup. Full
        mode keeps repetition information; Fresh makes every card new.
      </p>
    </section>
  );
}
