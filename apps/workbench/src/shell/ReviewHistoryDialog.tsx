import { useEffect, useRef, useState } from "react";
import type {
  CardFrameOut,
  CardRetentionOut,
  NextReviewOut,
  ReviewHistoryRowOut,
} from "@fsrs-cards/api-client";

import { HelpButton } from "./HelpButton";
import { useServices } from "./PanelServicesContext";
import {
  formatHistoryDuration,
  formatHistoryIntervalSeconds,
  formatHistoryMemory,
  formatHistoryNo,
  formatHistoryRep,
  formatHistoryRetention,
  formatHistoryRetrievability,
  formatHistoryStudyDay,
  historyDateTimeParts,
  historyGradeLabel,
  historyNextDateTimeParts,
  historyRetentionTitle,
} from "./reviewHistory";
import type { HistoryDateTimeParts } from "./reviewHistory";
import { isCloseShortcutEvent } from "./saveShortcut";
import { useFocusTrap } from "./useFocusTrap";
import styles from "./ReviewHistoryDialog.module.css";

export interface ReviewHistoryDialogProps {
  cardId: string;
  /** A short card label for the header, when the opener already has one. */
  cardLabel?: string | null;
  onClose: () => void;
}

const HISTORY_LIMIT = 200;

/**
 * One date/time cell: the date stays primary and the time recedes, so the two
 * values separate without a punctuation glyph. A placeholder time is accented.
 */
function HistoryDateCell({ value }: { value: HistoryDateTimeParts | null }) {
  if (value === null) {
    return <>—</>;
  }
  return (
    <span className={styles.dateTime}>
      <span className={styles.datePart}>{value.date}</span>
      <span className={value.future ? styles.timeFuture : styles.timePart}>
        {value.time}
      </span>
    </span>
  );
}

function FrameDay({ value }: { value: string | null }) {
  return value === null ? (
    <>—</>
  ) : (
    <time dateTime={value}>{formatHistoryStudyDay(value)}</time>
  );
}

/**
 * The four frame dates above the table. It always renders the labels, using
 * dashes while the next-review request is in flight or when the card has no
 * projection, so the header never changes height between cards.
 */
function CardFrameStrip({ frame }: { frame: CardFrameOut | null }) {
  return (
    <dl
      className={styles.metaStrip}
      aria-label="Card timeline"
      data-testid="review-history-meta"
    >
      <div className={styles.metaPair}>
        <dt className={styles.metaLabel}>Added</dt>
        <dd className={styles.metaValue}>
          <FrameDay value={frame?.added_day ?? null} />
        </dd>
      </div>
      <div className={styles.metaPair}>
        <dt className={styles.metaLabel}>Edited</dt>
        <dd className={styles.metaValue}>
          <FrameDay value={frame?.edited_day ?? null} />
        </dd>
      </div>
      <div className={`${styles.metaPair} ${styles.metaPairReview}`}>
        <dt className={styles.metaLabel}>First review</dt>
        <dd className={styles.metaValue}>
          <FrameDay value={frame?.first_review_day ?? null} />
        </dd>
      </div>
      <div className={styles.metaPair}>
        <dt className={styles.metaLabel}>Last review</dt>
        <dd className={styles.metaValue}>
          <FrameDay value={frame?.last_review_day ?? null} />
        </dd>
      </div>
    </dl>
  );
}

/**
 * Read-only repetition history for one card. Every opener (Review, Browse,
 * Quick Search, and the note editor) uses this single dialog so the columns
 * and their formatting cannot drift between panels.
 */
