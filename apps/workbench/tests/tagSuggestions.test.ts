import { describe, expect, it } from "vitest";

import {
  appendSuggestedTag,
  filterSuggestedTags,
  splitTagText,
  tagKeys,
} from "../src/tagSuggestions/tagSuggestions";

const suggestions = [
  { name: "alpha", score: 0.9, support: 3 },
  { name: "Beta", score: 0.8, support: 2 },
  { name: "gamma", score: 0.7, support: 2 },
];

describe("editor tag suggestions", () => {
  it("splits comma-separated tags with trimming and empty removal", () => {
    expect(splitTagText(" alpha , Beta,,gamma, ")).toEqual([
      "alpha",
      "Beta",
      "gamma",
    ]);
    expect(splitTagText("")).toEqual([]);
    expect(tagKeys(" Alpha, beta ")).toEqual(new Set(["alpha", "beta"]));
  });

  it("filters tags already present, ignoring case and whitespace", () => {
    expect(filterSuggestedTags(suggestions, "ALPHA, beta")).toEqual([
      suggestions[2],
    ]);
    expect(filterSuggestedTags(suggestions, "")).toEqual(suggestions);
    expect(filterSuggestedTags(suggestions, " , ")).toEqual(suggestions);
  });

  it("appends a tag without duplicates or stray commas", () => {
    expect(appendSuggestedTag("", "alpha")).toBe("alpha");
    expect(appendSuggestedTag("alpha", "beta")).toBe("alpha, beta");
    expect(appendSuggestedTag("alpha, beta,", "gamma")).toBe(
      "alpha, beta, gamma",
    );
    expect(appendSuggestedTag("Alpha", "alpha")).toBe("Alpha");
    expect(appendSuggestedTag("alpha,beta", "gamma")).toBe(
      "alpha, beta, gamma",
    );
  });

  it("ignores a blank chip name", () => {
    expect(appendSuggestedTag("alpha", "   ")).toBe("alpha");
  });
});
