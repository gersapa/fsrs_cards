import { useEffect, useState } from "react";

import {
  GRADING_BUTTON_STYLE_STORAGE_KEY,
  getGradingButtonStyle,
  saveGradingButtonStyle,
  subscribeGradingButtonStyle,
  type GradingButtonStyle,
} from "../../theme/gradingButtons";
import gradingStyles from "../../theme/gradingButtons.module.css";
import styles from "./SettingsPanel.module.css";

interface StyleOption {
  id: GradingButtonStyle;
  label: string;
  note: string;
  className: string;
}

const OPTIONS: readonly StyleOption[] = [
  {
    id: "tinted-fill",
    label: "Tinted fill",
    note: "A 22% rating hue over the surface. The strongest of the three.",
    className: gradingStyles.tint ?? "",
  },
  {
    id: "soft-wash",
    label: "Soft wash",
    note: "A 10% tint plus a colored dot. The quiet default.",
    className: gradingStyles.wash ?? "",
  },
  {
    id: "tinted-outline",
    label: "Tinted outline",
    note: "Neutral fill, colored border and label. The quietest colored option.",
    className: gradingStyles.outline ?? "",
  },
];

const PREVIEW = [
  { rating: 1, label: "Again", interval: "10m" },
  { rating: 2, label: "Hard", interval: "15m" },
  { rating: 3, label: "Good", interval: "8d" },
  { rating: 4, label: "Easy", interval: "28d" },
] as const;

/** Profile-local color style for Review's four grading buttons. */
export function GradingButtonSettingsSection() {
  const [style, setStyle] = useState(getGradingButtonStyle);

  useEffect(() => {
    const sync = () => setStyle(getGradingButtonStyle());
    const off = subscribeGradingButtonStyle(sync);
    const onStorage = (event: StorageEvent) => {
      if (
        event.key !== null &&
        !event.key.endsWith(GRADING_BUTTON_STYLE_STORAGE_KEY)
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

  function change(value: GradingButtonStyle) {
    setStyle(saveGradingButtonStyle(value));
  }

  return (
    <section className={styles.block} data-testid="grading-button-settings">
      <h2>Grading buttons</h2>
      <p className={styles.blockHint}>
        How the four rating buttons use the Again/Hard/Good/Easy hues, and how
        the single Next card / Show answer action follows the same treatment
        with the theme accent. The choice is saved in your profile and is
        independent of the color theme; the hues mix with the active theme
        surfaces.
      </p>
      <div
        className={styles.gradingOptions}
        role="radiogroup"
        aria-label="Grading button style"
      >
        {OPTIONS.map((option) => (
          <label
            key={option.id}
            className={`${styles.gradingOption} ${
              style === option.id ? styles.gradingOptionSelected : ""
            }`}
          >
            <span className={styles.gradingOptionHead}>
              <input
                type="radio"
                name="grading-button-style"
                value={option.id}
                checked={style === option.id}
                data-testid={`grading-style-${option.id}`}
                onChange={() => change(option.id)}
              />
              <span>{option.label}</span>
            </span>
            <span className={styles.gradingOptionNote}>{option.note}</span>
            <span
              className={`${styles.gradingPreview} ${gradingStyles.grading} ${option.className}`}
              aria-hidden="true"
            >
              {PREVIEW.map((item) => (
                <span
                  key={item.rating}
                  className={styles.gradingChip}
                  data-rating={item.rating}
                >
                  <span>{item.label}</span>
                  <small>{item.interval}</small>
                </span>
              ))}
              <span className={styles.gradingSingle} data-action="true">
                <span>Show answer</span>
              </span>
            </span>
          </label>
        ))}
      </div>
    </section>
  );
}
