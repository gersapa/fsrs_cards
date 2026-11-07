import { describe, expect, it } from "vitest";

import {
  buildSuggestionRequest,
  draftTextLength,
  SUGGESTION_NEIGHBOUR_LIMIT,
  suggestionSignature,
  suggestionsAreUseful,
} from "../src/shell/fastAdd/useFastAddSuggestions";

describe("Fast Add suggestion gating", () => {
  it("measures only the field text, not the note-type prefix", () => {
    expect(draftTextLength({ front: "Mitosis", back: "" })).toBe(7);
    expect(draftTextLength({ front: "  ", back: "" })).toBe(0);
  });

  it("builds a stable signature regardless of field order", () => {
    expect(suggestionSignature("basic", { front: "Q", back: "A" })).toBe(
      suggestionSignature("basic", { back: "A", front: "Q" }),
    );
    expect(suggestionSignature("basic", { front: "Q", back: "A" })).not.toBe(
      suggestionSignature("basic", { front: "Q", back: "B" }),
    );
  });

  it("hides suggestions when the index is thin or incomplete", () => {
    expect(suggestionsAreUseful(4, 1)).toBe(false);
    expect(suggestionsAreUseful(5, 0.49)).toBe(false);
    expect(suggestionsAreUseful(5, 0.5)).toBe(true);
    expect(suggestionsAreUseful(100, 1)).toBe(true);
  });
});

describe("Fast Add suggestion request", () => {
  it("considers the full 100-neighbour window", () => {
    const fields = { front: "Q", back: "A" };
    expect(buildSuggestionRequest("basic", fields)).toEqual({
      note_type: "basic",
      fields,
      limit: 100,
    });
    expect(SUGGESTION_NEIGHBOUR_LIMIT).toBe(100);
  });
});

