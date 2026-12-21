import { useId } from "react";

import type { PeekSide } from "./reviewPeekHistory";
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
 * The back/forward arrows for cards graded in this app session. The trail is
 * hidden until there is something to compare, so an empty footer never reads
 * like a dead control.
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
          aria-keyshortcuts="Control+ArrowLeft Meta+ArrowLeft"
          title="Older graded card (Ctrl+Left arrow)"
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
          aria-keyshortcuts="Control+ArrowRight Meta+ArrowRight"
          title="Newer graded card / return to current (Ctrl+Right arrow)"
          disabled={!canNewer}
          onClick={onNewer}
        >
          ›
        </button>
      </div>
    </div>
  );
}

export interface ReviewPeekControlsProps {
  side: PeekSide;
  onSideChange: (side: PeekSide) => void;
}

/**
 * Past-card top-row marker and its independent Front/Back control. The
 * history arrows stay centered like the live card; this group keeps its place
 * beside the kicker.
 */
export function ReviewPeekControls({
  side,
  onSideChange,
}: ReviewPeekControlsProps) {
  const sideHintId = useId();

  return (
    <div
      className={styles.peekControls}
      role="group"
      aria-label="Past card controls"
      data-testid="review-peek"
    >
      <span className={styles.readonlyChip}>past card</span>
      <div
        className={styles.segmented}
        role="group"
        aria-label="Past card side"
        aria-describedby={sideHintId}
        title="Space and Enter flips the card"
      >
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
      <span id={sideHintId} className={styles.srOnly}>
        Space and Enter flips the card
      </span>
    </div>
  );
}
