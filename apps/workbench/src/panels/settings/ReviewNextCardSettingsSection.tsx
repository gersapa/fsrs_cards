import { useEffect, useState } from "react";

import {
  getReviewNextCard,
  saveReviewNextCard,
  subscribeReviewNextCard,
} from "../../shell/reviewPreferences";
import styles from "./SettingsPanel.module.css";

/**
 * Profile-local pacing preference: after a rating, keep the graded card on
 * screen until the learner presses Next card. The Review panel subscribes to
 * the same module.
 */
export function ReviewNextCardSettingsSection() {
  const [enabled, setEnabled] = useState(getReviewNextCard);

  useEffect(
    () => subscribeReviewNextCard(() => setEnabled(getReviewNextCard())),
    [],
  );

  return (
    <section className={styles.block} data-testid="review-next-card-settings">
      <h2>Next card</h2>
      <p className={styles.blockHint}>
        After a rating, keep the card you just graded on screen — its question,
        answer, and statistics — so you can review it before moving on. Press{" "}
        <strong>Next card</strong> (or Space/Enter) to show the following card.
        No transition screen appears between cards.
      </p>
      <div className={styles.checkboxGrid}>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            data-testid="review-next-card-toggle"
            checked={enabled}
            onChange={(event) =>
              setEnabled(saveReviewNextCard(event.target.checked))
            }
          />
          <span>Pause on the graded card after each rating</span>
        </label>
      </div>
      <p className={styles.hint}>
        Applies to the stream and to sessions. The per-card timer stops at the
        rating. Undo grade stays in the card actions menu. This choice stays in
        this browser profile and saves immediately.
      </p>
    </section>
  );
}
