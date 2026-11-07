import type { SettingsOut } from "@fsrs-cards/api-client";

export const SUGGESTION_DEFAULTS = {
  max_tags: 7,
  tag_min_similarity: 0.30,
  max_decks: 4,
  deck_min_similarity: 0.30,
} as const;

export const MIN_TAGS = 4;
export const MAX_TAGS = 10;
export const MIN_DECKS = 2;
export const MAX_DECKS = 8;
export const MIN_PERCENT = 20;
export const MAX_PERCENT = 100;

export interface SuggestionSettingsDraft {
  maxTags: number;
  tagMinPercent: number;
  maxDecks: number;
  deckMinPercent: number;
}

export function draftFromSettings(settings: SettingsOut): SuggestionSettingsDraft {
  const suggestions = settings.suggestions ?? SUGGESTION_DEFAULTS;
  return {
    maxTags: suggestions.max_tags,
    tagMinPercent: Math.round(suggestions.tag_min_similarity * 100),
    maxDecks: suggestions.max_decks,
    deckMinPercent: Math.round(suggestions.deck_min_similarity * 100),
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value)) {
    return minimum;
  }
  return Math.min(maximum, Math.max(minimum, Math.round(value)));
}

export function clampSuggestionDraft(
  draft: SuggestionSettingsDraft,
): SuggestionSettingsDraft {
  return {
    maxTags: clamp(draft.maxTags, MIN_TAGS, MAX_TAGS),
    tagMinPercent: clamp(draft.tagMinPercent, MIN_PERCENT, MAX_PERCENT),
    maxDecks: clamp(draft.maxDecks, MIN_DECKS, MAX_DECKS),
    deckMinPercent: clamp(draft.deckMinPercent, MIN_PERCENT, MAX_PERCENT),
  };
}

export function draftToSettings(draft: SuggestionSettingsDraft) {
  const clamped = clampSuggestionDraft(draft);
  return {
    max_tags: clamped.maxTags,
    tag_min_similarity: clamped.tagMinPercent / 100,
    max_decks: clamped.maxDecks,
    deck_min_similarity: clamped.deckMinPercent / 100,
  };
}
