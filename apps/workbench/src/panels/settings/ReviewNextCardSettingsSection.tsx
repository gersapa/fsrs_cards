import { useEffect, useState } from "react";

import {
  getReviewNextCard,
  saveReviewNextCard,
  subscribeReviewNextCard,
} from "../../shell/reviewPreferences";
import styles from "./SettingsPanel.module.css";

/**
 * Profile-local pacing preference: keep each card's front hidden until the
 * learner presses Next card. The Review panel subscribes to the same module.
 */
export function ReviewNextCardSettingsSection() {
  const [enabled, setEnabled] = useState(getReviewNextCard);

  useEffect(
    () => subscribeReviewNextCard(() => setEnabled(getReviewNextCard())),
    [],
  );

  return (
    <section className={styles.block} data-testid="review-next-card-settings">
      <h2>Next card gate</h2>
      <p className={styles.blockHint}>
        Keep the next card&apos;s front hidden after Study Now, after a rating,
        and after any action that advances the queue. Press{" "}
        <strong>Next card</strong> (or Space/Enter) to open it. The front,
        choices, typed answer, and occlusion image are not shown until then.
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
          <span>Show a Next card button before each card</span>
        </label>
      </div>
      <p className={styles.hint}>
        The per-card timer and the question-side auto advance start when the card
        opens. Applies to the stream and to sessions. This choice stays in this
        browser profile and saves immediately.
      </p>
    </section>
  );
}
