import { createPortal } from "react-dom";

import { portalTargetOf } from "./portalTarget";
import styles from "./ConfirmDialog.module.css";

export interface Confirmation {
  title: string;
  message: string;
  confirmLabel: string;
}

/** In-panel confirmation; native browser modals are unreliable in the desktop shell. */
export function ConfirmDialog({
  confirmation,
  busy,
  danger = false,
  testIdPrefix,
  container,
  onCancel,
  onConfirm,
}: {
  confirmation: Confirmation;
  busy: boolean;
  danger?: boolean;
  testIdPrefix: string;
  container?: Element | null;
  onCancel(): void;
  onConfirm(): void;
}) {
  const titleId = `${testIdPrefix}-title`;
  const messageId = `${testIdPrefix}-message`;
  return createPortal(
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
        <h2 id={titleId} className={styles.title}>
          {confirmation.title}
        </h2>
        <p id={messageId} className={styles.message}>
          {confirmation.message}
        </p>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.button}
            data-testid={`${testIdPrefix}-cancel`}
            disabled={busy}
            onClick={onCancel}
            autoFocus
          >
            Cancel
          </button>
          <button
            type="button"
            className={danger ? styles.danger : styles.primary}
            data-testid={`${testIdPrefix}-confirm`}
            disabled={busy}
            onClick={onConfirm}
          >
            {confirmation.confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    portalTargetOf(container ?? null),
  );
}
