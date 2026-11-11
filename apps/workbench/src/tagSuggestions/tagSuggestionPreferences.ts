/**
 * Profile-local preferences for suggested tag chips in the note editor.
 *
 * This is a display convenience like the Browser's live-search preference, so
 * it lives in localStorage rather than the backend settings contract. Saved
 * values are normalized on read and write.
 */

import { profileStorage } from "../shell/profileStorage";

export const TAG_SUGGESTION_PREFERENCES_STORAGE =
  "fsrs-cards.tag-suggestions.v1";

export interface TagSuggestionPrefs {
  /** Show semantic tag chips below the NoteEditor Tags bar. */
  editorChips: boolean;
}

export const DEFAULT_TAG_SUGGESTION_PREFS: TagSuggestionPrefs = {
  editorChips: true,
};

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
