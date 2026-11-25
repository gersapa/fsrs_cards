import { useEffect, useState } from "react";

import {
  CARD_FONT_SCALE_STORAGE_KEY,
  DEFAULT_CARD_FONT_SCALE,
  MAX_CARD_FONT_SCALE,
  MIN_CARD_FONT_SCALE,
  loadCardFontScale,
  saveCardFontScale,
} from "../../theme/cardFontScale";
import styles from "./SettingsPanel.module.css";

const MIN_PERCENT = Math.round(MIN_CARD_FONT_SCALE * 100);
const MAX_PERCENT = Math.round(MAX_CARD_FONT_SCALE * 100);
const DEFAULT_PERCENT = Math.round(DEFAULT_CARD_FONT_SCALE * 100);

/** Profile-local starting size for card text on the front and back. */
export function CardTypographySettingsSection() {
  const [percent, setPercent] = useState(() =>
    Math.round(loadCardFontScale() * 100),
  );

  useEffect(() => {
    function sync() {
      setPercent(Math.round(loadCardFontScale() * 100));
    }
    function syncFromStorage(event: StorageEvent) {
      if (
        event.key !== null &&
        !event.key.endsWith(CARD_FONT_SCALE_STORAGE_KEY)
      ) {
        return;
      }
      sync();
    }
    document.addEventListener("fsrs-cards:card-font-scale-changed", sync);
    window.addEventListener("storage", syncFromStorage);
    return () => {
      document.removeEventListener(
        "fsrs-cards:card-font-scale-changed",
        sync,
      );
      window.removeEventListener("storage", syncFromStorage);
    };
  }, []);

  function change(value: number) {
    setPercent(Math.round(saveCardFontScale(value / 100) * 100));
  }

  return (
    <section
      className={styles.block}
      data-testid="card-font-scale-settings"
    >
      <h2>Card text size</h2>
      <p className={styles.blockHint}>
        The starting size for card text on the front and back. 100% is the
        normal size; a note type&apos;s own CSS can still override it.
      </p>
      <div className={styles.row}>
        <label>
          Text size
          <span className={styles.threshold}>
            <input
              type="range"
              data-testid="card-font-scale"
              aria-label="Card text size"
              aria-valuetext={`${percent}%`}
              min={MIN_PERCENT}
              max={MAX_PERCENT}
              step={5}
              value={percent}
              onChange={(event) => change(Number(event.target.value))}
            />
            <span>{percent}%</span>
          </span>
        </label>
      </div>
      <button
        type="button"
        className={styles.ghost}
        disabled={percent === DEFAULT_PERCENT}
        onClick={() => change(DEFAULT_PERCENT)}
      >
        Reset to 100%
      </button>
    </section>
  );
}
