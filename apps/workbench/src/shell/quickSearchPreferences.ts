/**
 * Profile-local preferences for the middle-pane Quick Search panel.
 *
 * These are UI conveniences like the Browser's live-search preference, so they
 * live in localStorage rather than the backend settings contract. Saved values
 * are normalized on read and write.
 */

export const QUICK_SEARCH_PREFERENCES_STORAGE = "fsrs-cards.quick-search.v1";

export interface QuickSearchPrefs {
  /** Default result rows shown before the user expands the list (1–20). */
  rowsShown: number;
  /** Hover preview pause in milliseconds; 0 turns previews off. */
  hoverDelayMs: number;
  /** Floating preview width in pixels (200–400). */
  thumbnailWidth: number;
  /** Last semantic-search toggle state. */
  semantic: boolean;
}

export const DEFAULT_QUICK_SEARCH_PREFS: QuickSearchPrefs = {
  rowsShown: 10,
  hoverDelayMs: 500,
  thumbnailWidth: 300,
  semantic: false,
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

export function normalizeQuickSearchPrefs(
  value: unknown,
): QuickSearchPrefs {
  const record =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  return {
    rowsShown: clampInteger(record.rowsShown, 1, 20, 10),
    hoverDelayMs: clampInteger(record.hoverDelayMs, 0, 2000, 500),
    thumbnailWidth: clampInteger(record.thumbnailWidth, 200, 400, 300),
    semantic: record.semantic === true,
  };
}

let current: QuickSearchPrefs | null = null;
const listeners = new Set<() => void>();

export function loadQuickSearchPrefs(): QuickSearchPrefs {
  try {
    const raw = globalThis.localStorage?.getItem(
      QUICK_SEARCH_PREFERENCES_STORAGE,
    );
    if (!raw) {
      return DEFAULT_QUICK_SEARCH_PREFS;
    }
    return normalizeQuickSearchPrefs(JSON.parse(raw));
  } catch {
    return DEFAULT_QUICK_SEARCH_PREFS;
  }
}

export function getQuickSearchPrefs(): QuickSearchPrefs {
  current ??= loadQuickSearchPrefs();
  return current;
}

export function saveQuickSearchPrefs(
  next: QuickSearchPrefs,
): QuickSearchPrefs {
  const normalized = normalizeQuickSearchPrefs(next);
  current = normalized;
  try {
    globalThis.localStorage?.setItem(
      QUICK_SEARCH_PREFERENCES_STORAGE,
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

export function subscribeQuickSearchPrefs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
