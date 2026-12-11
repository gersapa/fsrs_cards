import { useEffect, useRef, useState } from "react";
import type {
  CardFrameOut,
  CardRetentionOut,
  CurveMode,
  CurveRange,
  ForgettingCurveOut,
  NextReviewOut,
  ReviewHistoryRowOut,
} from "@fsrs-cards/api-client";

import { ForgettingCurveChart } from "../charts/ForgettingCurveChart";
import {
  adaptiveCurveRange,
  curveCaption,
  curveRangeLabel,
} from "./forgettingCurve";
import { FloatingWindow } from "./FloatingWindow";
import type { FloatingAnchorRect } from "./floatingWindowGeometry";
import { HelpButton } from "./HelpButton";
import { useServices } from "./PanelServicesContext";
import { persistDisclosure, readDisclosure } from "./profileStorage";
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
import type { ReviewHistorySource } from "./events";
import styles from "./ReviewHistoryDialog.module.css";

export interface ReviewHistoryDialogProps {
  cardId: string;
  /** A short card label for the header, when the opener already has one. */
  cardLabel?: string | null;
  /** Which surface opened the window; Review anchors to its pane. */
  source?: ReviewHistorySource;
  /** The Review pane this window follows, for an Alt+H/card-actions open. */
  panelId?: string | null;
  onClose: () => void;
}

const HISTORY_LIMIT = 200;
const CURVE_OPEN_KEY = "fsrs-cards.review.history.curve-open.v1";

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
 * The Review pane the history window should sit above. Only a Review opener
 * supplies one; the other panels fall back to the app window's bottom edge.
 */
