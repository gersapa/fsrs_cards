import styles from "../TransferPanel.module.css";
import type { ExportFormatId } from "./exportModel";

export interface ExportResultState {
  format: ExportFormatId;
  saved: boolean;
  message: string;
  detail: string | null;
  path?: string;
}

interface ExportResultProps {
  result: ExportResultState;
  busy: boolean;
  onAgain(): void;
  onReveal(path: string): void;
}

/** Result banner after a save attempt: path, counts, and follow-up actions. */
export function ExportResult({
  result,
  busy,
  onAgain,
  onReveal,
}: ExportResultProps) {
  return (
    <div
      className={`${styles.resultBanner}${
        result.saved ? ` ${styles.resultSuccess}` : ""
      }`}
      data-testid="export-result"
      role="status"
    >
      <div>
        <p className={styles.resultTitle}>{result.message}</p>
        {result.detail ? (
          <p className={styles.hint} data-testid="export-result-detail">
            {result.detail}
          </p>
        ) : null}
      </div>
      <div className={styles.resultActions}>
        {result.saved && result.path ? (
          <button
            className={styles.ghost}
            type="button"
            data-testid="export-show-folder"
            onClick={() => onReveal(result.path!)}
          >
            Show in folder
          </button>
        ) : null}
        <button
          className={styles.ghost}
          type="button"
          data-testid="export-again"
          disabled={busy}
          onClick={onAgain}
        >
          Export again
        </button>
      </div>
    </div>
  );
}
