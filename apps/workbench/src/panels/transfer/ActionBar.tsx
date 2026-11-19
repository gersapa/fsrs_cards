import type { ReactNode } from "react";

import styles from "./TransferPanel.module.css";

interface ActionBarProps {
  blockedReason: string | null;
  busy: boolean;
  onImport(): void;
  importLabel?: string;
  status?: string | null;
  progress?: ReactNode;
  notice?: string | null;
}

/**
 * The sticky import action. Import stays enabled unless a blocking reason is
 * known; the reason is always visible so the user knows what to fix.
 */
export function ActionBar({
  blockedReason,
  busy,
  onImport,
  importLabel,
  status,
  progress,
  notice,
}: ActionBarProps) {
  return (
    <div className={styles.actionBar} data-testid="transfer-action-bar">
      <div className={styles.actionBarMain}>
        <button
          className={styles.primary}
          type="button"
          data-testid="import-button"
          onClick={onImport}
          disabled={busy || blockedReason !== null}
        >
          {busy ? "Importing…" : importLabel ?? "Import"}
        </button>
        {blockedReason ? (
          <span className={styles.actionStatus} data-testid="import-blocked">
            {blockedReason}
          </span>
        ) : status ? (
          <span className={styles.actionStatus}>{status}</span>
        ) : null}
      </div>
      {progress ? <div className={styles.actionProgress}>{progress}</div> : null}
      {notice ? (
        <p className={styles.message} data-testid="import-notice">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
