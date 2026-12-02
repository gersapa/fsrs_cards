import type { PeekSide } from "./reviewPeekHistory";
import styles from "./ReviewPanel.module.css";

export interface ReviewHistoryBreadcrumbProps {
  trailLength: number;
  peekIndex: number | null;
  peekRatingLabel: string | null;
  canOlder: boolean;
  canNewer: boolean;
  onOlder: () => void;
  onNewer: () => void;
}

/**
 * Compact back/forward trail for cards graded in this review run. The label
 * doubles as the polite status for screen readers.
 */
export function ReviewHistoryBreadcrumb({
  trailLength,
  peekIndex,
  peekRatingLabel,
  canOlder,
  canNewer,
  onOlder,
  onNewer,
}: ReviewHistoryBreadcrumbProps) {
  const peeking = peekIndex !== null;
  const position = peekIndex === null ? trailLength + 1 : peekIndex + 1;
  const total = trailLength + 1;
  const label = peeking
    ? `Past card ${position} of ${total}${
        peekRatingLabel ? ` · ${peekRatingLabel}` : ""
      }`
    : `${trailLength} graded`;

  return (
    <nav className={styles.historyNav} aria-label="Review history">
      <button
        className={styles.ghost}
        type="button"
        aria-label="Older graded card"
        aria-keyshortcuts="ArrowLeft"
        title="Older graded card (Left arrow)"
        disabled={!canOlder}
        onClick={onOlder}
      >
        ‹
      </button>
      <span
        className={styles.historyPosition}
        role="status"
        aria-live="polite"
        data-testid="review-history-position"
      >
        {label}
      </span>
      <button
        className={styles.ghost}
        type="button"
        aria-label={
          peeking ? "Newer graded card, or return to the current card" : "Newer graded card"
        }
        aria-keyshortcuts="ArrowRight"
        title="Newer graded card / return to current (Right arrow)"
        disabled={!canNewer}
        onClick={onNewer}
      >
        ›
      </button>
    </nav>
  );
}

export interface ReviewPeekBannerProps {
  position: number;
  total: number;
  ratingLabel: string | null;
  side: PeekSide;
  onSideChange: (side: PeekSide) => void;
}

/**
 * Marks the surface as a read-only earlier card and gives it its own
 * Front/Back control, independent of the live card's face.
 */
export function ReviewPeekBanner({
  position,
  total,
  ratingLabel,
  side,
  onSideChange,
}: ReviewPeekBannerProps) {
  return (
    <div className={styles.peekBanner} data-testid="review-peek">
      <span className={styles.peekLabel} role="status" aria-live="polite">
        Past card {position} of {total}
        {ratingLabel ? ` · rated ${ratingLabel}` : ""} ·{" "}
        {side === "front" ? "question side" : "answer side"} · read only
      </span>
      <div className={styles.segmented} role="group" aria-label="Past card side">
        <button
          type="button"
          className={`${styles.segment} ${
            side === "front" ? styles.segmentActive : ""
          }`}
          aria-pressed={side === "front"}
          data-testid="review-peek-side-front"
          onClick={() => onSideChange("front")}
        >
          Front
        </button>
        <button
          type="button"
          className={`${styles.segment} ${
            side === "back" ? styles.segmentActive : ""
          }`}
          aria-pressed={side === "back"}
          data-testid="review-peek-side-back"
          onClick={() => onSideChange("back")}
        >
          Back
        </button>
      </div>
      <span className={styles.peekHint}>Space or Enter flips the side</span>
    </div>
  );
}
