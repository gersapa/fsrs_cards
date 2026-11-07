import styles from "./HistoryPanel.module.css";

export interface HistoryConfirmation {
  title: string;
  message: string;
  confirmLabel: string;
}

/**
 * Terminal confirmation for End, Delete, and Purge. Mirrors Browse's in-panel
 * confirm shape so a detached pane can render it and Playwright can drive it
 * without a browser modal.
 */
export function HistoryConfirmDialog({
  confirmation,
  busy,
  danger = true,
  testIdPrefix,
  onCancel,
  onConfirm,
}: {
  confirmation: HistoryConfirmation;
  busy: boolean;
  danger?: boolean;
  testIdPrefix: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const titleId = `${testIdPrefix}-title`;
  const messageId = `${testIdPrefix}-message`;
  return (
    <div
      className={styles.backdrop}
      data-testid={`${testIdPrefix}-dialog`}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onCancel();
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !busy) {
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
      >
        <h2 id={titleId} className={styles.dialogTitle}>
          {confirmation.title}
        </h2>
        <p id={messageId} className={styles.dialogHint}>
          {confirmation.message}
        </p>
        <div className={styles.dialogActions}>
          <button
            type="button"
            className={styles.ghost}
            disabled={busy}
            autoFocus
            data-testid={`${testIdPrefix}-cancel`}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className={danger ? styles.dangerButton : styles.primaryButton}
            disabled={busy}
            data-testid={`${testIdPrefix}-confirm`}
            onClick={onConfirm}
          >
            {confirmation.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
