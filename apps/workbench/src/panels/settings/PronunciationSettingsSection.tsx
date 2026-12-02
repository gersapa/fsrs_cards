import { useEffect, useMemo, useState } from "react";
import type { PronunciationStatusOut } from "@fsrs-cards/api-client";

import { HelpButton } from "../../shell/HelpButton";
import { useServices } from "../../shell/PanelServicesContext";
import { playPronunciation, stopPronunciation } from "../../shell/pronunciationPlayback";
import {
  getPronunciationPreferences,
  savePronunciationPreferences,
  subscribePronunciationPreferences,
  type PronunciationPreferences,
} from "../../shell/pronunciationPreferences";
import { pronunciationUnavailableHint } from "../../shell/pronunciation";
import styles from "./SettingsPanel.module.css";

const SAMPLE_TEXT = "myocardial infarction";

/** Profile-local controls for the Review Pronunciation Helper. */
export function PronunciationSettingsSection() {
  const { client } = useServices();
  const [preferences, setPreferences] = useState<PronunciationPreferences>(
    getPronunciationPreferences,
  );
  const [status, setStatus] = useState<PronunciationStatusOut | null>(null);
  const [statusFailed, setStatusFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => subscribePronunciationPreferences(() => {
    setPreferences(getPronunciationPreferences());
  }), []);

  useEffect(() => {
    let cancelled = false;
    client
      .getPronunciationStatus()
      .then((next) => {
        if (!cancelled) {
          setStatus(next);
          setStatusFailed(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStatus(null);
          setStatusFailed(true);
        }
      });
    return () => {
      cancelled = true;
      stopPronunciation();
    };
  }, [client]);

  const languages = useMemo(() => {
    const seen = new Map<string, string>();
    for (const voice of status?.voices ?? []) {
      if (!seen.has(voice.language)) {
        seen.set(voice.language, voice.language);
      }
    }
    return [...seen.values()];
  }, [status]);

  const voices = useMemo(
    () =>
      (status?.voices ?? []).filter(
        (voice) =>
          voice.language === preferences.language ||
          voice.language.startsWith(`${preferences.language}-`),
      ),
    [preferences.language, status],
  );

  function update(patch: Partial<PronunciationPreferences>) {
    setPreferences(savePronunciationPreferences(patch));
    setError(null);
  }

  function chooseLanguage(language: string) {
    const first = status?.voices.find(
      (voice) =>
        voice.language === language ||
        voice.language.startsWith(`${language}-`),
    );
    update({ language, voiceId: first?.id ?? null });
  }

  const unavailable = status === null || !status.available;
  const selectedVoiceId =
    voices.find((voice) => voice.id === preferences.voiceId)?.id ??
    voices[0]?.id ??
    "";

  async function test() {
    const voiceId = selectedVoiceId;
    if (!voiceId) {
      setError("Install a voice for this language before testing.");
      return;
    }
    setTesting(true);
    setError(null);
    try {
      const audio = await client.synthesizePronunciation({
        text: SAMPLE_TEXT,
        voice_id: voiceId,
      });
      await playPronunciation(audio, preferences.rate);
    } catch (caught) {
      setError(
        caught instanceof DOMException && caught.name === "NotAllowedError"
          ? "Click again to allow audio playback."
          : caught instanceof Error && caught.message
            ? caught.message
            : "The local speech engine could not pronounce the sample.",
      );
    } finally {
      setTesting(false);
    }
  }

  return (
    <section
      className={styles.block}
      data-testid="pronunciation-settings"
      data-settings-section="pronunciation"
    >
      <h2>
        Pronunciation{" "}
        <HelpButton
          topic="settings"
          hint="Speak a word or selection in Review with a local voice."
          subject="the Pronunciation Helper"
        />
      </h2>
      <p className={styles.blockHint}>
        Ctrl/Cmd + double-click a word in Review, or select text and choose
        Pronounce. Audio is generated on this device by an installed local
        voice; nothing is sent to a service.
      </p>

      <div className={styles.checkboxGrid}>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            data-testid="pronunciation-enabled"
            checked={preferences.enabled}
            onChange={(event) => update({ enabled: event.target.checked })}
          />
          <span>Enable the Pronunciation Helper in Review</span>
        </label>
      </div>

      <div className={styles.row}>
        <label>
          Language
          <select
            value={preferences.language}
            data-testid="pronunciation-language"
            disabled={languages.length === 0}
            onChange={(event) => chooseLanguage(event.target.value)}
          >
            {languages.length === 0 ? (
              <option value={preferences.language}>English</option>
            ) : (
              languages.map((language) => (
                <option key={language} value={language}>
                  {language}
                </option>
              ))
            )}
          </select>
        </label>
        <label>
          Voice
          <select
            value={selectedVoiceId}
            data-testid="pronunciation-voice"
            disabled={voices.length === 0}
            onChange={(event) => update({ voiceId: event.target.value })}
          >
            {voices.length === 0 ? (
              <option value="">No voice installed</option>
            ) : (
              voices.map((voice) => (
                <option key={voice.id} value={voice.id}>
                  {voice.name}
                </option>
              ))
            )}
          </select>
        </label>
      </div>

      <label className={styles.row}>
        Speed {preferences.rate.toFixed(1)}×
        <input
          type="range"
          min={0.5}
          max={2}
          step={0.1}
          value={preferences.rate}
          onChange={(event) => update({ rate: Number(event.target.value) })}
        />
      </label>

      <div className={styles.row}>
        <button
          type="button"
          className={styles.primary}
          data-testid="pronunciation-test"
          onClick={() => void test()}
          disabled={testing || unavailable || voices.length === 0}
        >
          {testing ? "Preparing…" : "Test pronunciation"}
        </button>
      </div>

      {statusFailed ? (
        <p className={styles.hint}>
          Pronunciation is unavailable. Check that the app backend is running.
        </p>
      ) : unavailable ? (
        <p className={styles.hint}>
          {pronunciationUnavailableHint(status)} Add a voice to the
          application&apos;s <code>models/pronunciation</code> folder. See
          Settings help for the download command.
        </p>
      ) : voices.length === 0 ? (
        <p className={styles.hint}>
          No voice is installed for {preferences.language}. Add a voice folder
          under <code>models/pronunciation</code>.
        </p>
      ) : (
        <p className={styles.hint}>
          {voices.length} voice{voices.length === 1 ? "" : "s"} installed.
        </p>
      )}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
