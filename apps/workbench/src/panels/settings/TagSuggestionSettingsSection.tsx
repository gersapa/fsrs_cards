import { useState } from "react";

import {
  getTagSuggestionPrefs,
  saveTagSuggestionPrefs,
  type TagSuggestionPrefs,
} from "../../tagSuggestions/tagSuggestionPreferences";
import { HelpButton } from "../../shell/HelpButton";
import styles from "./SettingsPanel.module.css";

/** Profile-local preference for suggested tag chips in the note editor. */
export function TagSuggestionSettingsSection() {
  const [prefs, setPrefs] = useState<TagSuggestionPrefs>(
    getTagSuggestionPrefs,
  );

  return (
    <section
      className={styles.block}
      data-testid="editor-tag-suggestion-settings"
    >
      <h2>
        Note editor tag suggestions{" "}
        <HelpButton
          topic="note-editor"
          subject="note editor tag suggestions"
          hint="Show suggested tag chips below the editor's Tags input."
        />
      </h2>
      <p className={styles.blockHint}>
        Show semantic tag chips below the Tags bar in the Notes panel and both
        Browser editors. Clicking a chip adds it; tags already in the note are
        hidden. Fast Add keeps its own suggestion behavior. This preference
        stays in this browser profile.
      </p>
      <div className={styles.checkboxGrid}>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            data-testid="editor-tag-suggestion-toggle"
            checked={prefs.editorChips}
            onChange={(event) =>
              setPrefs(
                saveTagSuggestionPrefs({
                  ...prefs,
                  editorChips: event.target.checked,
                }),
              )
            }
          />
          <span>Show suggested tag chips in the note editor</span>
        </label>
      </div>
      <p className={styles.hint}>
        Chips add a tag only when clicked. Changes save immediately.
      </p>
    </section>
  );
}
