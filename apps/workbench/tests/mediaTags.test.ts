import { describe, expect, it } from "vitest";

import {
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