function reviewAnchorRect(
  source: ReviewHistorySource | undefined,
): FloatingAnchorRect | null {
  if (source !== "review" || typeof document === "undefined") {
    return null;
  }
  const panels = Array.from(
    document.querySelectorAll<HTMLElement>('[data-testid="review-panel"]'),
  ).filter((panel) => {
    const rect = panel.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
  if (panels.length === 0) {
    return null;
  }
  const focused = panels.find((panel) => panel.contains(document.activeElement));
  const target = focused ?? panels[panels.length - 1];
  if (!target) {
    return null;
  }
  const rect = target.getBoundingClientRect();
  return {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    bottom: rect.bottom,
  };
}

/**
 * Read-only repetition history for one card. Every opener (Review, Browse,
 * Quick Search, and the note editor) uses this single dialog so the columns
 * and their formatting cannot drift between panels.
 */
export function ReviewHistoryDialog({
  cardId,
  cardLabel,
  source,
  panelId,
  onClose,
}: ReviewHistoryDialogProps) {
  const { client, events } = useServices();
  // Captured before FloatingWindow focuses its section, while the opener still
  // owns focus and the Review pane is unambiguous.
  const [anchorRect] = useState(() => reviewAnchorRect(source));
  // A Review-opened window follows its pane; other openers stay on this card.
  const [target, setTarget] = useState({
    cardId,
    cardLabel: cardLabel ?? null,
  });
  const [refreshToken, setRefreshToken] = useState(0);
  const [rows, setRows] = useState<ReviewHistoryRowOut[]>([]);
  const [next, setNext] = useState<NextReviewOut | null>(null);
  const [retention, setRetention] = useState<CardRetentionOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [curveOpen, setCurveOpen] = useState(() =>
    readDisclosure(CURVE_OPEN_KEY),
  );
  const [curveMode, setCurveMode] = useState<CurveMode>("first");
  const [curveRange, setCurveRange] = useState<CurveRange | null>(null);
  const [curve, setCurve] = useState<ForgettingCurveOut | null>(null);
  const [curveLoading, setCurveLoading] = useState(false);
  const [curveError, setCurveError] = useState<string | null>(null);
  const [openedAt] = useState(() => Date.now());
  const curveCache = useRef(new Map<string, ForgettingCurveOut>());

  // Follow the card the owning Review pane displays, including a peeked past
  // card. Events from another Review pane are ignored.
  useEffect(() => {
    if (source !== "review" || !panelId) {
      return;
    }
    return events.on("review.cardShown", (shown) => {
      const shownCardId = shown.cardId;
      if (shown.panelId !== panelId || shownCardId === null) {
        return;
      }
      setTarget((current) =>
        current.cardId === shownCardId &&
        current.cardLabel === (shown.cardLabel ?? null)
          ? current
          : { cardId: shownCardId, cardLabel: shown.cardLabel ?? null },
      );
    });
  }, [events, panelId, source]);

  // A grade or undo on the displayed card refreshes the rows immediately, even
  // while the Next-card pause keeps that same card on screen.
  useEffect(() => {
    if (source !== "review") {
      return;
    }
    const refreshIfCurrent = (payload: { cardId: string }) => {
      if (payload.cardId === target.cardId) {
        setRefreshToken((token) => token + 1);
      }
    };
    const offSubmitted = events.on("review.submitted", refreshIfCurrent);
    const offUndone = events.on("review.undone", refreshIfCurrent);
    return () => {
      offSubmitted();
      offUndone();
    };
  }, [events, source, target.cardId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setRows([]);
    setNext(null);
    setRetention(null);
    setCurveMode("first");
    setCurveRange(null);
    setCurve(null);
    setCurveLoading(false);
    setCurveError(null);
    curveCache.current.clear();
    Promise.all([
      client.getCardHistory(target.cardId, HISTORY_LIMIT),
      client.getNextReview(target.cardId),
      client.getCardRetention(target.cardId).catch(() => null),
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
  }, [client, refreshToken, target.cardId]);

  const firstReviewAt =
    next?.frame?.first_review_day ??
    rows[rows.length - 1]?.review_time ??
    null;
  const effectiveRange =
    curveRange ?? adaptiveCurveRange(firstReviewAt, openedAt);
  const curveRetention =
    retention?.retention ??
    rows[0]?.effective_desired_retention ??
    null;

  useEffect(() => {
    if (!curveOpen || rows.length === 0) {
      return;
    }
    const key = `${curveMode}:${effectiveRange}`;
    const cached = curveCache.current.get(key);
    if (cached !== undefined) {
      setCurve(cached);
      setCurveError(null);
      setCurveLoading(false);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    setCurveLoading(true);
    setCurveError(null);
    client
      .getCardForgettingCurve(target.cardId, effectiveRange, curveMode, {
        signal: controller.signal,
      })
      .then((data) => {
        if (!cancelled) {
          curveCache.current.set(key, data);
          setCurve(data);
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled && !controller.signal.aborted) {
          setCurveError(
            caught instanceof Error
              ? caught.message
              : "Could not load the forgetting curve.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setCurveLoading(false);
        }
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [client, curveMode, curveOpen, effectiveRange, rows.length, target.cardId]);

  return (
    <FloatingWindow
      title="Review history"
      ariaLabel="Review history"
      closeLabel="Close review history"
      resizeLabel="Resize review history"
      onClose={onClose}
      modal={false}
      surfaceRole="dialog"
      testId="review-history-dialog"
      preferredWidth={992}
      preferredHeight={680}
      minWidth={480}
      minHeight={360}
      maxWidthFraction={0.95}
      maxHeightFraction={0.85}
      initialPlacement={{ anchorRect, bottomGap: 20 }}
      headerActions={
        <HelpButton
          topic="review"
          hint="Every repetition for this card, including the desired retention it was graded under, the rating, the interval it came from, and the FSRS memory state it produced. The forgetting curve below charts the estimated recall between repetitions; hover a point for its date, elapsed time, retrievability, stability, and difficulty."
          subject="Review history"
        />
      }
    >
      <div className={styles.content}>
        <header className={styles.header}>
          <p className={styles.subtitle}>
            {target.cardLabel ?? "This card"} · next, then newest first
          </p>
          <CardFrameStrip frame={next?.frame ?? null} />
        </header>

        <div className={styles.body}>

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
          <>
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
            {rows.length > 0 ? (
              <details
                className={styles.curveSection}
                open={curveOpen}
                onToggle={(event) => {
                  const open = event.currentTarget.open;
                  setCurveOpen(open);
                  persistDisclosure(CURVE_OPEN_KEY, open);
                }}
                data-testid="review-history-curve-disclosure"
              >
                <summary
                  className={styles.curveSummary}
                  data-testid="review-history-curve-toggle"
                >
                  <span className={styles.curveChevron} aria-hidden="true" />
                  Forgetting curve
                </summary>
                <div
                  className={styles.curveBody}
                  data-testid="review-history-curve"
                >
                  <div className={styles.curveControls}>
                    <div
                      className={styles.curveGroup}
                      role="group"
                      aria-label="Curve direction"
                    >
                      <button
                        type="button"
                        className={styles.curveChip}
                        aria-pressed={curveMode === "first"}
                        data-testid="review-history-curve-mode-first"
                        onClick={() => setCurveMode("first")}
                      >
                        From start
                      </button>
                      <button
                        type="button"
                        className={styles.curveChip}
                        aria-pressed={curveMode === "last"}
                        data-testid="review-history-curve-mode-last"
                        onClick={() => setCurveMode("last")}
                      >
                        Up to now
                      </button>
                    </div>
                    <div
                      className={styles.curveGroup}
                      role="group"
                      aria-label="Curve range"
                    >
                      {(["week", "month", "year", "all"] as CurveRange[]).map(
                        (range) => (
                          <button
                            key={range}
                            type="button"
                            className={styles.curveChip}
                            aria-pressed={effectiveRange === range}
                            data-testid={`review-history-curve-range-${range}`}
                            onClick={() => setCurveRange(range)}
                          >
                            {curveRangeLabel(range, curveMode)}
                          </button>
                        ),
                      )}
                    </div>
                  </div>
                  <p className={styles.curveCaptionText}>
                    {curveCaption(effectiveRange, curveMode)}
                  </p>
                  {curveError !== null ? (
                    <p className={styles.curveError} role="alert">
                      {curveError}
                    </p>
                  ) : curveLoading ? (
                    <p
                      className={styles.curveState}
                      role="status"
                      aria-busy="true"
                    >
                      Loading curve…
                    </p>
                  ) : curve !== null ? (
                    <ForgettingCurveChart
                      key={`${curve.mode}:${curve.range}`}
                      curve={curve}
                      retention={curveRetention}
                    />
                  ) : null}
                </div>
              </details>
            ) : null}
          </>
        )}
        </div>
      </div>
    </FloatingWindow>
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
