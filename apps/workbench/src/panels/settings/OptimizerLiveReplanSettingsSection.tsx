import { useEffect, useState } from "react";

import { HelpButton } from "../../shell/HelpButton";
import {
  getOptimizerLiveReplan,
  MAX_OPTIMIZER_LIVE_REPLAN_INTERVAL,
  MIN_OPTIMIZER_LIVE_REPLAN_INTERVAL,
  saveOptimizerLiveReplan,
  subscribeOptimizerLiveReplan,
} from "../../shell/optimizerLiveReplanPreference";
import styles from "./SettingsPanel.module.css";

/**
 * Profile-local opt-in: refresh the Exam optimized queue while reviewing.
 * Off by default; the budget window never changes.
 */
export function OptimizerLiveReplanSettingsSection() {
  const [preference, setPreference] = useState(getOptimizerLiveReplan);

  useEffect(
    () =>
      subscribeOptimizerLiveReplan(() =>
        setPreference(getOptimizerLiveReplan()),
      ),
    [],
  );

  const update = (next: typeof preference) =>
    setPreference(saveOptimizerLiveReplan(next));

  return (
    <section className={styles.block} data-testid="optimizer-live-replan-settings">
      <h2>
        Exam queue refresh{" "}
        <HelpButton
          topic="exam-planner"
          hint="Refresh the exam queue from a new plan while reviewing."
          subject="exam queue refresh"
        />
      </h2>
      <p className={styles.blockHint}>
        While an Exam optimized session runs, build a fresh plan in the
        background and adopt its card order without ending the session. The
        attempt budget and its cumulative used count never reset.
      </p>
      <div className={styles.checkboxGrid}>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            data-testid="optimizer-live-replan-toggle"
            checked={preference.enabled}
            onChange={(event) =>
              update({ ...preference, enabled: event.target.checked })
            }
          />
          <span>Refresh the exam queue while reviewing</span>
        </label>
      </div>
      <div className={styles.row}>
        <label>
          Refresh every N attempts
          <input
            type="number"
            data-testid="optimizer-live-replan-interval"
            min={MIN_OPTIMIZER_LIVE_REPLAN_INTERVAL}
            max={MAX_OPTIMIZER_LIVE_REPLAN_INTERVAL}
            value={preference.attemptInterval}
            disabled={!preference.enabled}
            onChange={(event) =>
              update({
                ...preference,
                attemptInterval: Number(event.target.value),
              })
            }
          />
        </label>
      </div>
      <p className={styles.hint}>
        Off by default. The queue also refreshes when the current plan is more
        than 20 minutes old. This choice stays in this browser profile and saves
        immediately.
      </p>
    </section>
  );
}
