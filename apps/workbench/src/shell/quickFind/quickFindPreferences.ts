/**
 * Quick Find's profile-scoped UI state: the floating window's size and the
 * results/preview split. They follow the desktop profile, not the library, so
 * backups, imports, and the backend never see them.
 */

import {
  readRememberedSizeFrom,
  saveRememberedSizeTo,
  type FloatingSize,
} from "../floatingWindowGeometry";
import { profileStorage } from "../profileStorage";

export const QUICK_FIND_WINDOW_SIZE_KEY =
  "fsrs-cards.quick-find.window-size.v1";
export const QUICK_FIND_SPLIT_KEY = "fsrs-cards.quick-find.split.v1";

export const MIN_QUICK_FIND_SPLIT = 0.22;
export const MAX_QUICK_FIND_SPLIT = 0.7;
export const DEFAULT_QUICK_FIND_SPLIT = 0.38;
/** The results pane never renders narrower than this, whatever the share. */
export const QUICK_FIND_RESULTS_MIN_WIDTH = 200;

function storageOrProfile(
  storage: Storage | null | undefined,
): Storage | null {
  if (storage === null) {
    return null;
  }
  return profileStorage(storage ?? null);
}

export function clampQuickFindSplit(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_QUICK_FIND_SPLIT;
  }
  return Math.min(
    MAX_QUICK_FIND_SPLIT,
    Math.max(MIN_QUICK_FIND_SPLIT, value),
  );
}

export function normalizeQuickFindSplit(value: unknown): number {
  return typeof value === "number"
    ? clampQuickFindSplit(value)
    : DEFAULT_QUICK_FIND_SPLIT;
}

/** The results pane's share of the body width, clamped to the usable range. */
export function loadQuickFindSplit(
  storage?: Storage | null,
): number {
  const target = storageOrProfile(storage);
  if (!target) {
    return DEFAULT_QUICK_FIND_SPLIT;
  }
  try {
    const raw = target.getItem(QUICK_FIND_SPLIT_KEY);
    return raw === null
      ? DEFAULT_QUICK_FIND_SPLIT
      : normalizeQuickFindSplit(JSON.parse(raw));
  } catch {
    return DEFAULT_QUICK_FIND_SPLIT;
  }
}

export function saveQuickFindSplit(
  value: number,
  storage?: Storage | null,
): number {
  const normalized = clampQuickFindSplit(value);
  const target = storageOrProfile(storage);
  try {
    target?.setItem(QUICK_FIND_SPLIT_KEY, JSON.stringify(normalized));
  } catch {
    // Blocked storage keeps the split for this session only.
  }
  return normalized;
}

export function readQuickFindWindowSize(
  storage?: Storage | null,
): FloatingSize | null {
  return readRememberedSizeFrom(
    storageOrProfile(storage),
    QUICK_FIND_WINDOW_SIZE_KEY,
  );
}

export function saveQuickFindWindowSize(
  size: FloatingSize,
  storage?: Storage | null,
): void {
  saveRememberedSizeTo(
    storageOrProfile(storage),
    QUICK_FIND_WINDOW_SIZE_KEY,
    size,
  );
}

export const quickFindWindowSizePreference = {
  read: () => readQuickFindWindowSize(),
  save: (size: FloatingSize) => saveQuickFindWindowSize(size),
};
