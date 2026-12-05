import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { ownerDocumentOf, portalTargetOf } from "../portalTarget";
import {
  isCloseShortcutEvent,
  isSaveShortcutEvent,
} from "../saveShortcut";
import { useEscapeToClose } from "../useEscapeToClose";
import { profileErrorText } from "./profileModel";
import styles from "./ProfileDialog.module.css";

export interface ProfileDialogProps {
  title: string;
  testId: string;
  confirmLabel: string;
  confirmBusyLabel: string;
  busy?: boolean;
  danger?: boolean;
  error?: string | null;
  description?: ReactNode;
  children?: ReactNode;
  /** An element inside the owning window; defaults to the main document. */
  container?: HTMLElement | null;
  onCancel(): void;
  onConfirm(): void;
}

/**
 * Shared modal shell for profile actions.
 *
 * The Escape listener is capture-phase and scoped to the dialog so it consumes the
 * key before a FloatingWindow's document listener can close the Profiles window.
 */
export function ProfileDialog({
  title,
  testId,
  confirmLabel,
  confirmBusyLabel,
  busy = false,
  danger = false,
  error = null,
  description,
  children,
  container,
  onCancel,
  onConfirm,
}: ProfileDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;

  const cancelWhenIdle = useCallback(() => {
    if (!busyRef.current) {
      onCancel();
    }
  }, [onCancel]);

  useEscapeToClose(true, cancelWhenIdle, container ?? null, dialogRef);

  useEffect(() => {
    const doc = ownerDocumentOf(container ?? null);
    previousFocusRef.current = doc.activeElement as HTMLElement | null;
    const target =
      dialogRef.current?.querySelector<HTMLElement>("[data-autofocus]") ??
      cancelRef.current;
    target?.focus({ preventScroll: true });
    return () => {
      const previous = previousFocusRef.current;
      if (previous?.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [container]);

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (isSaveShortcutEvent(event)) {
      event.preventDefault();
      if (!busy) {
        onConfirm();
      }
      return;
    }
    if (isCloseShortcutEvent(event)) {
      event.preventDefault();
      cancelWhenIdle();
      return;
    }
    if (event.key !== "Tab") {
      return;
    }
    const focusable = Array.from(
      dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
      ) ?? [],
    );
    if (focusable.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = ownerDocumentOf(container ?? null).activeElement;
    if (!event.shiftKey && active === last) {
      event.preventDefault();
      first?.focus();
    } else if (event.shiftKey && active === first) {
      event.preventDefault();
      last?.focus();
    }
  }

  const titleId = `${testId}-title`;
  const messageId = `${testId}-message`;

  return createPortal(
    <div
      className={styles.backdrop}
      data-testid={`${testId}-dialog`}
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
        aria-describedby={description ? messageId : undefined}
        onKeyDown={handleKeyDown}
      >
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        {description ? (
          <p id={messageId} className={styles.message}>
            {description}
          </p>
        ) : null}
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy) {
              onConfirm();
            }
          }}
        >
          {children ? <div className={styles.fields}>{children}</div> : null}
          {error ? (
            <p className={styles.error} role="alert" data-testid={`${testId}-error`}>
              {error}
            </p>
          ) : null}
          <div className={styles.actions}>
            <button
              ref={cancelRef}
              type="button"
              className={styles.button}
              data-testid={`${testId}-cancel`}
              disabled={busy}
              onClick={onCancel}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={danger ? styles.danger : styles.primary}
              data-testid={`${testId}-confirm`}
              disabled={busy}
            >
              {busy ? confirmBusyLabel : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>,
    portalTargetOf(container ?? null),
  );
}

export interface ProfileDialogFieldProps {
  id: string;
  label: string;
  value: string;
  type?: "text" | "password";
  autoComplete?: string;
  maxLength?: number;
  placeholder?: string;
  disabled?: boolean;
  hint?: ReactNode;
  onChange(value: string): void;
}

export function ProfileDialogField({
  id,
  label,
  value,
  type = "text",
  autoComplete,
  maxLength,
  placeholder,
  disabled = false,
  hint,
  onChange,
}: ProfileDialogFieldProps) {
  return (
    <label className={styles.field} htmlFor={id}>
      {label}
      <input
        id={id}
        className={styles.input}
        type={type}
        autoComplete={autoComplete}
        maxLength={maxLength}
        placeholder={placeholder}
        value={value}
        disabled={disabled}
        data-autofocus
        onChange={(event) => onChange(event.target.value)}
      />
      {hint ? <span className={styles.hint}>{hint}</span> : null}
    </label>
  );
}

export function useProfileDialogAction(action: () => Promise<void>): {
  busy: boolean;
  error: string | null;
  setError(value: string | null): void;
  run(): Promise<void>;
} {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const actionRef = useRef(action);
  actionRef.current = action;

  const run = useCallback(async () => {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await actionRef.current();
    } catch (caught) {
      setError(profileErrorText(caught));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, []);

  return { busy, error, setError, run };
}
