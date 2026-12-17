/**
 * Profile-local preferences for the Pronunciation Helper.
 *
 * Speech depends on the machine's installed voices, so these choices stay in
 * `profileStorage()` rather than the backend settings contract, like the
 * Review Theater preferences.
 */

import { onProfileScopeChange, profileStorage } from "./profileStorage";

export const PRONUNCIATION_PREFERENCES_STORAGE =
  "fsrs-cards.review.pronunciation.v1";

export const MIN_PRONUNCIATION_RATE = 0.5;
export const MAX_PRONUNCIATION_RATE = 2.0;
export const MIN_PRONUNCIATION_DELAY_MS = 0;
export const MAX_PRONUNCIATION_DELAY_MS = 5000;
export const DEFAULT_PRONUNCIATION_LANGUAGE = "en";

export interface PronunciationPreferences {
  /** Whether the Review gestures and menu item are active. */
  enabled: boolean;
  /** The desired speech language; voices are filtered by it. */
  language: string;
  /** The selected voice id, or null to use the first voice of the language. */
  voiceId: string | null;
  /** Playback speed, applied client-side. */
  rate: number;
  /** Pause after the gesture before audio starts, in milliseconds. */
  delayMs: number;
}

export const DEFAULT_PRONUNCIATION_PREFERENCES: PronunciationPreferences = {
  enabled: false,
  language: DEFAULT_PRONUNCIATION_LANGUAGE,
  voiceId: null,
  rate: 1.0,
  delayMs: 0,
};

function storageOrNull(): Storage | null {
  try {
    return profileStorage();
  } catch {
    return null;
  }
}

function clampRate(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_PRONUNCIATION_PREFERENCES.rate;
  }
  return Math.min(
    MAX_PRONUNCIATION_RATE,
    Math.max(MIN_PRONUNCIATION_RATE, Math.round(parsed * 10) / 10),
  );
}

function clampDelay(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_PRONUNCIATION_PREFERENCES.delayMs;
  }
  return Math.min(
    MAX_PRONUNCIATION_DELAY_MS,
    Math.max(MIN_PRONUNCIATION_DELAY_MS, Math.round(parsed)),
  );
}

function normalizedLanguage(value: unknown): string {
  if (typeof value !== "string") {
    return DEFAULT_PRONUNCIATION_LANGUAGE;
  }
  const trimmed = value.trim().toLowerCase();
  return /^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/.test(trimmed)
    ? trimmed
    : DEFAULT_PRONUNCIATION_LANGUAGE;
}

function normalizedVoiceId(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizePronunciationPreferences(
  value: unknown,
): PronunciationPreferences {
  const record =
    value !== null && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  return {
    enabled:
      typeof record.enabled === "boolean"
        ? record.enabled
        : DEFAULT_PRONUNCIATION_PREFERENCES.enabled,
    language: normalizedLanguage(record.language),
    voiceId: normalizedVoiceId(record.voiceId),
    rate: clampRate(record.rate),
    delayMs: clampDelay(record.delayMs),
  };
}

export function loadPronunciationPreferences(
  storage = storageOrNull(),
): PronunciationPreferences {
  if (!storage) {
    return DEFAULT_PRONUNCIATION_PREFERENCES;
  }
  try {
    const raw = storage.getItem(PRONUNCIATION_PREFERENCES_STORAGE);
    if (raw === null) {
      return DEFAULT_PRONUNCIATION_PREFERENCES;
    }
    return normalizePronunciationPreferences(JSON.parse(raw));
  } catch {
    return DEFAULT_PRONUNCIATION_PREFERENCES;
  }
}

let cached: PronunciationPreferences | null = null;
const listeners = new Set<() => void>();

export function getPronunciationPreferences(): PronunciationPreferences {
  cached ??= loadPronunciationPreferences();
  return cached;
}

export function savePronunciationPreferences(
  next: Partial<PronunciationPreferences>,
  storage = storageOrNull(),
): PronunciationPreferences {
  const normalized = normalizePronunciationPreferences({
    ...getPronunciationPreferences(),
    ...next,
  });
  cached = normalized;
  try {
    storage?.setItem(
      PRONUNCIATION_PREFERENCES_STORAGE,
      JSON.stringify(normalized),
    );
  } catch {
    // Storage can be unavailable; the choice lasts this session.
  }
  for (const listener of listeners) {
    listener();
  }
  return normalized;
}

export function subscribePronunciationPreferences(
  listener: () => void,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

onProfileScopeChange(() => {
  cached = null;
});
