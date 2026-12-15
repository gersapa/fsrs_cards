import { useEffect, useRef, useState } from "react";

import { HelpButton } from "../../shell/HelpButton";
import { ownerDocumentOf, ownerWindowOf } from "../../shell/portalTarget";
import styles from "./SkipCardDialog.module.css";

export const MAX_SKIP_COUNT = 1000;
export const DEFAULT_SKIP_COUNT = 10;

/** Parse the skip count; only whole numbers from 1 through 1000 are valid. */
export function parseSkipCount(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const count = Number.parseInt(trimmed, 10);
  return count >= 1 && count <= MAX_SKIP_COUNT ? count : null;
}

export function SkipCardDialog({
  onSkip,
  onClose,
}: {
  onSkip: (count: number) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(String(DEFAULT_SKIP_COUNT));
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLFormElement>(null);
  const count = parseSkipCount(value);
  const invalid = count === null;

  useEffect(() => {
    const element = dialogRef.current;
    if (element === null) {
      return;
    }
    const win = ownerWindowOf(element);
    const timer = win.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    return () => win.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const element = dialogRef.current;
    if (element === null) {
      return;
    }
    const doc = ownerDocumentOf(element);
    const handle = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    doc.addEventListener("keydown", handle);
    return () => doc.removeEventListener("keydown", handle);
  }, [onClose]);

  function submit() {
    if (count !== null) {
      onSkip(count);
    }
  }

  return (
    <div
      className={styles.backdrop}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <form
        ref={dialogRef}
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-label="Skip card"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className={styles.header}>
          <h2 className={styles.title}>Skip card</h2>
          <div className={styles.headerActions}>
            <HelpButton
              topic="review"
              subject="Skip"
              hint="Move the card back in today's queue without grading it."
            />
            <button
              type="button"
              className={styles.close}
              aria-label="Close skip dialog"
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </div>

        <p className={styles.hint}>
          The card returns after this many other cards are graded today. Its
          due date and scheduling stay unchanged.
        </p>

        <label className={styles.field}>
          <span className={styles.label}>Other cards to grade first</span>
          <input
            ref={inputRef}
            className={styles.input}
            type="number"
            min={1}
            max={MAX_SKIP_COUNT}
            step={1}
            inputMode="numeric"
            value={value}
            aria-invalid={invalid}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>

        {invalid ? (
          <p className={styles.error} role="alert">
            Enter a whole number from 1 to {MAX_SKIP_COUNT}.
          </p>
        ) : null}

        <div className={styles.actions}>
          <button type="submit" className={styles.primary} disabled={invalid}>
            Skip
          </button>
          <button type="button" className={styles.secondary} onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
