/**
 * Per-profile appearance for the Review Theater window.
 *
 * Theater is a presentation aid, not scheduling state: these values only size
 * and dim the floating Review window. They never reach the backend, the card,
 * or the saved Dockview layout.
 */
import { profileStorage } from "./profileStorage";

export const REVIEW_THEATER_STORAGE_KEY = "fsrs-cards.review.theater.v1";

export interface ReviewTheaterPreferences {
  /** 0 = opaque scrim, 100 = fully transparent. */
  backdropTransparency: number;
  /** Maximum window width as a percentage of the viewport. */
  maxWidthPercent: number;
}

export const DEFAULT_REVIEW_THEATER: ReviewTheaterPreferences = {
  backdropTransparency: 30,
  maxWidthPercent: 60,
};

export const MIN_BACKDROP_TRANSPARENCY = 0;
export const MAX_BACKDROP_TRANSPARENCY = 100;
export const MIN_THEATER_MAX_WIDTH = 30;
export const MAX_THEATER_MAX_WIDTH = 95;

function clampInteger(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

export function normalizeReviewTheaterPreferences(
  value: unknown,
): ReviewTheaterPreferences {
  const record =
    value !== null && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  return {
    backdropTransparency: clampInteger(
      record.backdropTransparency,
      MIN_BACKDROP_TRANSPARENCY,
      MAX_BACKDROP_TRANSPARENCY,
      DEFAULT_REVIEW_THEATER.backdropTransparency,
    ),
    maxWidthPercent: clampInteger(
      record.maxWidthPercent,
      MIN_THEATER_MAX_WIDTH,
      MAX_THEATER_MAX_WIDTH,
      DEFAULT_REVIEW_THEATER.maxWidthPercent,
    ),
  };
}

function storageOrNull(): Storage | null {
  try {
    return profileStorage();
  } catch {
    return null;
  }
}

export function loadReviewTheaterPreferences(
  storage = storageOrNull(),
): ReviewTheaterPreferences {
  if (!storage) {
    return DEFAULT_REVIEW_THEATER;
  }
  try {
    const raw = storage.getItem(REVIEW_THEATER_STORAGE_KEY);
    if (raw === null) {
      return DEFAULT_REVIEW_THEATER;
    }
    return normalizeReviewTheaterPreferences(JSON.parse(raw));
  } catch {
    return DEFAULT_REVIEW_THEATER;
  }
}

let cached: ReviewTheaterPreferences | null = null;
const listeners = new Set<() => void>();

/** The current preferences; a value saved this session survives blocked storage. */
export function getReviewTheaterPreferences(): ReviewTheaterPreferences {
  if (cached === null) {
    cached = loadReviewTheaterPreferences();
  }
  return cached;
}

export function saveReviewTheaterPreferences(
  next: Partial<ReviewTheaterPreferences>,
  storage = storageOrNull(),
): ReviewTheaterPreferences {
  const normalized = normalizeReviewTheaterPreferences({
    ...getReviewTheaterPreferences(),
    ...next,
  });
  cached = normalized;
  try {
    storage?.setItem(REVIEW_THEATER_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Storage can be unavailable; the choice lasts this session.
  }
  for (const listener of listeners) {
    listener();
  }
  return normalized;
}

export function resetReviewTheaterPreferences(
  storage = storageOrNull(),
): ReviewTheaterPreferences {
  return saveReviewTheaterPreferences(DEFAULT_REVIEW_THEATER, storage);
}

export function subscribeReviewTheaterPreferences(
  listener: () => void,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A 30% transparency preference means a 70% opaque black scrim. */
export function theaterScrimAlpha(transparency: number): number {
  const clamped = clampInteger(
    transparency,
    MIN_BACKDROP_TRANSPARENCY,
    MAX_BACKDROP_TRANSPARENCY,
    DEFAULT_REVIEW_THEATER.backdropTransparency,
  );
  return (100 - clamped) / 100;
}

export function theaterMaxWidthFraction(maxWidthPercent: number): number {
  return (
    clampInteger(
      maxWidthPercent,
      MIN_THEATER_MAX_WIDTH,
      MAX_THEATER_MAX_WIDTH,
      DEFAULT_REVIEW_THEATER.maxWidthPercent,
    ) / 100
  );
}
