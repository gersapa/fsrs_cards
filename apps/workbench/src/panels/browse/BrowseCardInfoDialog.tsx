import type { BrowserRowOut } from "@fsrs-cards/api-client";
import type { ReactNode } from "react";

import { DeckPathBreadcrumb } from "../../shell/DeckPathBreadcrumb";
import {
  FLAG_LABELS,
  cardLabel,
  dueLabel,
  flagColor,
  formatTimestamp,
  stateLabel,
} from "./browseUtils";
import styles from "./BrowsePanel.module.css";

/**
 * Read-only card facts for one browser row. Everything shown is already in the
 * row, so opening it issues no request.
 */
export function BrowseCardInfoDialog({
  row,
  onClose,
}: {
  row: BrowserRowOut;
  onClose: () => void;
}) {
  const facts: Array<[string, ReactNode]> = [
    ["Note type", row.note_type_name || row.note_type],
    ["Card type", cardLabel(row)],
    ["Deck", <DeckPathBreadcrumb path={row.deck_path} />],
    ["State", stateLabel(row.state)],
    ["Due", `${dueLabel(row)} · ${formatTimestamp(row.due)}`],
    ["Reviews", String(row.reps)],
    ["Lapses", String(row.lapses)],
    ["Stability", row.stability === null ? "—" : `${row.stability.toFixed(2)} days`],
    ["Difficulty", row.difficulty === null ? "—" : row.difficulty.toFixed(2)],
    ["Priority", String(row.priority)],
    ["Flag", row.flag === 0 ? "None" : FLAG_LABELS[row.flag] ?? String(row.flag)],
    ["Suspended", row.suspended ? "Yes" : "No"],
    ["Buried", row.buried ? "Yes" : "No"],
    ["Marked", row.marked ? "Yes" : "No"],
    ["Last review", formatTimestamp(row.last_review)],
    ["Added", formatTimestamp(row.created_at)],
    ["Edited", formatTimestamp(row.updated_at)],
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
