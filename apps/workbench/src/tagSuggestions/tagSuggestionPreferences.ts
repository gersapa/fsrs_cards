/**
 * Profile-local preferences for suggested tag chips.
 *
 * These are display conveniences like the Browser's live-search preference,
 * so they live in localStorage rather than the backend settings contract.
 * Saved values are normalized on read and write.
 */

import { onProfileScopeChange, profileStorage } from "../shell/profileStorage";

export const TAG_SUGGESTION_PREFERENCES_STORAGE =
  "fsrs-cards.tag-suggestions.v1";

export const MIN_MEDIA_SUGGESTIONS = 4;
export const MAX_MEDIA_SUGGESTIONS = 12;
export const MIN_MEDIA_SEMANTIC_PERCENT = 0;
export const MAX_MEDIA_SEMANTIC_PERCENT = 100;
export const MIN_MEDIA_SEMANTIC_LIMIT = 0;
export const MAX_MEDIA_SEMANTIC_LIMIT = 5;
export const MIN_MEDIA_NOTE_LIMIT = 1;
export const MAX_MEDIA_NOTE_LIMIT = 10;
export const DEFAULT_MEDIA_SUGGESTIONS = 8;
export const DEFAULT_MEDIA_SEMANTIC_PERCENT = 30;
export const DEFAULT_MEDIA_SEMANTIC_LIMIT = 2;
export const DEFAULT_MEDIA_NOTE_LIMIT = 5;

export interface TagSuggestionPrefs {
  /** Show semantic tag chips below the NoteEditor Tags bar. */
  editorChips: boolean;
  /** Show suggested tags in the single-image Media Library tag dialog. */
  mediaChips: boolean;
  /** Maximum number of suggested media tags. */
  mediaMaxSuggestions: number;
  /** Run the semantic retrieval tier for media suggestions. */
  mediaSemantic: boolean;
  /** Similar-note cosine floor, stored as a whole percentage. */
  mediaSemanticThreshold: number;
  /** Maximum number of semantic-only media chips. */
  mediaSemanticLimit: number;
  /** Number of live notes read as media-suggestion context. */
  mediaNoteLimit: number;
}

export const DEFAULT_TAG_SUGGESTION_PREFS: TagSuggestionPrefs = {
  editorChips: true,
  mediaChips: true,
  mediaMaxSuggestions: DEFAULT_MEDIA_SUGGESTIONS,
  mediaSemantic: true,
  mediaSemanticThreshold: DEFAULT_MEDIA_SEMANTIC_PERCENT,
  mediaSemanticLimit: DEFAULT_MEDIA_SEMANTIC_LIMIT,
  mediaNoteLimit: DEFAULT_MEDIA_NOTE_LIMIT,
};

function clampInteger(
  value: unknown,
  minimum: number,
  maximum: number,
  fallback: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(minimum, Math.min(maximum, Math.round(value)));
}

export function normalizeTagSuggestionPrefs(
  value: unknown,
): TagSuggestionPrefs {
  const record =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  return {
    // Missing or malformed values fall back to the default (on).
    editorChips:
      typeof record.editorChips === "boolean" ? record.editorChips : true,
    mediaChips:
      typeof record.mediaChips === "boolean" ? record.mediaChips : true,
    mediaMaxSuggestions: clampInteger(
      record.mediaMaxSuggestions,
      MIN_MEDIA_SUGGESTIONS,
      MAX_MEDIA_SUGGESTIONS,
      DEFAULT_MEDIA_SUGGESTIONS,
    ),
    mediaSemantic:
      typeof record.mediaSemantic === "boolean" ? record.mediaSemantic : true,
    mediaSemanticThreshold:
      Math.round(
        clampInteger(
          record.mediaSemanticThreshold,
          MIN_MEDIA_SEMANTIC_PERCENT,
          MAX_MEDIA_SEMANTIC_PERCENT,
          DEFAULT_MEDIA_SEMANTIC_PERCENT,
        ) / 5,
      ) * 5,
    mediaSemanticLimit: clampInteger(
      record.mediaSemanticLimit,
      MIN_MEDIA_SEMANTIC_LIMIT,
      MAX_MEDIA_SEMANTIC_LIMIT,
      DEFAULT_MEDIA_SEMANTIC_LIMIT,
    ),
    mediaNoteLimit: clampInteger(
      record.mediaNoteLimit,
      MIN_MEDIA_NOTE_LIMIT,
      MAX_MEDIA_NOTE_LIMIT,
      DEFAULT_MEDIA_NOTE_LIMIT,
    ),
  };
}

let current: TagSuggestionPrefs | null = null;
const listeners = new Set<() => void>();

export function loadTagSuggestionPrefs(): TagSuggestionPrefs {
  try {
    const raw = profileStorage()?.getItem(
      TAG_SUGGESTION_PREFERENCES_STORAGE,
    );
    if (!raw) {
      return DEFAULT_TAG_SUGGESTION_PREFS;
    }
    return normalizeTagSuggestionPrefs(JSON.parse(raw));
  } catch {
    return DEFAULT_TAG_SUGGESTION_PREFS;
  }
}

export function getTagSuggestionPrefs(): TagSuggestionPrefs {
  current ??= loadTagSuggestionPrefs();
  return current;
}

export function saveTagSuggestionPrefs(
  next: TagSuggestionPrefs,
): TagSuggestionPrefs {
  const normalized = normalizeTagSuggestionPrefs(next);
  current = normalized;
  try {
    profileStorage()?.setItem(
      TAG_SUGGESTION_PREFERENCES_STORAGE,
      JSON.stringify(normalized),
    );
  } catch {
    // Storage can be unavailable; open editors still react for this mount.
  }
  for (const listener of listeners) {
    listener();
  }
  return normalized;
}

export function subscribeTagSuggestionPrefs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

onProfileScopeChange(() => {
  current = null;
});
