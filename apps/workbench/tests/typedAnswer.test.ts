import { describe, expect, it } from "vitest";

import {
  plainCardText,
  typedAnswerMatches,
} from "../src/panels/review/typedAnswer";

describe("typed answers", () => {
  it("ignores case and repeated whitespace", () => {
    expect(typedAnswerMatches("  Paris ", "paris")).toBe(true);
    expect(typedAnswerMatches("the   capital", "The capital")).toBe(true);
  });

  it("still requires the same text", () => {
    expect(typedAnswerMatches("Paris", "London")).toBe(false);
    expect(typedAnswerMatches("Paris, France", "Paris")).toBe(false);
  });

  it("ignores Markdown and safe HTML in the expected back", () => {
    expect(typedAnswerMatches("Paris", "**Paris**")).toBe(true);
    expect(typedAnswerMatches("Paris", "<u>Paris</u>")).toBe(true);
    expect(typedAnswerMatches("red", '<span class="c-red">red</span>')).toBe(
      true,
    );
  });

  it("projects links, images, and list markers to plain text", () => {
    expect(plainCardText("See [the map](https://example.com)")).toBe(
      "See the map",
    );
    expect(plainCardText("![diagram](https://example.com/a.png)")).toBe(
      "diagram",
    );
    expect(plainCardText("- one\n- two")).toBe("one\ntwo");
    expect(plainCardText("1. one\n2. two")).toBe("one\ntwo");
  });
});
