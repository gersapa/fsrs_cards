/**
 * The optional “Pinned” Browse search. It is a profile-local convenience like
 * live search and saved searches: a complete search (grammar plus one semantic
 * description) that stays applied when the working fields are cleared and
 * scopes semantic search.
 */

import { profileStorage } from "../../shell/profileStorage";
import { normalizeRsd, type RsdCondition } from "../../shell/rsd";

export interface PinnedSearch {
  /** Browser search grammar. */
  grammar: string;
  /** One semantic description; empty means no semantic layer. */
  meaning: string;
  /** Derived RSD scope; null/absent means no RSD condition. */
  rsd?: RsdCondition | null;
}

export const PINNED_SEARCH_STORAGE = "fsrs-cards.browse.pinned-search.v3";
/** Pre-v3 pins stored a grammar and meaning only. */
export const LEGACY_PINNED_SEARCH_STORAGE =
  "fsrs-cards.browse.pinned-search.v2";
/** Pre-v2 pins stored a grammar string only. */
export const LEGACY_PINNED_FILTER_STORAGE =
  "fsrs-cards.browse.pinned-filter.v1";
const MAX_LENGTH = 1_000;

export const EMPTY_PINNED_SEARCH: PinnedSearch = {
  grammar: "",
  meaning: "",
  rsd: null,
};

function bounded(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, MAX_LENGTH) : "";
}

export function normalizePinnedSearch(value: unknown): PinnedSearch {
  if (typeof value === "string") {
    return { grammar: bounded(value), meaning: "", rsd: null };
  }
  if (typeof value !== "object" || value === null) {
    return { ...EMPTY_PINNED_SEARCH };
  }
  const record = value as Record<string, unknown>;
  return {
    grammar: bounded(record.grammar),
    meaning: bounded(record.meaning),
    rsd: normalizeRsd(record.rsd),
  };
}

export function pinnedSearchActive(pin: PinnedSearch): boolean {
  return (
    pin.grammar !== "" ||
    pin.meaning !== "" ||
    (pin.rsd ?? null) !== null
  );
}

function storageOrNull(): Storage | null {
  return profileStorage();
}

let current: PinnedSearch | null = null;
const listeners = new Set<() => void>();

export function loadPinnedSearch(storage = storageOrNull()): PinnedSearch {
  if (!storage) {
    return { ...EMPTY_PINNED_SEARCH };
  }
  try {
    const raw = storage.getItem(PINNED_SEARCH_STORAGE);
    if (raw !== null) {
      return normalizePinnedSearch(JSON.parse(raw));
    }
    // Migrate a pre-v3 grammar+meaning pin, then a pre-v2 grammar-only pin.
    const legacyV2 = storage.getItem(LEGACY_PINNED_SEARCH_STORAGE);
    if (legacyV2 !== null) {
      return normalizePinnedSearch(JSON.parse(legacyV2));
    }
    const legacy = storage.getItem(LEGACY_PINNED_FILTER_STORAGE);
    if (legacy !== null) {
      return normalizePinnedSearch(JSON.parse(legacy));
    }
    return { ...EMPTY_PINNED_SEARCH };
  } catch {
    return { ...EMPTY_PINNED_SEARCH };
  }
}

export function getPinnedSearch(): PinnedSearch {
  current ??= loadPinnedSearch();
  return current;
}

export function savePinnedSearch(next: PinnedSearch): PinnedSearch {
  const normalized = normalizePinnedSearch(next);
  current = normalized;
  try {
    storageOrNull()?.setItem(
      PINNED_SEARCH_STORAGE,
      JSON.stringify(normalized),
    );
  } catch {
    // Storage can be unavailable; the pin then lasts this session.
  }
  for (const listener of listeners) {
    listener();
  }
  return normalized;
}

export function subscribePinnedSearch(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
