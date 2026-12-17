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
  /** Past-card side; present only while comparing a past card. */
  side?: PeekSide;
  onSideChange?: (side: PeekSide) => void;
}

/**
 * Footer of the review card: the back/forward arrows for cards graded in this
 * app session, and on a past card the read-only marker and its own Front/Back
 * control. The trail is hidden until there is something to compare, so an
 * empty footer never reads like a dead control.
 */
export function ReviewHistoryFooter({
  trailLength,
  peekIndex,
  canOlder,
  canNewer,
  onOlder,
  onNewer,
  side,
  onSideChange,
}: ReviewHistoryFooterProps) {
  const peeking = peekIndex !== null;
  const sideHintId = useId();

  if (trailLength === 0) {
    return null;
  }

  return (
    <div className={styles.cardFooter} data-testid="review-history-footer">
      <div
        className={styles.historyGroup}
        role="group"
        aria-label="Review history"
        data-testid={peeking ? "review-peek" : undefined}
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
        {peeking && side !== undefined && onSideChange !== undefined ? (
          <>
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
          </>
        ) : null}
      </div>
    </div>
  );
}
