import { useEffect, useState } from "react";

import { NumberInput } from "../../shell/NumberInput";
import {
  DEFAULT_GRADE_FEEDBACK_DELAY_MS,
  getGradeFeedbackDelay,
  MAX_GRADE_FEEDBACK_DELAY_MS,
  saveGradeFeedbackDelay,
  subscribeGradeFeedbackDelay,
} from "../../shell/gradeFeedbackPreferences";
import styles from "./SettingsPanel.module.css";

/**
 * Profile-local pacing preference: after a rating, keep the chosen grading
 * button highlighted for this many milliseconds before the next card appears,
 * while the review and next-card loading run immediately in the background.
 * The Review panel subscribes to the same module.
 */
export function GradeFeedbackSettingsSection() {
  const [delayMs, setDelayMs] = useState(getGradeFeedbackDelay);
  // A clamped value (for example 5000 → 2000) remounts the draft so the
  // input shows what was actually saved instead of the out-of-range draft.
  const [inputRevision, setInputRevision] = useState(0);

  useEffect(
    () => subscribeGradeFeedbackDelay(() => setDelayMs(getGradeFeedbackDelay())),
    [],
  );

  return (
    <section className={styles.block} data-testid="grade-feedback-settings">
      <h2>Grade confirmation</h2>
      <p className={styles.blockHint}>
        After a rating, briefly highlight the grading button you chose so you
        can confirm it before the next card appears. The review is saved and
        the next card is prepared immediately; only showing the next card waits
        for this delay.
      </p>
      <div className={styles.row}>
        <label>
          Highlight duration (ms)
          <NumberInput
            key={inputRevision}
            min={0}
            max={MAX_GRADE_FEEDBACK_DELAY_MS}
            step={50}
            value={delayMs}
            fallback={DEFAULT_GRADE_FEEDBACK_DELAY_MS}
            data-testid="grade-feedback-delay"
            onChange={(value) => {
              const saved = saveGradeFeedbackDelay(value);
              setDelayMs(saved);
              if (saved !== value) {
                setInputRevision((revision) => revision + 1);
              }
            }}
          />
        </label>
      </div>
      <p className={styles.hint}>
        Default 300 ms, maximum {MAX_GRADE_FEEDBACK_DELAY_MS} ms. Set 0 to turn
        the highlight off and advance immediately. Applies to the four grades
        in Review; Skip, undo, and other actions are unaffected. This choice
        stays in this browser profile and saves immediately.
      </p>
    </section>
  );
}
