import { useState } from "react";

import {
  PAGE_SIZE_OPTIONS,
  getSearchPrefs,
  saveSearchPrefs,
  type SearchPrefs,
} from "../../shell/searchPreferences";
import styles from "./SettingsPanel.module.css";

/** Profile-local Browser and semantic-search preferences. */
export function BrowserSearchSettingsSection() {
  const [prefs, setPrefs] = useState<SearchPrefs>(() => getSearchPrefs());

  function update(patch: Partial<SearchPrefs>) {
    setPrefs(saveSearchPrefs({ ...prefs, ...patch }));
  }

  return (
    <section className={styles.block} data-testid="browser-search-settings">
      <h2>Browser search</h2>
      <p className={styles.blockHint}>
        These preferences stay in this browser profile. They do not change the
        library or the scheduler.
      </p>
      <div className={styles.row}>
        <label>
          Semantic results (notes)
          <input
            type="number"
            min={1}
            max={100}
            value={prefs.semanticLimit}
            onChange={(event) =>
              update({ semanticLimit: Number(event.target.value) })
            }
          />
        </label>
        <label>
          Minimum similarity (%)
          <input
            type="number"
            min={0}
            max={90}
            step={5}
            value={prefs.minSimilarity}
            onChange={(event) =>
              update({ minSimilarity: Number(event.target.value) })
            }
          />
        </label>
        <label>
          Cards per page
          <select
            value={prefs.pageSize}
            onChange={(event) =>
              update({ pageSize: Number(event.target.value) })
            }
          >
            {PAGE_SIZE_OPTIONS.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
        <label>
          Index batch size
          <input
            type="number"
            min={25}
            max={200}
            step={25}
            value={prefs.indexBatchSize}
            onChange={(event) =>
              update({ indexBatchSize: Number(event.target.value) })
            }
          />
        </label>
        <label>
          <input
            type="checkbox"
            data-testid="semantic-auto-index-toggle"
            checked={prefs.autoIndexEnabled}
            onChange={(event) =>
              update({ autoIndexEnabled: event.target.checked })
            }
          />
          Keep the semantic index updated automatically
        </label>
      </div>
      <p className={styles.hint}>
        Semantic results is how many closest notes the Browser asks for (1–100,
        default 40); its cards fill the table. Minimum similarity hides weaker
        matches; 0 turns it off. Cards per page and the Quick Search row limit
        change how much is shown, not what matches. Index batch size is 25–200;
        larger finishes sooner but each step takes longer. Automatic maintenance
        indexes a few notes at a time after a minute of inactivity, pauses for
        active reviews, and never runs while the setting is off. Changes save
        immediately.
      </p>
    </section>
  );
}
