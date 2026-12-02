import type { SettingsOut } from "@fsrs-cards/api-client";
import { useState } from "react";

import { HelpButton } from "../../shell/HelpButton";
import { NumberInput } from "../../shell/NumberInput";
import { useServices } from "../../shell/PanelServicesContext";
import styles from "./SettingsPanel.module.css";
import {
  clampSuggestionDraft,
  draftFromSettings,
  draftToSettings,
  MAX_DECKS,
  MAX_PERCENT,
  MAX_TAGS,
  MIN_DECKS,
  MIN_PERCENT,
  MIN_TAGS,
  SUGGESTION_DEFAULTS,
  type SuggestionSettingsDraft,
} from "./suggestionSettings";

export function SuggestionSettingsSection({
  settings,
  onSaved,
}: {
  settings: SettingsOut;
  onSaved: (settings: SettingsOut) => void;
}) {
  const { client, events } = useServices();
  const [draft, setDraft] = useState<SuggestionSettingsDraft>(() =>
    draftFromSettings(settings),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  function update<K extends keyof SuggestionSettingsDraft>(
    key: K,
    value: SuggestionSettingsDraft[K],
  ) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  async function save() {
    const clamped = clampSuggestionDraft(draft);
    setDraft(clamped);
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await client.updateSettings({
        version: settings.version,
        suggestions: draftToSettings(clamped),
      });
      onSaved(updated);
      setDraft(draftFromSettings(updated));
      setMessage("Saved Fast Add suggestions.");
      events.emit("settings.changed", {});
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not save the suggestion settings.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.block} data-testid="suggestion-settings">
      <h2>
        Fast Add suggestions{" "}
        <HelpButton
          topic="fast-add"
          subject="Fast Add suggestions"
          hint="Tag and deck suggestion caps and minimum similarity for Fast Add."
        />
      </h2>
      <p className={styles.hint}>
        Tag and deck chips consider up to 100 nearby notes. Minimum similarity is
        the absolute match against the draft. The deck hint is advisory and never
        moves the note by itself.
      </p>
      <div className={styles.row}>
        <label>
          Maximum tag suggestions
          <NumberInput
            min={MIN_TAGS}
            max={MAX_TAGS}
            step={1}
            value={draft.maxTags}
            data-testid="suggestion-max-tags"
            fallback={SUGGESTION_DEFAULTS.max_tags}
            onChange={(value) => update("maxTags", value)}
          />
        </label>
        <label>
          Tag minimum similarity (%)
          <NumberInput
            min={MIN_PERCENT}
            max={MAX_PERCENT}
            step={1}
            value={draft.tagMinPercent}
            data-testid="suggestion-tag-min"
            fallback={Math.round(SUGGESTION_DEFAULTS.tag_min_similarity * 100)}
            onChange={(value) => update("tagMinPercent", value)}
          />
        </label>
        <label>
          Maximum deck suggestions
          <NumberInput
            min={MIN_DECKS}
            max={MAX_DECKS}
            step={1}
            value={draft.maxDecks}
            data-testid="suggestion-max-decks"
            fallback={SUGGESTION_DEFAULTS.max_decks}
            onChange={(value) => update("maxDecks", value)}
          />
        </label>
        <label>
          Deck minimum similarity (%)
          <NumberInput
            min={MIN_PERCENT}
            max={MAX_PERCENT}
            step={1}
            value={draft.deckMinPercent}
            data-testid="suggestion-deck-min"
            fallback={Math.round(SUGGESTION_DEFAULTS.deck_min_similarity * 100)}
            onChange={(value) => update("deckMinPercent", value)}
          />
        </label>
      </div>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {message ? <p className={styles.message}>{message}</p> : null}
      <button
        className={styles.primary}
        type="button"
        disabled={busy}
        data-testid="suggestion-save"
        onClick={() => void save()}
      >
        {busy ? "Saving…" : "Save suggestions"}
      </button>
    </section>
  );
}
