import type { BrowserRowOut } from "@fsrs-cards/api-client";
import type { ReactNode } from "react";

import { DeckPathBreadcrumb } from "../../shell/DeckPathBreadcrumb";
import {
  FLAG_LABELS,
  IMPORTANCE_SOURCE_LABELS,
  cardLabel,
  flagColor,
  formatDueFact,
  formatTimestamp,
  rowStudyDay,
  stateLabel,
} from "./browseUtils";
import styles from "./BrowsePanel.module.css";

/**
 * Read-only card facts for one browser row. Everything shown is already in the
 * row, so opening it issues no request.
 */
function IdentifierFact({
  label,
  value,
  onCopy,
}: {
  label: string;
  value: string;
  onCopy: () => void;
}) {
  return (
    <span className={styles.identifierFact}>
      <span className={styles.identifierValue}>{value}</span>
      <button
        type="button"
        className={styles.textButton}
        aria-label={`Copy ${label}`}
        onClick={onCopy}
      >
        Copy
      </button>
    </span>
  );
}

export function BrowseCardInfoDialog({
  row,
  onClose,
  onCopy,
}: {
  row: BrowserRowOut;
  onClose: () => void;
  onCopy: (value: string, label: string) => void;
}) {
  const facts: Array<[string, ReactNode]> = [
    ["Note type", row.note_type_name || row.note_type],
    ["Card type", cardLabel(row)],
    ["Deck", <DeckPathBreadcrumb path={row.deck_path} />],
    ["State", stateLabel(row.state)],
    ["Due", formatDueFact(row)],
    ["Reviews", String(row.reps)],
    ["Lapses", String(row.lapses)],
    ["Stability", row.stability === null ? "—" : `${row.stability.toFixed(2)} days`],
    ["Difficulty", row.difficulty === null ? "—" : row.difficulty.toFixed(2)],
    [
      "Importance",
      `${row.importance_label} (${row.importance_value.toFixed(1)}, ${
        IMPORTANCE_SOURCE_LABELS[row.importance_source] ??
        row.importance_source
      })`,
    ],
    ["Flag", row.flag === 0 ? "None" : FLAG_LABELS[row.flag] ?? String(row.flag)],
    ["Suspended", row.suspended ? "Yes" : "No"],
    ["Buried", row.buried ? "Yes" : "No"],
    ["Marked", row.marked ? "Yes" : "No"],
    ["Last review", formatTimestamp(row.last_review)],
    ["Added", rowStudyDay(row, "created")],
    ["Edited", rowStudyDay(row, "edited")],
    [
      "Note GUID",
      <IdentifierFact
        label="Note GUID"
        value={row.guid}
        onCopy={() => onCopy(row.guid, "Note GUID")}
      />,
    ],
    [
      "Card ID",
      <IdentifierFact
        label="Card ID"
        value={row.card_id}
        onCopy={() => onCopy(row.card_id, "Card ID")}
      />,
    ],
  ];

  return (
    <div
      className={styles.modalBackdrop}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-label="Card info"
      >
        <div className={styles.modalHeader}>
          <h2 className={styles.modalTitle}>Card info</h2>
          <button
            type="button"
            className={styles.removeSaved}
            aria-label="Close card info"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <dl className={styles.infoList}>
          {facts.map(([label, value]) => (
            <div key={label} className={styles.infoRow}>
              <dt>{label}</dt>
              <dd
                style={
                  label === "Flag" && row.flag > 0
                    ? { color: flagColor(row.flag) }
                    : undefined
                }
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>
        <div className={styles.modalActions}>
          <button type="button" className={styles.searchButton} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
