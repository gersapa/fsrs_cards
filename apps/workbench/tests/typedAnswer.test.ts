import { describe, expect, it } from "vitest";

import { typedAnswerMatches } from "../src/panels/review/typedAnswer";

describe("typed answers", () => {
  it("ignores case and repeated whitespace", () => {
    expect(typedAnswerMatches("  Paris ", "paris")).toBe(true);
    expect(typedAnswerMatches("the   capital", "The capital")).toBe(true);
  });

  it("still requires the same text", () => {
    expect(typedAnswerMatches("Paris", "London")).toBe(false);
    expect(typedAnswerMatches("Paris, France", "Paris")).toBe(false);
  });
});
