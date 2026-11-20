import { useEffect, useState } from "react";

import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import { useSemanticIndex } from "../../shell/SemanticIndexProvider";
import styles from "./SemanticIndexDialog.module.css";

function percent(indexed: number, total: number): number {
  return total > 0 ? Math.round((indexed / total) * 100) : 0;
}

function pauseLabel(
  reason: ReturnType<typeof useSemanticIndex>["state"]["pauseReason"],
): string {
  switch (reason) {
    case "session":
      return "Paused while a review is active.";
    case "activity":
      return "Paused because you are using the app.";
    case "budget":
      return "Paused at the end of this indexing window. Continue to keep going.";
    case "hidden":
      return "Paused while this window is in the background.";
    case "busy":
      return "Another window is indexing this library.";
    default:
      return "Paused.";
  }
}

/** Browser-owned surface for manual builds, progress, and rebuilds. */
export function SemanticIndexDialog() {
  const { state, refresh, startManual, stop, rebuild, closeDialog } =
    useSemanticIndex();
  const { events } = useServices();
  const [confirmRebuild, setConfirmRebuild] = useState(false);

  useEffect(() => {
    if (!state.dialogOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && state.phase !== "running") {
        event.stopPropagation();
        closeDialog();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeDialog, state.dialogOpen, state.phase]);

  if (!state.dialogOpen) {
    return null;
  }

  const counts = state.counts;
  const running = state.phase === "running";
  const coverage = percent(counts.indexed, counts.total);
  const stale = counts.stale;

  return (
    <div
      className={styles.backdrop}
      data-testid="semantic-index-dialog"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget && !running) {
          closeDialog();
        }
      }}
    >
      <section
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Semantic index"
      >
        <header className={styles.header}>
          <h2 className={styles.title}>Semantic index</h2>
          <HelpButton
            topic="browse"
            subject="semantic index"
            hint="Search by meaning uses a local index of your notes. It updates in the background while the app is idle, pauses for reviews, and never leaves this device."
          />
        </header>

        {!counts.available ? (
          <p className={styles.notice}>
            Semantic retrieval is off. Download the local embedding model with{" "}
            <code>scripts/download_embedding_model.py</code> (or place it beside
            this library under{" "}
            <code>models/paraphrase-multilingual-MiniLM-L12-v2</code>), then
            restart the backend.
          </p>
        ) : (
          <>
            <dl className={styles.counts}>
              <div>
                <dt>Indexed</dt>
                <dd>
                  {counts.indexed.toLocaleString()} /{" "}
                  {counts.total.toLocaleString()} ({coverage}%)
                </dd>
              </div>
              <div>
                <dt>Waiting</dt>
                <dd>{stale.toLocaleString()}</dd>
              </div>
              <div>
                <dt>Model</dt>
                <dd className={styles.model}>{counts.modelId ?? "—"}</dd>
              </div>
            </dl>

            {running ? (
              <progress
                className={styles.progress}
                max={Math.max(1, counts.total)}
                value={counts.indexed}
                aria-label="Semantic index progress"
              />
            ) : null}

            {state.buildReason === "model" ? (
              <p className={styles.warning}>
                The embedding model changed. The index needs to be rebuilt
                before semantic search covers the library again.
              </p>
            ) : null}
            {state.buildReason === "backlog" ? (
              <p className={styles.warning}>
                {stale.toLocaleString()} notes are waiting. A full build takes
                about {state.estimateMinutes} minute
                {state.estimateMinutes === 1 ? "" : "s"} and can be stopped.
              </p>
            ) : null}
            {state.phase === "paused" ? (
              <p className={styles.notice}>
                {pauseLabel(state.pauseReason)}
              </p>
            ) : null}
            {state.phase === "blocked" ? (
              <p className={styles.notice}>
                Another window is indexing this library.
              </p>
            ) : null}
            {state.error ? (
              <p className={styles.error} role="alert">
                {state.error}
              </p>
            ) : null}
            {!running &&
            stale === 0 &&
            state.phase !== "error" &&
            state.phase !== "pendingBuild" ? (
              <p className={styles.notice}>The index is up to date.</p>
            ) : null}
          </>
        )}

        <footer className={styles.actions}>
          {counts.available ? (
            running ? (
              <button
                type="button"
                className={styles.primary}
                data-testid="semantic-index-stop"
                onClick={stop}
              >
                Stop
              </button>
            ) : (
              <button
                type="button"
                className={styles.primary}
                data-testid="semantic-index-build"
                onClick={() => void startManual()}
              >
                {state.buildReason === null && stale > 0
                  ? "Continue"
                  : "Build now"}
              </button>
            )
          ) : null}
          {counts.available ? (
            <button
              type="button"
              className={styles.secondary}
              disabled={running}
              onClick={() => void refresh()}
            >
              Refresh
            </button>
          ) : null}
          {counts.available && !running ? (
            confirmRebuild ? (
              <>
                <button
                  type="button"
                  className={styles.danger}
                  data-testid="semantic-index-rebuild-confirm"
                  onClick={() => {
                    setConfirmRebuild(false);
                    void rebuild();
                  }}
                >
                  Rebuild the index
                </button>
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() => setConfirmRebuild(false)}
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                className={styles.secondary}
                data-testid="semantic-index-rebuild"
                onClick={() => setConfirmRebuild(true)}
              >
                Rebuild…
              </button>
            )
          ) : null}
          {!counts.available ? (
            <button
              type="button"
              className={styles.secondary}
              onClick={() => {
                closeDialog();
                events.emit("pane.openRequested", { type: "settings" });
                events.emit("settings.categoryRequested", {
                  category: "review",
                });
              }}
            >
              Open Settings
            </button>
          ) : null}
          <span className={styles.spacer} />
          <button
            type="button"
            className={styles.secondary}
            disabled={running}
            onClick={closeDialog}
          >
            Close
          </button>
        </footer>
      </section>
    </div>
  );
}
