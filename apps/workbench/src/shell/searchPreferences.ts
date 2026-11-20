/**
 * Profile-local search preferences shared by the Browser, Quick Search, Related
 * Notes, and the Settings panel.
 *
 * These are UI conveniences like the Browser's live-search preference, so they
 * live in localStorage rather than the backend settings contract. Saved values
 * are normalized on read and write.
 */

import { profileStorage } from "./profileStorage";

export const SEARCH_PREFERENCES_STORAGE = "fsrs-cards.search.v1";

export const PAGE_SIZE_OPTIONS = [50, 100, 200] as const;

export interface SearchPrefs {
  /** Semantic notes the Browser requests from retrieval (1–100). */
  semanticLimit: number;
  /** Minimum cosine similarity percentage; 0 turns the threshold off (0–90). */
  minSimilarity: number;
  /** Cards per Browser table page (50, 100, or 200). */
  pageSize: number;
  /** Notes embedded per manual indexing batch (25–200). */
  indexBatchSize: number;
  /** Keep the semantic index current while the app is idle. */
  autoIndexEnabled: boolean;
}

export const DEFAULT_SEARCH_PREFS: SearchPrefs = {
  semanticLimit: 40,
  minSimilarity: 0,
  pageSize: 100,
  indexBatchSize: 100,
  autoIndexEnabled: true,
};

function clampInteger(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback;
}

export function normalizeSearchPrefs(value: unknown): SearchPrefs {
  const record =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  const pageSize = clampInteger(record.pageSize, 50, 200, 100);
  const allowedPageSize = (PAGE_SIZE_OPTIONS as readonly number[]).includes(
    pageSize,
  )
    ? pageSize
    : 100;
  return {
    semanticLimit: clampInteger(record.semanticLimit, 1, 100, 40),
    minSimilarity: clampInteger(record.minSimilarity, 0, 90, 0),
    pageSize: allowedPageSize,
    indexBatchSize: clampInteger(record.indexBatchSize, 25, 200, 100),
    autoIndexEnabled:
      typeof record.autoIndexEnabled === "boolean"
        ? record.autoIndexEnabled
        : true,
  };
}

let current: SearchPrefs | null = null;
const listeners = new Set<() => void>();

export function loadSearchPrefs(): SearchPrefs {
  try {
    const raw = profileStorage()?.getItem(SEARCH_PREFERENCES_STORAGE);
    if (!raw) {
      return DEFAULT_SEARCH_PREFS;
    }
    return normalizeSearchPrefs(JSON.parse(raw));
  } catch {
    return DEFAULT_SEARCH_PREFS;
  }
}

export function getSearchPrefs(): SearchPrefs {
  current ??= loadSearchPrefs();
  return current;
}

export function saveSearchPrefs(next: SearchPrefs): SearchPrefs {
  const normalized = normalizeSearchPrefs(next);
  current = normalized;
  try {
    profileStorage()?.setItem(
      SEARCH_PREFERENCES_STORAGE,
      JSON.stringify(normalized),
    );
  } catch {
    // Storage can be unavailable; the panel still reacts for this mount.
  }
  for (const listener of listeners) {
    listener();
  }
  return normalized;
}

export function subscribeSearchPrefs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
