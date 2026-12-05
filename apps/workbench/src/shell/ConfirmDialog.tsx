import { useRef } from "react";
import { createPortal } from "react-dom";

import { portalTargetOf } from "./portalTarget";
import {
  isCloseShortcutEvent,
  isSaveShortcutEvent,
} from "./saveShortcut";
import { useFocusTrap } from "./useFocusTrap";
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
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, busy ? undefined : onCancel, {
    arrowNavigation: true,
  });
  return createPortal(
    <div
      className={styles.backdrop}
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
        onKeyDown={(event) => {
          if (isSaveShortcutEvent(event)) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          if (!isCloseShortcutEvent(event)) {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          if (!busy) {
            onCancel();
          }
        }}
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
