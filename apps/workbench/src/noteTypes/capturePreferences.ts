/**
 * Profile-local capture shortcuts shared by Fast Add and the note editor.
 *
 * These are authoring conveniences, so they live in localStorage rather than the
 * backend settings contract. Saved values are normalized on read and write.
 */

import { profileStorage } from "../shell/profileStorage";

export const CAPTURE_PREFERENCES_STORAGE = "fsrs-cards.capture.v1";

export interface CapturePreferences {
  /** Turn `==answer==` / `==answer|hint==` into native cloze markers. */
  clozeSugar: boolean;
  /** Split `question::answer` into the first two note fields. */
  splitShortcut: boolean;
}

export const DEFAULT_CAPTURE_PREFERENCES: CapturePreferences = {
  clozeSugar: true,
  splitShortcut: true,
};

export function normalizeCapturePreferences(
  value: unknown,
): CapturePreferences {
  const record =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  return {
    clozeSugar:
      typeof record.clozeSugar === "boolean"
        ? record.clozeSugar
        : DEFAULT_CAPTURE_PREFERENCES.clozeSugar,
    splitShortcut:
      typeof record.splitShortcut === "boolean"
        ? record.splitShortcut
        : DEFAULT_CAPTURE_PREFERENCES.splitShortcut,
  };
}

let current: CapturePreferences | null = null;

export function loadCapturePreferences(): CapturePreferences {
  try {
    const raw = profileStorage()?.getItem(CAPTURE_PREFERENCES_STORAGE);
    if (!raw) {
      return DEFAULT_CAPTURE_PREFERENCES;
    }
    return normalizeCapturePreferences(JSON.parse(raw) as unknown);
  } catch {
    return DEFAULT_CAPTURE_PREFERENCES;
  }
}

export function getCapturePreferences(): CapturePreferences {
  current ??= loadCapturePreferences();
  return current;
}

export function saveCapturePreferences(
  next: CapturePreferences,
): CapturePreferences {
  const normalized = normalizeCapturePreferences(next);
  current = normalized;
  try {
    profileStorage()?.setItem(
      CAPTURE_PREFERENCES_STORAGE,
      JSON.stringify(normalized),
    );
  } catch {
    // Storage can be unavailable; the current mount still sees the change.
  }
  return normalized;
}
