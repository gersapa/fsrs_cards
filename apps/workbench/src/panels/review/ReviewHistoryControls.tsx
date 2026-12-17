import {
  TRAIL_MODE_LABELS,
  type PeekSide,
  type ReviewRegisterMode,
} from "./reviewPeekHistory";
import styles from "./ReviewPanel.module.css";

export interface ReviewHistoryFooterProps {
  trailLength: number;
  peekIndex: number | null;
  canOlder: boolean;
  canNewer: boolean;
  onOlder: () => void;
  onNewer: () => void;
}

/**
 * Footer of the review card: the back/forward arrows for cards graded in this
 * app session. The trail is hidden until there is something to compare, so an
 * empty footer never reads like a dead control.
 */
export function ReviewHistoryFooter({
  trailLength,
  peekIndex,
  canOlder,
  canNewer,
  onOlder,
  onNewer,
}: ReviewHistoryFooterProps) {
  const peeking = peekIndex !== null;

  if (trailLength === 0) {
    return null;
  }

  return (
    <div className={styles.cardFooter} data-testid="review-history-footer">
      <div
        className={styles.historyGroup}
        role="group"
        aria-label="Review history"
      >
        <button
          className={styles.historyArrow}
          type="button"
          aria-label="Older graded card"
          aria-keyshortcuts="ArrowLeft"
          title="Older graded card (Left arrow)"
          disabled={!canOlder}
          onClick={onOlder}
        >
          ‹
        </button>
        <button
          className={styles.historyArrow}
          type="button"
          aria-label={
            peeking
              ? "Newer graded card, or return to the current card"
              : "Newer graded card"
          }
          aria-keyshortcuts="ArrowRight"
          title="Newer graded card / return to current (Right arrow)"
          disabled={!canNewer}
          onClick={onNewer}
        >
          ›
        </button>
        {peeking ? <span className={styles.readonlyChip}>past card</span> : null}
      </div>
    </div>
  );
}

export interface ReviewPeekBannerProps {
  position: number;
  total: number;
  ratingLabel: string | null;
  mode?: ReviewRegisterMode;
  side: PeekSide;
  onSideChange: (side: PeekSide) => void;
}

/**
 * Marks the surface as an earlier card and gives it its own Front/Back
 * control, independent of the live card's face.
 */
export function ReviewPeekBanner({
  position,
  total,
  ratingLabel,
  mode = null,
  side,
  onSideChange,
}: ReviewPeekBannerProps) {
  return (
    <div className={styles.peekBanner} data-testid="review-peek">
      <span className={styles.peekLabel} role="status" aria-live="polite">
        Past card {position} of {total}
        {ratingLabel ? ` · rated ${ratingLabel}` : ""} ·{" "}
        {side === "front" ? "question side" : "answer side"} · past card
      </span>
      {mode ? (
        <span className={styles.peekModeChip} data-testid="review-peek-mode">
          {TRAIL_MODE_LABELS[mode]}
        </span>
      ) : null}
      <span className={styles.sideLabel}>Side</span>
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
