/**
 * Pure helpers for choosing a pronunciation voice.
 *
 * The backend validates the voice id it receives; these helpers only resolve
 * the profile preference against the installed catalog.
 */

import type { PronunciationStatusOut } from "@fsrs-cards/api-client";

import type { PronunciationPreferences } from "./pronunciationPreferences";

export const MAX_PRONUNCIATION_CHARS = 500;

export type PronunciationVoice = PronunciationStatusOut["voices"][number];

function languageMatch(voiceLanguage: string, wanted: string): boolean {
  const voice = voiceLanguage.toLowerCase();
  const target = wanted.toLowerCase();
  return voice === target || voice.startsWith(`${target}-`);
}

/** Resolve the preferred voice, falling back within the language. */
export function resolvePronunciationVoice(
  voices: PronunciationVoice[],
  preferences: PronunciationPreferences,
): PronunciationVoice | null {
  const inLanguage = voices.filter((voice) =>
    languageMatch(voice.language, preferences.language),
  );
  if (inLanguage.length === 0) {
    return null;
  }
  if (preferences.voiceId !== null) {
    const preferred = inLanguage.find(
      (voice) => voice.id === preferences.voiceId,
    );
    if (preferred) {
      return preferred;
    }
  }
  return inLanguage[0] ?? null;
}

export function pronunciationUnavailableHint(
  status: PronunciationStatusOut | null,
): string {
  if (status === null) {
    return "Checking pronunciation voices…";
  }
  return status.hint ?? "Pronunciation is unavailable.";
}

/** Milliseconds left of the configured pause, measured from the gesture. */
export function remainingPronunciationDelay(
  delayMs: number,
  elapsedMs: number,
): number {
  return Math.max(0, Math.round(delayMs) - Math.max(0, elapsedMs));
}

/** Wait, unless the request is stopped first. */
export function sleepMs(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      reject(new DOMException("Aborted", "AbortError"));
    };
    timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
