import { useState } from "react";

import {
  loadFilterRowLimit,
  saveFilterRowLimit,
} from "../../shell/filterRowLimit";
import {
  DEFAULT_SEARCH_PREFS,
  PAGE_SIZE_OPTIONS,
  getSearchPrefs,
  saveSearchPrefs,
  type SearchPrefs,
} from "../../shell/searchPreferences";
import { HelpButton } from "../../shell/HelpButton";
import { NumberInput } from "../../shell/NumberInput";
import styles from "./SettingsPanel.module.css";

/** Profile-local Browser and semantic-search preferences. */
export function BrowserSearchSettingsSection() {
  const [prefs, setPrefs] = useState<SearchPrefs>(() => getSearchPrefs());
  const [filterRowLimit, setFilterRowLimit] = useState(() =>
    loadFilterRowLimit(),
  );

  function update(patch: Partial<SearchPrefs>) {
    setPrefs(saveSearchPrefs({ ...prefs, ...patch }));
  }

  return (
    <section className={styles.block} data-testid="browser-search-settings">
      <h2>
        Browser search{" "}
        <HelpButton
          topic="browse"
          subject="Browser search settings"
          hint="Live search, match case, and the semantic search index."
        />
      </h2>
      <p className={styles.blockHint}>
        These preferences stay in this browser profile. They do not change the
        library or the scheduler.
      </p>
      <div className={styles.row}>
        <label>
          Semantic results (notes)
          <NumberInput
            min={1}
            max={100}
            value={prefs.semanticLimit}
            fallback={DEFAULT_SEARCH_PREFS.semanticLimit}
            onChange={(value) => update({ semanticLimit: value })}
          />
        </label>
        <label>
          Minimum similarity (%)
          <NumberInput
            min={0}
            max={90}
            step={5}
            value={prefs.minSimilarity}
            fallback={DEFAULT_SEARCH_PREFS.minSimilarity}
            onChange={(value) => update({ minSimilarity: value })}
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
          Row preview delay (ms)
          <NumberInput
            min={200}
            max={2000}
            step={50}
            data-testid="browse-hover-preview-delay"
            value={prefs.hoverPreviewDelayMs}
            fallback={DEFAULT_SEARCH_PREFS.hoverPreviewDelayMs}
            onChange={(value) => update({ hoverPreviewDelayMs: value })}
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
        <label>
          Filter rows
          <select
            value={filterRowLimit}
            data-testid="browse-filter-row-limit"
            onChange={(event) => {
              setFilterRowLimit(
                saveFilterRowLimit(Number(event.target.value)),
              );
            }}
          >
            {Array.from({ length: 16 }, (_, index) => index + 5).map(
              (limit) => (
                <option key={limit} value={limit}>
                  {limit}
                </option>
              ),
            )}
          </select>
        </label>
      </div>
      <p className={styles.hint}>
        Semantic results is how many closest notes the Browser asks for (1–100,
        default 40); its cards fill the table. Minimum similarity hides weaker
        matches; 0 turns it off. Cards per page and the Quick Search row limit
        change how much is shown, not what matches. Row preview delay is how long
        the pointer rests on a Browser row before its answer-side thumbnail
        appears (200–2000 ms, default 800). Automatic maintenance indexes
        a few notes at a time after a minute of inactivity, pauses for active
        reviews, and never runs while the setting is off. Manual builds from
        Browser use a larger batch. Filter rows caps the docked filter strip at
        5–20 rows (default 10). Changes save immediately.
      </p>
    </section>
  );
}
