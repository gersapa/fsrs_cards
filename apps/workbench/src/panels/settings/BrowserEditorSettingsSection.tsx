import type { SettingsOut } from "@fsrs-cards/api-client";
import { useEffect, useState } from "react";

import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import styles from "./SettingsPanel.module.css";

/** The account-level default for the Browser's embedded card editor. */
export function BrowserEditorSettingsSection({
  settings,
  onSaved,
}: {
  settings: SettingsOut;
  onSaved: (settings: SettingsOut) => void;
}) {
  const { client, events } = useServices();
  const saved = settings.browser.editor_open;
  // The checkbox reflects the click immediately; the PATCH settles behind it.
  const [editorOpen, setEditorOpen] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    setEditorOpen(saved);
  }, [saved]);

  async function save(next: boolean) {
    setEditorOpen(next);
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await client.updateSettings({
        version: settings.version,
        browser: { editor_open: next },
      });
      onSaved(updated);
      setMessage(
        next
          ? "The Browser will open with the card editor."
          : "The Browser will open without the card editor.",
      );
      events.emit("settings.changed", {});
    } catch (caught) {
      setEditorOpen(saved);
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not save the Browser editor setting.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.block} data-testid="browser-editor-settings">
      <h2>
        Browser editor{" "}
        <HelpButton
          topic="browse"
          subject="Browser editor settings"
          hint="Whether the Browser opens its embedded editor by default."
        />
      </h2>
      <p className={styles.hint}>
        The card editor pane starts hidden when the Browser opens. Turn this on
        to open it with the Browser. The choice is kept with your account, so it
        applies wherever you sign in. The Browser's own pane toggle still shows
        or hides the editor at any time.
      </p>
      <div className={styles.row}>
        <label>
          <input
            type="checkbox"
            checked={editorOpen}
            disabled={busy}
            data-testid="browser-editor-open"
            onChange={(event) => void save(event.target.checked)}
          />
          Open the card editor when the Browser opens
        </label>
      </div>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {message ? <p className={styles.message}>{message}</p> : null}
    </section>
  );
}