export function ReviewHistoryDialog({
  cardId,
  cardLabel,
  onClose,
}: ReviewHistoryDialogProps) {
  const { client } = useServices();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [rows, setRows] = useState<ReviewHistoryRowOut[]>([]);
  const [next, setNext] = useState<NextReviewOut | null>(null);
  const [retention, setRetention] = useState<CardRetentionOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useFocusTrap(dialogRef, onClose);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setRows([]);
    setNext(null);
    setRetention(null);
    Promise.all([
      client.getCardHistory(cardId, HISTORY_LIMIT),
      client.getNextReview(cardId),
      client.getCardRetention(cardId).catch(() => null),
    ])
      .then(([history, upcoming, currentRetention]) => {
        if (!cancelled) {
          setRows(history);
          setNext(upcoming);
          setRetention(currentRetention);
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setError(
            caught instanceof Error
              ? caught.message
              : "Could not load the review history.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [cardId, client]);

  return (
    <div
      className={styles.backdrop}
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Review history"
        data-testid="review-history-dialog"
        onKeyDown={(event) => {
          if (!isCloseShortcutEvent(event)) {
            return;
          }
          event.preventDefault();
          onClose();
        }}
      >
        <header className={styles.header}>
          <div className={styles.headerRow}>
            <div className={styles.headerMain}>
              <h2 className={styles.title}>Review history</h2>
              <p className={styles.subtitle}>
                {cardLabel ?? "This card"} · next, then newest first
              </p>
            </div>
            <div className={styles.headerActions}>
              <HelpButton
                topic="review"
                hint="Every repetition for this card, including the desired retention it was graded under, the rating, the interval it came from, and the FSRS memory state it produced."
                subject="Review history"
              />
              <button
                className={styles.close}
                type="button"
                aria-label="Close review history"
                onClick={onClose}
              >
                ×
              </button>
            </div>
          </div>
          <CardFrameStrip frame={next?.frame ?? null} />
        </header>

        {loading ? (
          <p className={styles.state} role="status" aria-busy="true">
            Loading review history…
          </p>
        ) : error !== null ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : rows.length === 0 && next === null ? (
          <p className={styles.state}>
            No repetitions yet. This card has not been reviewed.
          </p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table} aria-label="Review history">
              <colgroup>
                <col className={styles.colNo} />
                <col className={styles.colRep} />
                <col className={styles.colDate} />
                <col className={styles.colType} />
                <col className={styles.colRetention} />
                <col className={styles.colGrade} />
                <col className={styles.colPost} />
                <col className={styles.colInterval} />
                <col className={styles.colDifficulty} />
                <col className={styles.colStability} />
                <col className={styles.colRetrievability} />
                <col className={styles.colTime} />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">No</th>
                  <th scope="col">Rep</th>
                  <th scope="col">
                    <span className={styles.dateHeading}>
                      <span>Date</span>
                      <span className={styles.dateHeadingTime}>Time</span>
                    </span>
                  </th>
                  <th scope="col">Type</th>
                  <th
                    scope="col"
                    title="Desired retention in effect for this repetition — a setting, not retrievability (Ret)."
                  >
                    DR
                  </th>
                  <th scope="col">Grade</th>
                  <th scope="col">Post</th>
                  <th
                    scope="col"
                    title="Scheduled interval this repetition came from. Reviewed rows show the previous review's interval; Next shows the interval the last review scheduled."
                  >
                    Int
                  </th>
                  <th scope="col">Dif</th>
                  <th scope="col">S</th>
                  <th
                    scope="col"
                    title="Retrievability: estimated probability of recall just before the answer."
                  >
                    Ret
                  </th>
                  <th scope="col">Time</th>
                </tr>
              </thead>
              <tbody>
                {next ? (
                  <tr className={styles.nextRow} data-testid="review-history-next">
                    <td className={styles.nextLabel}>Next</td>
                    <td className={styles.number}>
                      {formatHistoryRep(next.reps, next.lapses)}
                    </td>
                    <td className={styles.date}>
                      <HistoryDateCell
                        value={historyNextDateTimeParts(
                          next.due,
                          next.utc_offset_minutes ??
                            -new Date().getTimezoneOffset(),
                          next.review_type === "Learning" ||
                            next.review_type === "Relearning",
                        )}
                      />
                    </td>
                    <td>{next.review_type}</td>
                    <td
                      className={styles.number}
                      title={historyRetentionTitle(
                        retention?.retention ?? null,
                        retention?.source,
                        "next",
                      )}
                    >
                      {formatHistoryRetention(retention?.retention ?? null)}
                    </td>
                    <td className={styles.future}>Future</td>
                    <td className={styles.number}>{next.postponements}</td>
                    <td>
                      {formatHistoryIntervalSeconds(
                        next.scheduled_interval_seconds,
                      )}
                    </td>
                    <td className={styles.number}>
                      {formatHistoryMemory(next.difficulty)}
                    </td>
                    <td className={styles.number}>
                      {formatHistoryMemory(next.stability)}
                    </td>
                    <td className={styles.number}>
                      {formatHistoryRetrievability(next.retrievability)}
                    </td>
                    <td className={styles.muted}>—</td>
                  </tr>
                ) : null}
                {rows.map((row) => (
                  <tr key={row.log_id}>
                    <td className={styles.number}>
                      {formatHistoryNo(row.sequence, row.rating)}
                    </td>
                    <td className={styles.number}>
                      {formatHistoryRep(row.reps, row.lapses)}
                    </td>
                    <td className={styles.date}>
                      <HistoryDateCell
                        value={historyDateTimeParts(
                          row.review_time,
                          row.utc_offset_minutes,
                        )}
                      />
                    </td>
                    <td>{row.review_type}</td>
                    <td
                      className={styles.number}
                      title={historyRetentionTitle(
                        row.effective_desired_retention,
                        row.retention_source,
                        "review",
                      )}
                    >
                      {formatHistoryRetention(row.effective_desired_retention)}
                    </td>
                    <td className={`${styles.grade} ${gradeClass(row.rating)}`}>
                      {historyGradeLabel(row.rating)}
                    </td>
                    <td className={styles.number}>{row.postponements}</td>
                    <td>
                      {formatHistoryIntervalSeconds(
                        row.previous_scheduled_interval_seconds,
                      )}
                    </td>
                    <td className={styles.number}>
                      {formatHistoryMemory(row.difficulty_after)}
                    </td>
                    <td className={styles.number}>
                      {formatHistoryMemory(row.stability_after)}
                    </td>
                    <td className={styles.number}>
                      {formatHistoryRetrievability(row.retrievability)}
                    </td>
                    <td className={styles.number}>
                      {formatHistoryDuration(row.duration_ms)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function gradeClass(rating: number): string {
  switch (rating) {
    case 1:
      return styles.gradeAgain ?? "";
    case 2:
      return styles.gradeHard ?? "";
    case 3:
      return styles.gradeGood ?? "";
    case 4:
      return styles.gradeEasy ?? "";
    default:
      return "";
  }
}
