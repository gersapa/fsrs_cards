import { useRef } from "react";
import { createPortal } from "react-dom";

import { portalTargetOf } from "../../shell/portalTarget";
import { useFocusTrap } from "../../shell/useFocusTrap";
import styles from "./MediaPanel.module.css";

export interface MediaConfirmation {
  title: string;
  message: string;
  confirmLabel: string;
}

export interface MediaConfirmDialogProps {
  confirmation: MediaConfirmation;
  busy: boolean;
  danger?: boolean;
  testIdPrefix: string;
  container?: Element | null;
  onCancel(): void;
  onConfirm(): void;
}

/** In-panel confirmation; native browser modals are unreliable in the desktop shell. */
export function MediaConfirmDialog({
  confirmation,
  busy,
  danger = false,
  testIdPrefix,
  container,
  onCancel,
  onConfirm,
}: MediaConfirmDialogProps) {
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
        <header className={styles.dialogHeader}>
          <h2 id={titleId}>{confirmation.title}</h2>
        </header>
        <div className={styles.dialogBody}>
          <p id={messageId} className={styles.dialogHint}>
            {confirmation.message}
          </p>
          <div className={styles.dialogActions}>
            <button
              type="button"
              className={styles.button}
              disabled={busy}
              autoFocus
              data-testid={`${testIdPrefix}-cancel`}
              onClick={onCancel}
            >
              Cancel
            </button>
            <button
              type="button"
              className={danger ? styles.dangerButton : styles.primary}
              disabled={busy}
              data-testid={`${testIdPrefix}-confirm`}
              onClick={onConfirm}
            >
              {confirmation.confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>,
    portalTargetOf(container),
  );
}
