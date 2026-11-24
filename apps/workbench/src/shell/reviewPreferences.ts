/**
 * The optional "Next card" pause in the Review panel.
 *
 * When enabled, a rating leaves the graded card on screen — question, answer,
 * and statistics — until the learner presses **Next card** (or Space/Enter);
 * the following card then appears directly. It is a per-profile pacing
 * convenience like the live-search toggle; it holds no card content and never
 * reaches the backend. The Review panel subscribes so an open panel follows a
 * Settings change immediately.
 */

import { profileStorage } from "./profileStorage";

export const REVIEW_NEXT_CARD_STORAGE = "fsrs-cards.review.next-card.v1";

export const DEFAULT_REVIEW_NEXT_CARD = false;

export function normalizeReviewNextCard(value: unknown): boolean {
  return value === true;
}

function storageOrNull(): Storage | null {
  try {
    return profileStorage();
  } catch {
    return null;
  }
}

let cached: boolean | null = null;
const listeners = new Set<() => void>();

export function loadReviewNextCard(storage = storageOrNull()): boolean {
  if (!storage) {
    return DEFAULT_REVIEW_NEXT_CARD;
  }
  try {
    const raw = storage.getItem(REVIEW_NEXT_CARD_STORAGE);
    return raw === null
      ? DEFAULT_REVIEW_NEXT_CARD
      : normalizeReviewNextCard(JSON.parse(raw));
  } catch {
    return DEFAULT_REVIEW_NEXT_CARD;
  }
}

/**
 * The process cache keeps a choice made this session effective even when
 * storage is blocked; a new profile remounts the workbench and re-reads it.
 */
export function getReviewNextCard(): boolean {
  if (cached === null) {
    cached = loadReviewNextCard();
  }
  return cached;
}

export function saveReviewNextCard(
  enabled: boolean,
  storage = storageOrNull(),
): boolean {
  const normalized = normalizeReviewNextCard(enabled);
  cached = normalized;
  try {
    storage?.setItem(REVIEW_NEXT_CARD_STORAGE, JSON.stringify(normalized));
  } catch {
    // Storage can be unavailable; the choice then lasts this session.
  }
  for (const listener of listeners) {
    listener();
  }
  return normalized;
}

export function subscribeReviewNextCard(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test seam: forget the process cache so the next read uses storage. */
export function resetReviewNextCardCache(): void {
  cached = null;
  listeners.clear();
}
