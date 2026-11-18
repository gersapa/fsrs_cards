import {
  buildProgressView,
  overallProcessed,
  type FszcProgressState,
} from "./fszcProgress";
import styles from "./TransferPanel.module.css";

export interface ArchiveProgressBarProps {
  state: FszcProgressState;
  kind: "import" | "export";
  onCancel(): void;
}

export function ArchiveProgressBar({
  state,
  kind,
  onCancel,
}: ArchiveProgressBarProps) {
  const view = buildProgressView(state, kind);
  const processed = overallProcessed(state);
  const total = Math.max(state.overallTotal, processed);
  const canCancel = view.tone === "active" && !state.cancelling;
  const toneClass =
    view.tone === "success"
      ? styles.progressSuccess
      : view.tone === "warning"
        ? styles.progressWarning
        : view.tone === "danger"
          ? styles.progressDanger
          : styles.progressActive;

  return (
    <div className={styles.importProgress} data-testid="fsz-progress">
      <div className={styles.progressTop}>
        <span className={styles.progressTitle}>{view.title}</span>
        <span className={styles.progressMeta}>
          <span>{view.count}</span>
          {canCancel ? (
            <button
              className={styles.progressCancel}
              data-testid="fsz-cancel"
              type="button"
              onClick={onCancel}
            >
              {state.cancelling ? "Cancelling…" : "Cancel"}
            </button>
          ) : null}
        </span>
      </div>
      <div className={styles.progressRow}>
        <div
          className={`${styles.progressTrack}${
            view.indeterminate ? ` ${styles.progressIndeterminate}` : ""
          }`}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={processed}
          aria-valuetext={`${view.count}, ${view.percent ?? 0} percent`}
          data-testid="fsz-progress-bar"
        >
          <span
            className={`${styles.progressFill} ${toneClass}`}
            style={{ width: view.indeterminate ? "35%" : `${view.percent ?? 0}%` }}
          />
        </div>
        <span className={styles.progressPercent}>
          {view.indeterminate ? "" : `${view.percent ?? 0}%`}
        </span>
      </div>
      {view.ticker ? (
        <p className={styles.progressTicker}>{view.ticker}</p>
      ) : null}
    </div>
  );
}
