/**
 * The optional grade-confirmation highlight in the Review panel.
 *
 * After a rating, the chosen grading button stays highlighted for this many
 * milliseconds while the next card is prepared in the background; the next
 * card is not shown until the delay has elapsed. `0` disables the highlight
 * and makes the transition immediate. It is a per-profile pacing preference
 * stored through `profileStorage()` and never reaches the backend.
 */

import { profileStorage } from "./profileStorage";

export const GRADE_FEEDBACK_DELAY_STORAGE =
  "fsrs-cards.review.grade-feedback-delay.v1";

export const DEFAULT_GRADE_FEEDBACK_DELAY_MS = 300;
export const MIN_GRADE_FEEDBACK_DELAY_MS = 0;
export const MAX_GRADE_FEEDBACK_DELAY_MS = 2000;

export function normalizeGradeFeedbackDelay(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_GRADE_FEEDBACK_DELAY_MS;
  }
  return Math.min(
    MAX_GRADE_FEEDBACK_DELAY_MS,
    Math.max(MIN_GRADE_FEEDBACK_DELAY_MS, Math.round(value)),
  );
}

function storageOrNull(): Storage | null {
  try {
    return profileStorage();
  } catch {
    return null;
  }
}

let cached: number | null = null;
const listeners = new Set<() => void>();

export function loadGradeFeedbackDelay(
  storage = storageOrNull(),
): number {
  if (!storage) {
    return DEFAULT_GRADE_FEEDBACK_DELAY_MS;
  }
  try {
    const raw = storage.getItem(GRADE_FEEDBACK_DELAY_STORAGE);
    return raw === null
      ? DEFAULT_GRADE_FEEDBACK_DELAY_MS
      : normalizeGradeFeedbackDelay(JSON.parse(raw));
  } catch {
    return DEFAULT_GRADE_FEEDBACK_DELAY_MS;
  }
}

/**
 * The process cache keeps a choice made this session effective even when
 * storage is blocked; a new profile remounts the workbench and re-reads it.
 */
export function getGradeFeedbackDelay(): number {
  if (cached === null) {
    cached = loadGradeFeedbackDelay();
  }
  return cached;
}

export function saveGradeFeedbackDelay(
  delayMs: number,
  storage = storageOrNull(),
): number {
  const normalized = normalizeGradeFeedbackDelay(delayMs);
  cached = normalized;
  try {
    storage?.setItem(GRADE_FEEDBACK_DELAY_STORAGE, JSON.stringify(normalized));
  } catch {
    // Storage can be unavailable; the choice then lasts this session.
  }
  for (const listener of listeners) {
    listener();
  }
  return normalized;
}

export function subscribeGradeFeedbackDelay(
  listener: () => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test seam: forget the process cache so the next read uses storage. */
export function resetGradeFeedbackDelayCache(): void {
  cached = null;
  listeners.clear();
}
