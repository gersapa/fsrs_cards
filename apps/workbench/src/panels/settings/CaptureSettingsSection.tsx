import { useState } from "react";

import { HelpButton } from "../../shell/HelpButton";
import {
  getCapturePreferences,
  saveCapturePreferences,
  type CapturePreferences,
} from "../../noteTypes/capturePreferences";
import styles from "./SettingsPanel.module.css";

/** Profile-local toggles for the Fast Add and note-editor capture shortcuts. */
export function CaptureSettingsSection() {
  const [prefs, setPrefs] = useState<CapturePreferences>(() =>
    getCapturePreferences(),
  );

  function update(patch: Partial<CapturePreferences>) {
    setPrefs(saveCapturePreferences({ ...prefs, ...patch }));
  }

  return (
    <section
      className={styles.block}
      data-testid="capture-settings"
      data-settings-section="capture"
    >
      <h2>
        Capture shortcuts{" "}
        <HelpButton
          topic="capture-shortcuts"
          hint="Turn ==answer|hint== into a cloze and split question::answer into the first two fields."
          subject="capture shortcuts"
        />
      </h2>
      <p className={styles.blockHint}>
        Shortcuts shared by Fast Add and the note editor. They stay in this
        browser profile.
      </p>
      <div className={styles.checkboxGrid}>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            checked={prefs.clozeSugar}
            onChange={(event) =>
              update({ clozeSugar: event.target.checked })
            }
          />
          <span>
            Turn <code>==answer|hint==</code> into a cloze deletion
          </span>
        </label>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            checked={prefs.splitShortcut}
            onChange={(event) =>
              update({ splitShortcut: event.target.checked })
            }
          />
          <span>
            Split <code>question::answer</code> into the first two fields
          </span>
        </label>
      </div>
      <p className={styles.hint}>
        The cloze shortcut converts while you type, and switches a new note to
        Cloze when it is safe. The Q/A split runs when you paste or save; a line
        containing only <code>::</code> separates a multiline question from its
        answer. Use <code>\==</code> or <code>\::</code> to keep either marker
        literal.
      </p>
    </section>
  );
}
