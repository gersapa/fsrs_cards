import { useEffect, useState } from "react";

import {
  DEFAULT_TAG_SUGGESTION_PREFS,
  MAX_MEDIA_NOTE_LIMIT,
  MAX_MEDIA_SEMANTIC_LIMIT,
  MAX_MEDIA_SEMANTIC_PERCENT,
  MAX_MEDIA_SUGGESTIONS,
  MIN_MEDIA_NOTE_LIMIT,
  MIN_MEDIA_SEMANTIC_LIMIT,
  MIN_MEDIA_SEMANTIC_PERCENT,
  MIN_MEDIA_SUGGESTIONS,
  getTagSuggestionPrefs,
  saveTagSuggestionPrefs,
  subscribeTagSuggestionPrefs,
  type TagSuggestionPrefs,
} from "../../tagSuggestions/tagSuggestionPreferences";
import { HelpButton } from "../../shell/HelpButton";
import styles from "./SettingsPanel.module.css";

const MAX_CHOICES = Array.from(
  { length: MAX_MEDIA_SUGGESTIONS - MIN_MEDIA_SUGGESTIONS + 1 },
  (_value, index) => MIN_MEDIA_SUGGESTIONS + index,
);
const SEMANTIC_LIMIT_CHOICES = Array.from(
  { length: MAX_MEDIA_SEMANTIC_LIMIT - MIN_MEDIA_SEMANTIC_LIMIT + 1 },
  (_value, index) => MIN_MEDIA_SEMANTIC_LIMIT + index,
);
const NOTE_LIMIT_CHOICES = Array.from(
  { length: MAX_MEDIA_NOTE_LIMIT - MIN_MEDIA_NOTE_LIMIT + 1 },
  (_value, index) => MIN_MEDIA_NOTE_LIMIT + index,
);

/** Profile-local controls for Media Library tag suggestions. */
export function MediaTagSuggestionSettingsSection() {
  const [prefs, setPrefs] = useState<TagSuggestionPrefs>(
    getTagSuggestionPrefs,
  );

  useEffect(
    () =>
      subscribeTagSuggestionPrefs(() =>
        setPrefs(getTagSuggestionPrefs()),
      ),
    [],
  );

  function update(patch: Partial<TagSuggestionPrefs>) {
    setPrefs(saveTagSuggestionPrefs({ ...getTagSuggestionPrefs(), ...patch }));
  }

  function reset() {
    setPrefs(
      saveTagSuggestionPrefs({
        ...DEFAULT_TAG_SUGGESTION_PREFS,
        editorChips: getTagSuggestionPrefs().editorChips,
      }),
    );
  }

  const semanticEnabled = prefs.mediaChips && prefs.mediaSemantic;

  return (
    <section
      className={styles.block}
      data-testid="media-tag-suggestion-settings"
    >
      <h2>
        Media Library tag suggestions{" "}
        <HelpButton
          topic="media"
          subject="media tag suggestions"
          hint="Suggestion sources, display caps, and semantic matching for media tags."
        />
      </h2>
      <p className={styles.blockHint}>
        Suggested chips come only from tags already in the Media Library. They
        are advisory: clicking adds a tag to the edit field, and nothing changes
        until Save tags. Lexical evidence (image name, link/alt text, note text,
        and tags on other images in the same notes) is always available; local
        semantic matching is optional. These preferences stay in this browser
        profile.
      </p>

      <div className={styles.checkboxGrid}>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            data-testid="media-tag-suggestion-toggle"
            checked={prefs.mediaChips}
            onChange={(event) =>
              update({ mediaChips: event.target.checked })
            }
          />
          <span>Show suggested tags in the Media Library tag editor</span>
        </label>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            data-testid="media-tag-suggestion-semantic"
            checked={prefs.mediaSemantic}
            disabled={!prefs.mediaChips}
            onChange={(event) =>
              update({ mediaSemantic: event.target.checked })
            }
          />
          <span>Use local semantic matching</span>
        </label>
      </div>

      <div className={styles.row}>
        <label>
          Maximum suggested tags
          <select
            data-testid="media-tag-suggestion-max"
            value={prefs.mediaMaxSuggestions}
            disabled={!prefs.mediaChips}
            onChange={(event) =>
              update({ mediaMaxSuggestions: Number(event.target.value) })
            }
          >
            {MAX_CHOICES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label>
          Semantic similarity threshold
          <span className={styles.threshold}>
            <input
              type="range"
              data-testid="media-tag-suggestion-threshold"
              aria-label="Semantic similarity threshold"
              aria-valuetext={`${prefs.mediaSemanticThreshold}%`}
              min={MIN_MEDIA_SEMANTIC_PERCENT}
              max={MAX_MEDIA_SEMANTIC_PERCENT}
              step={5}
              value={prefs.mediaSemanticThreshold}
              disabled={!semanticEnabled}
              onChange={(event) =>
                update({
                  mediaSemanticThreshold: Number(event.target.value),
                })
              }
            />
            <span>{prefs.mediaSemanticThreshold}%</span>
          </span>
        </label>
        <label>
          Maximum semantic-only suggestions
          <select
            data-testid="media-tag-suggestion-semantic-limit"
            value={prefs.mediaSemanticLimit}
            disabled={!semanticEnabled}
            onChange={(event) =>
              update({ mediaSemanticLimit: Number(event.target.value) })
            }
          >
            {SEMANTIC_LIMIT_CHOICES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label>
          Notes used as context
          <select
            data-testid="media-tag-suggestion-note-limit"
            value={prefs.mediaNoteLimit}
            disabled={!prefs.mediaChips}
            onChange={(event) =>
              update({ mediaNoteLimit: Number(event.target.value) })
            }
          >
            {NOTE_LIMIT_CHOICES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      </div>

      <p className={styles.hint}>
        Semantic-only chips are capped separately, so semantic matches cannot
        crowd out explicit title, note, or co-occurrence evidence. Setting the
        cap to 0 keeps suggestions lexical. Changes save immediately.
      </p>
      <button type="button" className={styles.ghost} onClick={reset}>
        Reset media suggestions
      </button>
    </section>
  );
}
