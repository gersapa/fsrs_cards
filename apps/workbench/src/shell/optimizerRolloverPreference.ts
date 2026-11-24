/**
 * The opt-in automatic rollover for an expired exam session.
 *
 * When enabled, a review rejected because the study day changed ends the
 * expired optimizer session, refreshes the plan once, and starts today's
 * session. It is profile-local, default off, and holds no card content.
 */

import { profileStorage } from "./profileStorage";

export const OPTIMIZER_AUTO_ROLLOVER_STORAGE =
  "fsrs-cards.optimizer.auto-rollover.v1";

export const DEFAULT_OPTIMIZER_AUTO_ROLLOVER = false;

export function normalizeOptimizerAutoRollover(value: unknown): boolean {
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

export function loadOptimizerAutoRollover(
  storage = storageOrNull(),
): boolean {
  if (!storage) {
    return DEFAULT_OPTIMIZER_AUTO_ROLLOVER;
  }
  try {
    const raw = storage.getItem(OPTIMIZER_AUTO_ROLLOVER_STORAGE);
    return raw === null
      ? DEFAULT_OPTIMIZER_AUTO_ROLLOVER
      : normalizeOptimizerAutoRollover(JSON.parse(raw));
  } catch {
    return DEFAULT_OPTIMIZER_AUTO_ROLLOVER;
  }
}

export function getOptimizerAutoRollover(): boolean {
  if (cached === null) {
    cached = loadOptimizerAutoRollover();
  }
  return cached;
}

export function saveOptimizerAutoRollover(
  enabled: boolean,
  storage = storageOrNull(),
): boolean {
  const normalized = normalizeOptimizerAutoRollover(enabled);
  cached = normalized;
  try {
    storage?.setItem(OPTIMIZER_AUTO_ROLLOVER_STORAGE, JSON.stringify(normalized));
  } catch {
    // Storage can be unavailable; the choice then lasts this session.
  }
  for (const listener of listeners) {
    listener();
  }
  return normalized;
}

export function subscribeOptimizerAutoRollover(
  listener: () => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test seam: forget the process cache so the next read uses storage. */
export function resetOptimizerAutoRolloverCache(): void {
  cached = null;
  listeners.clear();
}
