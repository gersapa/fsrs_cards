import type { CardOut } from "@fsrs-cards/api-client";
import { useEffect, useRef, type ReactNode } from "react";

import { flagLabel } from "../shell/flags";
import styles from "./NoteEditor.module.css";

function stateLabel(state: number): string {
  switch (state) {
    case 0:
      return "New";
    case 1:
      return "Learning";
    case 2:
      return "Review";
    case 3:
      return "Relearning";
    default:
      return "Unknown";
  }
}

function formatDue(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function numberFact(value: number | null, unit = ""): string {
  if (value === null) {
    return "—";
  }
  return `${value.toFixed(2)}${unit}`;
}

function IdentifierFact({
  label,
  value,
  onCopy,
}: {
  label: string;
  value: string;
  onCopy: (value: string, label: string) => void;
}) {
  return (
    <span className={styles.cardInfoIdentifier}>
      <span className={styles.cardInfoIdentifierValue}>{value}</span>
      <button
        className={styles.cardInfoCopy}
        type="button"
        aria-label={`Copy ${label}`}
        onClick={() => onCopy(value, label)}
      >
        Copy
      </button>
    </span>
  );
}

/**
 * Read-only facts for the card currently shown in the editor. Everything comes
 * from the loaded note and card state, so opening it issues no request.
 */
export function CardInfoDialog({
  card,
  noteTypeName,
  cardTypeLabel,
  deckLabel,
  importanceText,
  flag,
  suspended,
  buried,
  noteGuid,
  onCopy,
  onClose,
}: {
  card: CardOut;
  noteTypeName: string;
  cardTypeLabel: string;
  deckLabel: string;
  importanceText: string;
  flag: number;
  suspended: boolean;
  buried: boolean;
  noteGuid: string;
  onCopy: (value: string, label: string) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    dialogRef.current?.focus({ preventScroll: true });
  }, []);

  const facts: Array<[string, ReactNode]> = [
    ["Note type", noteTypeName],
    ["Card type", cardTypeLabel],
    ["Deck", deckLabel],
    ["State", stateLabel(card.state)],
    ["Due", formatDue(card.due)],
    ["Reviews", String(card.reps)],
    ["Lapses", String(card.lapses)],
    ["Stability", numberFact(card.stability, " days")],
    ["Difficulty", numberFact(card.difficulty)],
    [
      "Retention",
      card.retention_override === null
        ? "Inherit"
        : `${Math.round(card.retention_override * 100)}%`,
    ],
    ["Importance", importanceText],
    ["Flag", flag === 0 ? "None" : flagLabel(flag)],
    ["Suspended", suspended ? "Yes" : "No"],
    ["Buried", buried ? "Yes" : "No"],
    [
      "Note GUID",
      <IdentifierFact
        key="note-guid"
        label="Note GUID"
        value={noteGuid}
        onCopy={onCopy}
      />,
    ],
    [
      "Card ID",
      <IdentifierFact
        key="card-id"
        label="Card ID"
        value={card.card_id}
        onCopy={onCopy}
      />,
    ],
  ];

  return (
    <div
      className={styles.dialogBackdrop}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className={`${styles.dialog} ${styles.cardInfoDialog}`}
        role="dialog"
        aria-modal="true"
        aria-label="Card info"
        data-testid="note-card-info"
        tabIndex={-1}
      >
        <header className={styles.dialogHeader}>
          <h2>Card info</h2>
          <button
            className={styles.dialogClose}
            type="button"
            aria-label="Close card info"
            onClick={onClose}
          >
            ×
          </button>
        </header>
        <dl className={styles.cardInfoGrid}>
          {facts.map(([label, value]) => (
            <div key={label} className={styles.cardInfoRow}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <div className={styles.dialogActions}>
          <span className={styles.dialogSpacer} />
          <button className={styles.ghost} type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
