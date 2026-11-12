import { describe, expect, it } from "vitest";

import type { MediaTagSuggestionOut } from "@fsrs-cards/api-client";

import {
  filterMediaTagSuggestions,
  mediaSuggestionReasonLabel,
  parseTagInput,
  tagMatches,
  tagsInputValue,
  visibleTags,
} from "../src/panels/media/mediaTags";

describe("media tag helpers", () => {
  it("parses comma input, trims, lowercases, and deduplicates", () => {
    expect(parseTagInput(" Heart , anatomy, heart ,, ")).toEqual([
      "heart",
      "anatomy",
    ]);
    expect(tagsInputValue(["heart", "anatomy"])).toBe("heart, anatomy");
  });

  it("matches tag text case-insensitively", () => {
    expect(tagMatches("Heart", "")).toBe(true);
    expect(tagMatches("Heart", "ear")).toBe(true);
    expect(tagMatches("Heart", "lung")).toBe(false);
  });

  it("limits the visible chips and reports the remainder", () => {
    expect(visibleTags(["a", "b", "c"])).toEqual({
      shown: ["a", "b"],
      extra: 1,
    });
    expect(visibleTags([])).toEqual({ shown: [], extra: 0 });
  });
});


function suggestion(
  tag: string,
  reason: MediaTagSuggestionOut["reason"] = "title",
  support = 1,
): MediaTagSuggestionOut {
  return { tag, score: 1, support, tier: "named", reason };
}

describe("media tag suggestions", () => {
  it("hides tags already in the input", () => {
    expect(
      filterMediaTagSuggestions(
        [suggestion("heart"), suggestion("anatomy")],
        "Heart, body",
      ).map((item) => item.tag),
    ).toEqual(["anatomy"]);
  });

  it("explains each suggestion reason", () => {
    expect(mediaSuggestionReasonLabel(suggestion("a", "alt"))).toBe(
      "Matches the image description",
    );
    expect(mediaSuggestionReasonLabel(suggestion("a", "note_tag"))).toBe(
      "Used as a tag on a note using this image",
    );
    expect(mediaSuggestionReasonLabel(suggestion("a", "cooccurrence", 3))).toBe(
      "Used on other images in 3 notes",
    );
    expect(mediaSuggestionReasonLabel(suggestion("a", "similar_notes"))).toBe(
      "Related through similar notes",
    );
  });
});
