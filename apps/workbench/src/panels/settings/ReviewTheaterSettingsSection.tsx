import { useEffect, useState } from "react";

import {
  DEFAULT_REVIEW_THEATER,
  REVIEW_THEATER_STORAGE_KEY,
  getReviewTheaterPreferences,
  resetReviewTheaterPreferences,
  saveReviewTheaterPreferences,
  subscribeReviewTheaterPreferences,
} from "../../shell/reviewTheaterPreferences";
import styles from "./SettingsPanel.module.css";

/** Profile-local appearance for Review's floating Theater window. */
export function ReviewTheaterSettingsSection() {
  const [preferences, setPreferences] = useState(getReviewTheaterPreferences);

  useEffect(() => {
    const sync = () => setPreferences(getReviewTheaterPreferences());
    const off = subscribeReviewTheaterPreferences(sync);
    const onStorage = (event: StorageEvent) => {
      if (
        event.key !== null &&
        !event.key.endsWith(REVIEW_THEATER_STORAGE_KEY)
      ) {
        return;
      }
      sync();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      off();
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return (
    <section className={styles.block} data-testid="review-theater-settings">
      <h2>Review theater</h2>
      <p className={styles.blockHint}>
        Theater opens Review in a movable, resizable borderless window centered
        on screen. The dark scrim behind it keeps the rest of the workbench out
        of the way.
      </p>
      <div className={styles.row}>
        <label>
          Backdrop transparency
          <span className={styles.threshold}>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={preferences.backdropTransparency}
              aria-valuetext={`${preferences.backdropTransparency}%`}
              data-testid="review-theater-transparency"
              onChange={(event) =>
                setPreferences(
                  saveReviewTheaterPreferences({
                    backdropTransparency: Number(event.target.value),
                  }),
                )
              }
            />
            <span>{preferences.backdropTransparency}%</span>
          </span>
        </label>
      </div>
      <div className={styles.row}>
        <label>
          Maximum width
          <span className={styles.threshold}>
            <input
              type="range"
              min={30}
              max={95}
              step={5}
              value={preferences.maxWidthPercent}
              aria-valuetext={`${preferences.maxWidthPercent}% of the screen`}
              data-testid="review-theater-max-width"
              onChange={(event) =>
                setPreferences(
                  saveReviewTheaterPreferences({
                    maxWidthPercent: Number(event.target.value),
                  }),
                )
              }
            />
            <span>{preferences.maxWidthPercent}%</span>
          </span>
        </label>
      </div>
      <button
        type="button"
        className={styles.ghost}
        disabled={
          preferences.backdropTransparency ===
            DEFAULT_REVIEW_THEATER.backdropTransparency &&
          preferences.maxWidthPercent === DEFAULT_REVIEW_THEATER.maxWidthPercent
        }
        onClick={() => setPreferences(resetReviewTheaterPreferences())}
      >
        Reset to defaults
      </button>
    </section>
  );
}
