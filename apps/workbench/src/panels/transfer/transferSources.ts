/**
 * Profile-local recent source names for the specialized import.
 *
 * The source is collection provenance, not library data. Remembering the last
 * few names only fills the import dialog; it never changes a note on its own.
 */

import { profileStorage } from "../../shell/profileStorage";

export const TRANSFER_SOURCES_KEY = "fsrs-cards.transfer.sources.v1";
export const MAX_SOURCE_LENGTH = 200;
export const MAX_RECENT_SOURCES = 10;

export interface TransferSources {
  last: string;
  recent: string[];
}

export const EMPTY_TRANSFER_SOURCES: TransferSources = {
  last: "",
  recent: [],
};

function cleanSource(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }
  return value.trim().slice(0, MAX_SOURCE_LENGTH);
}

export function loadTransferSources(
  storage: Storage | null = profileStorage(),
): TransferSources {
  try {
    const raw = storage?.getItem(TRANSFER_SOURCES_KEY);
    if (!raw) {
      return EMPTY_TRANSFER_SOURCES;
    }
    const payload = JSON.parse(raw) as {
      last?: unknown;
      recent?: unknown;
    };
    const recent = Array.isArray(payload.recent)
      ? Array.from(
          new Set(
            payload.recent
              .map(cleanSource)
              .filter((source) => source.length > 0),
          ),
        ).slice(0, MAX_RECENT_SOURCES)
      : [];
    const last = cleanSource(payload.last) || recent[0] || "";
    return { last, recent };
  } catch {
    return EMPTY_TRANSFER_SOURCES;
  }
}

export function rememberTransferSource(
  source: string,
  storage: Storage | null = profileStorage(),
): TransferSources {
  const cleaned = cleanSource(source);
  const current = loadTransferSources(storage);
  if (!cleaned) {
    return current;
  }
  const recent = [
    cleaned,
    ...current.recent.filter((item) => item !== cleaned),
  ].slice(0, MAX_RECENT_SOURCES);
  const next: TransferSources = { last: cleaned, recent };
  try {
    storage?.setItem(TRANSFER_SOURCES_KEY, JSON.stringify(next));
  } catch {
    // Private windows can refuse storage; the in-memory value is enough.
  }
  return next;
}

export function sourceSuggestions(current: TransferSources): string[] {
  return Array.from(
    new Set(
      [current.last, ...current.recent].filter(
        (source) => source.length > 0,
      ),
    ),
  ).slice(0, MAX_RECENT_SOURCES);
}
