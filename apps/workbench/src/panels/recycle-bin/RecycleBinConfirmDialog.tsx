import { useRef } from "react";
import { createPortal } from "react-dom";

import { portalTargetOf } from "../../shell/portalTarget";
import { useFocusTrap } from "../../shell/useFocusTrap";
import styles from "./RecycleBinPanel.module.css";

export interface RecycleBinConfirmation {
  title: string;
  message: string;
  confirmLabel: string;
}

export function RecycleBinConfirmDialog({
  confirmation,
  busy,
  danger = true,
  testIdPrefix,
  container,
  onCancel,
  onConfirm,
}: {
  confirmation: RecycleBinConfirmation;
  busy: boolean;
  danger?: boolean;
  testIdPrefix: string;
  container?: Element | null;
  onCancel(): void;
  onConfirm(): void;
}) {
  const titleId = `${testIdPrefix}-title`;
  const messageId = `${testIdPrefix}-message`;
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, busy ? undefined : onCancel, {
    arrowNavigation: true,
  });
  return createPortal(
    <div
      className={styles.dialogBackdrop}
      data-testid={`${testIdPrefix}-dialog`}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
      >
        <h2 id={titleId} className={styles.dialogTitle}>
          {confirmation.title}
        </h2>
        <p id={messageId} className={styles.dialogMessage}>
          {confirmation.message}
        </p>
        <div className={styles.dialogActions}>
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
            className={danger ? styles.dangerButton : styles.primaryButton}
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
