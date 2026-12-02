import { useState } from "react";

import {
  DEFAULT_QUICK_SEARCH_PREFS,
  getQuickSearchPrefs,
  saveQuickSearchPrefs,
  type QuickSearchPrefs,
} from "../../shell/quickSearchPreferences";
import { HelpButton } from "../../shell/HelpButton";
import { NumberInput } from "../../shell/NumberInput";
import styles from "./SettingsPanel.module.css";

/** Profile-local preferences for the middle-pane Quick Search panel. */
export function QuickSearchSettingsSection() {
  const [prefs, setPrefs] = useState<QuickSearchPrefs>(() =>
    getQuickSearchPrefs(),
  );

  function update(patch: Partial<QuickSearchPrefs>) {
    setPrefs(saveQuickSearchPrefs({ ...prefs, ...patch }));
  }

  return (
    <section className={styles.block} data-testid="quick-search-settings">
      <h2>
        Quick search tool{" "}
        <HelpButton
          topic="browse"
          subject="Quick search settings"
          hint="Row count, preview delay, and preview width for Quick Search."
        />
      </h2>
      <p className={styles.blockHint}>
        The compact middle-pane search available from the Decks sidebar's
        Search action. These preferences stay in this browser profile.
      </p>
      <div className={styles.row}>
        <label>
          Rows shown
          <NumberInput
            min={1}
            max={20}
            value={prefs.rowsShown}
            fallback={DEFAULT_QUICK_SEARCH_PREFS.rowsShown}
            onChange={(value) => update({ rowsShown: value })}
          />
        </label>
        <label>
          Hover preview delay (ms)
          <NumberInput
            min={0}
            max={2000}
            step={50}
            value={prefs.hoverDelayMs}
            fallback={DEFAULT_QUICK_SEARCH_PREFS.hoverDelayMs}
            onChange={(value) => update({ hoverDelayMs: value })}
          />
        </label>
        <label>
          Thumbnail width (px)
          <NumberInput
            min={200}
            max={400}
            step={10}
            value={prefs.thumbnailWidth}
            fallback={DEFAULT_QUICK_SEARCH_PREFS.thumbnailWidth}
            onChange={(value) => update({ thumbnailWidth: value })}
          />
        </label>
      </div>
      <p className={styles.hint}>
        Rows shown is 1–20 and defaults to 10. A hover delay of 0 turns the
        front-card preview off. Changes save immediately.
      </p>
    </section>
  );
}
