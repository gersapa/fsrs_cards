import type { SettingsOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  clampSuggestionDraft,
  draftFromSettings,
  draftToSettings,
} from "../src/panels/settings/suggestionSettings";

function settings(
  suggestions: {
    max_tags: number;
    tag_min_similarity: number;
    max_decks: number;
    deck_min_similarity: number;
  },
): SettingsOut {
  return {
    timezone: "UTC",
    day_start_hour: 4,
    default_preset_id: null,
    retention_options: [0.9],
    rating_keys: {},
    suggestions,
    version: 1,
  } as unknown as SettingsOut;
}

describe("Fast Add suggestion settings", () => {
  it("converts stored fractions to whole percentages", () => {
    expect(
      draftFromSettings(
        settings({
          max_tags: 9,
          tag_min_similarity: 0.40,
          max_decks: 6,
          deck_min_similarity: 0.55,
        }),
      ),
    ).toEqual({
      maxTags: 9,
      tagMinPercent: 40,
      maxDecks: 6,
      deckMinPercent: 55,
    });
  });

  it("clamps drafts to the supported ranges", () => {
    expect(
      clampSuggestionDraft({
        maxTags: 2,
        tagMinPercent: 10,
        maxDecks: 12,
        deckMinPercent: 150,
      }),
    ).toEqual({
      maxTags: 4,
      tagMinPercent: 20,
      maxDecks: 8,
      deckMinPercent: 100,
    });
  });

  it("converts a clamped draft back to the API fractions", () => {
    expect(
      draftToSettings({
        maxTags: 12,
        tagMinPercent: 45,
        maxDecks: 1,
        deckMinPercent: 30,
      }),
    ).toEqual({
      max_tags: 10,
      tag_min_similarity: 0.45,
      max_decks: 2,
      deck_min_similarity: 0.30,
    });
  });
});
