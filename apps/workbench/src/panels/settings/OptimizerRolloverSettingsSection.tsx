import { useEffect, useState } from "react";

import { HelpButton } from "../../shell/HelpButton";
import {
  getOptimizerAutoRollover,
  saveOptimizerAutoRollover,
  subscribeOptimizerAutoRollover,
} from "../../shell/optimizerRolloverPreference";
import styles from "./SettingsPanel.module.css";

/**
 * Profile-local opt-in: roll an expired exam session into today's plan when a
 * review crosses the study-day boundary. Off by default.
 */
export function OptimizerRolloverSettingsSection() {
  const [enabled, setEnabled] = useState(getOptimizerAutoRollover);

  useEffect(
    () =>
      subscribeOptimizerAutoRollover(() =>
        setEnabled(getOptimizerAutoRollover()),
      ),
    [],
  );

  return (
    <section className={styles.block} data-testid="optimizer-rollover-settings">
      <h2>
        Exam session rollover{" "}
        <HelpButton
          topic="exam-planner"
          hint="Automatically end an expired exam session and start today's plan."
          subject="exam session rollover"
        />
      </h2>
      <p className={styles.blockHint}>
        When a review crosses the study-day boundary, end the expired exam
        session, refresh the plan once, and start today&apos;s exam session.
        The rejected grade is not replayed.
      </p>
      <div className={styles.checkboxGrid}>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            data-testid="optimizer-auto-rollover-toggle"
            checked={enabled}
            onChange={(event) =>
              setEnabled(saveOptimizerAutoRollover(event.target.checked))
            }
          />
          <span>
            Roll over an exam session automatically at the study-day change
          </span>
        </label>
      </div>
      <p className={styles.hint}>
        Off by default. When off, the status bar asks you to reopen Exam
        optimized. This choice stays in this browser profile and saves
        immediately.
      </p>
    </section>
  );
}
