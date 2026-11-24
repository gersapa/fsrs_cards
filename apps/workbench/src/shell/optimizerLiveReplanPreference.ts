/**
 * Profile-local preference for refreshing an active exam queue (ADR 0195).
 *
 * When enabled, the shell asks the backend for a fresh rolling plan every
 * ``attemptInterval`` attempts (or after the queue plan ages out) and adopts it
 * into the running session. Off by default. No card content is stored.
 */

import { profileStorage } from "./profileStorage";

export const OPTIMIZER_LIVE_REPLAN_STORAGE =
  "fsrs-cards.optimizer.live-replan.v1";

export interface OptimizerLiveReplanPreference {
  enabled: boolean;
  attemptInterval: number;
}

export const DEFAULT_OPTIMIZER_LIVE_REPLAN: OptimizerLiveReplanPreference = {
  enabled: false,
  attemptInterval: 10,
};

export const MIN_OPTIMIZER_LIVE_REPLAN_INTERVAL = 1;
export const MAX_OPTIMIZER_LIVE_REPLAN_INTERVAL = 50;

export function normalizeOptimizerLiveReplanInterval(value: unknown): number {
  const parsed =
    typeof value === "number" && Number.isFinite(value)
      ? Math.round(value)
      : DEFAULT_OPTIMIZER_LIVE_REPLAN.attemptInterval;
  return Math.min(
    MAX_OPTIMIZER_LIVE_REPLAN_INTERVAL,
    Math.max(MIN_OPTIMIZER_LIVE_REPLAN_INTERVAL, parsed),
  );
}

export function normalizeOptimizerLiveReplan(
  value: unknown,
): OptimizerLiveReplanPreference {
  if (typeof value !== "object" || value === null) {
    return { ...DEFAULT_OPTIMIZER_LIVE_REPLAN };
  }
  const record = value as Record<string, unknown>;
  return {
    enabled: record.enabled === true,
    attemptInterval: normalizeOptimizerLiveReplanInterval(
      record.attemptInterval,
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

let cached: OptimizerLiveReplanPreference | null = null;
const listeners = new Set<() => void>();

export function loadOptimizerLiveReplan(
  storage = storageOrNull(),
): OptimizerLiveReplanPreference {
  if (!storage) {
    return { ...DEFAULT_OPTIMIZER_LIVE_REPLAN };
  }
  try {
    const raw = storage.getItem(OPTIMIZER_LIVE_REPLAN_STORAGE);
    return raw === null
      ? { ...DEFAULT_OPTIMIZER_LIVE_REPLAN }
      : normalizeOptimizerLiveReplan(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_OPTIMIZER_LIVE_REPLAN };
  }
}

export function getOptimizerLiveReplan(): OptimizerLiveReplanPreference {
  if (cached === null) {
    cached = loadOptimizerLiveReplan();
  }
  return cached;
}

export function saveOptimizerLiveReplan(
  next: OptimizerLiveReplanPreference,
  storage = storageOrNull(),
): OptimizerLiveReplanPreference {
  const normalized = normalizeOptimizerLiveReplan(next);
  cached = normalized;
  try {
    storage?.setItem(
      OPTIMIZER_LIVE_REPLAN_STORAGE,
      JSON.stringify(normalized),
    );
  } catch {
    // Storage can be unavailable; the choice then lasts this session.
  }
  for (const listener of listeners) {
    listener();
  }
  return normalized;
}

export function subscribeOptimizerLiveReplan(
  listener: () => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test seam: forget the process cache so the next read uses storage. */
export function resetOptimizerLiveReplanCache(): void {
  cached = null;
  listeners.clear();
}
