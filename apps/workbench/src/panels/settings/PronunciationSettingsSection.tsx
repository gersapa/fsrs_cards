import { useEffect, useId, useMemo, useRef, useState } from "react";
import type {
  PronunciationCustomWordOut,
  PronunciationStatusOut,
} from "@fsrs-cards/api-client";

import { HelpButton } from "../../shell/HelpButton";
import { NumberInput } from "../../shell/NumberInput";
import { useServices } from "../../shell/PanelServicesContext";
import {
  beginPronunciationRequest,
  isPronunciationRequestCurrent,
  playPronunciation,
  setPronunciationRate,
  stopPronunciation,
} from "../../shell/pronunciationPlayback";
import {
  getPronunciationPreferences,
  savePronunciationPreferences,
  subscribePronunciationPreferences,
  type PronunciationPreferences,
} from "../../shell/pronunciationPreferences";
import {
  pronunciationUnavailableHint,
  remainingPronunciationDelay,
  sleepMs,
} from "../../shell/pronunciation";
import styles from "./SettingsPanel.module.css";

const SAMPLE_TEXT = "myocardial infarction";

/** Profile-local controls for the Review Pronunciation Helper. */
export function PronunciationSettingsSection() {
  const { client } = useServices();
  const owner = useId();
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const [preferences, setPreferences] = useState<PronunciationPreferences>(
    getPronunciationPreferences,
  );
  const [status, setStatus] = useState<PronunciationStatusOut | null>(null);
  const [statusFailed, setStatusFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [customWords, setCustomWords] = useState<
    PronunciationCustomWordOut[]
  >([]);
  const [customWord, setCustomWord] = useState("");
  const [customIpa, setCustomIpa] = useState("");
  const [customSuggestion, setCustomSuggestion] = useState<string | null>(
    null,
  );
  const [customError, setCustomError] = useState<string | null>(null);
  const [customBusy, setCustomBusy] = useState(false);
  const [previewingWord, setPreviewingWord] = useState<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      stopPronunciation(owner);
    };
  }, [owner]);

  useEffect(() => subscribePronunciationPreferences(() => {
    setPreferences(getPronunciationPreferences());
  }), []);

  useEffect(() => {
    setPronunciationRate(preferences.rate, owner);
  }, [owner, preferences.rate]);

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
    };
  }, [client]);

  useEffect(() => {
    let cancelled = false;
    client
      .listPronunciationCustomWords()
      .then((next) => {
        if (!cancelled) {
          setCustomWords(
            [...next].sort((left, right) =>
              left.word.localeCompare(right.word),
            ),
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCustomWords([]);
        }
      });
    return () => {
      cancelled = true;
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
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const token = beginPronunciationRequest(owner);
    const current = () =>
      !controller.signal.aborted &&
      mountedRef.current &&
      isPronunciationRequestCurrent(owner, token);
    setTesting(true);
    setError(null);
    const requestedAt = Date.now();
    try {
      const audio = await client.synthesizePronunciation(
        {
          text: SAMPLE_TEXT,
          voice_id: voiceId,
        },
        { signal: controller.signal },
      );
      if (!current()) {
        return;
      }
      const remaining = remainingPronunciationDelay(
        preferences.delayMs,
        Date.now() - requestedAt,
      );
      if (remaining > 0) {
        await sleepMs(remaining, controller.signal);
      }
      if (!current()) {
        return;
      }
      await playPronunciation(audio, preferences.rate, owner);
    } catch (caught) {
      if (!current()) {
        return;
      }
      setError(
        caught instanceof DOMException && caught.name === "NotAllowedError"
          ? "Click again to allow audio playback."
          : caught instanceof Error && caught.message
            ? caught.message
            : "The local speech engine could not pronounce the sample.",
      );
    } finally {
      if (mountedRef.current) {
        setTesting(false);
      }
    }
  }

  function customWordError(caught: unknown): string {
    if (caught instanceof DOMException && caught.name === "NotAllowedError") {
      return "Click again to allow audio playback.";
    }
    return caught instanceof Error && caught.message
      ? caught.message
      : "The custom word action failed.";
  }

  async function suggestSpacing() {
    if (!customIpa.trim()) {
      setCustomError("Enter the IPA first.");
      return;
    }
    setCustomBusy(true);
    setCustomError(null);
    try {
      const result = await client.syllabifyPronunciation({
        ipa: customIpa,
      });
      if (!mountedRef.current) {
        return;
      }
      setCustomIpa(result.syllables);
      setCustomSuggestion(result.syllables);
    } catch (caught) {
      setCustomError(customWordError(caught));
    } finally {
      if (mountedRef.current) {
        setCustomBusy(false);
      }
    }
  }

  async function saveCustomWord() {
    if (!customWord.trim() || !customIpa.trim()) {
      setCustomError("Enter both the word and its IPA.");
      return;
    }
    setCustomBusy(true);
    setCustomError(null);
    try {
      const saved = await client.savePronunciationCustomWord({
        word: customWord,
        ipa: customIpa,
      });
      if (!mountedRef.current) {
        return;
      }
      setCustomWords((previous) =>
        [
          ...previous.filter(
            (entry) =>
              entry.word.toLowerCase() !== saved.word.toLowerCase(),
          ),
          saved,
        ].sort((left, right) =>
          left.word.localeCompare(right.word),
        ),
      );
      setCustomWord("");
      setCustomIpa("");
      setCustomSuggestion(null);
    } catch (caught) {
      setCustomError(customWordError(caught));
    } finally {
      if (mountedRef.current) {
        setCustomBusy(false);
      }
    }
  }

  async function previewCustomWord(word: string) {
    const voiceId = selectedVoiceId;
    if (!voiceId) {
      setCustomError("Install a voice before playing a custom word.");
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const token = beginPronunciationRequest(owner);
    const current = () =>
      !controller.signal.aborted &&
      mountedRef.current &&
      isPronunciationRequestCurrent(owner, token);
    setPreviewingWord(word);
    setCustomError(null);
    const requestedAt = Date.now();
    try {
      const audio = await client.synthesizePronunciation(
        { text: word, voice_id: voiceId },
        { signal: controller.signal },
      );
      if (!current()) {
        return;
      }
      const remaining = remainingPronunciationDelay(
        preferences.delayMs,
        Date.now() - requestedAt,
      );
      if (remaining > 0) {
        await sleepMs(remaining, controller.signal);
      }
      if (!current()) {
        return;
      }
      await playPronunciation(audio, preferences.rate, owner);
    } catch (caught) {
      if (!current()) {
        return;
      }
      setCustomError(customWordError(caught));
    } finally {
      if (mountedRef.current) {
        setPreviewingWord(null);
      }
    }
  }

  async function removeCustomWord(word: string) {
    setCustomBusy(true);
    setCustomError(null);
    try {
      await client.deletePronunciationCustomWord(word);
      if (!mountedRef.current) {
        return;
      }
      setCustomWords((previous) =>
        previous.filter((entry) => entry.word !== word),
      );
    } catch (caught) {
      setCustomError(customWordError(caught));
    } finally {
      if (mountedRef.current) {
        setCustomBusy(false);
      }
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
          topic="pronunciation"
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

      <label className={styles.row}>
        Pause before playback (ms)
        <NumberInput
          min={0}
          max={5000}
          step={10}
          value={preferences.delayMs}
          fallback={preferences.delayMs}
          data-testid="pronunciation-delay"
          onChange={(value) => update({ delayMs: value })}
        />
      </label>
      <p className={styles.hint}>
        Measured from the gesture. Zero plays as soon as the audio is ready.
      </p>

      <div className={styles.row}>
        <button
          type="button"
          className={styles.primary}
          data-testid="pronunciation-test"
          onClick={() => void test()}
          disabled={
            testing ||
            previewingWord !== null ||
            unavailable ||
            voices.length === 0
          }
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

      <details
        className={styles.customWordsSection}
        data-testid="pronunciation-custom-words"
      >
        <summary>
          Custom words{customWords.length > 0 ? ` (${customWords.length})` : ""}
        </summary>
        <p className={styles.blockHint}>
        Add a word the voice gets wrong and the IPA it should speak. Spaces mark
        the boundaries before stressed syllables; the app adds them
        automatically when the IPA has none. Saved in
        <code>custom-words.txt</code> beside the voice folders; custom words
        apply to whole words and phrases in Review and are shared by every
        profile on this device.
      </p>
      {customWords.length === 0 ? (
        <p className={styles.hint}>No custom words yet.</p>
      ) : (
        <ul
          className={styles.customWordList}
          data-testid="pronunciation-custom-list"
        >
          {customWords.map((entry) => (
            <li className={styles.customWordItem} key={entry.word}>
              <span className={styles.customWordLabel}>
                <strong>{entry.word}</strong>{" "}
                <span className={styles.customWordIpa}>{entry.ipa}</span>
              </span>
              <span className={styles.customWordActions}>
                <button
                  type="button"
                  className={styles.ghost}
                  aria-label={`Play ${entry.word}`}
                  disabled={
                    customBusy ||
                    testing ||
                    previewingWord !== null ||
                    voices.length === 0
                  }
                  onClick={() => void previewCustomWord(entry.word)}
                >
                  {previewingWord === entry.word ? "Playing…" : "Play"}
                </button>
                <button
                  type="button"
                  className={styles.ghost}
                  aria-label={`Remove ${entry.word}`}
                  disabled={customBusy || previewingWord !== null}
                  onClick={() => void removeCustomWord(entry.word)}
                >
                  Remove
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className={styles.customWordFields}>
        <label>
          Word
          <input
            type="text"
            data-testid="pronunciation-custom-word"
            value={customWord}
            maxLength={80}
            placeholder="thiazide"
            onChange={(event) => {
              setCustomWord(event.target.value);
              setCustomSuggestion(null);
            }}
          />
        </label>
        <label>
          IPA
          <input
            type="text"
            data-testid="pronunciation-custom-ipa"
            value={customIpa}
            maxLength={200}
            placeholder="ˈθaɪəˌzaɪd"
            onChange={(event) => {
              setCustomIpa(event.target.value);
              setCustomSuggestion(null);
            }}
          />
        </label>
        <button
          type="button"
          className={styles.ghost}
          data-testid="pronunciation-custom-suggest"
          disabled={customBusy || !customIpa.trim()}
          onClick={() => void suggestSpacing()}
        >
          Suggest spacing
        </button>
      </div>
      {customSuggestion ? (
        <p className={styles.hint}>
          Spaced IPA: <code>{customSuggestion}</code>
        </p>
      ) : null}
      <div className={styles.row}>
        <button
          type="button"
          className={styles.primary}
          data-testid="pronunciation-custom-save"
          disabled={
            customBusy || !customWord.trim() || !customIpa.trim()
          }
          onClick={() => void saveCustomWord()}
        >
          Save word
        </button>
      </div>
        {customError ? (
          <p className={styles.error} role="alert">
            {customError}
          </p>
        ) : null}
      </details>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
