import { describe, expect, it } from "vitest";

import {
  escapeActionFor,
  reviewViewFor,
  shouldShowSummaryOnActivation,
} from "../src/panels/review/reviewNavigation";

const card = {
  overlayOpen: false,
  paused: false,
  revealed: false,
};

describe("review navigation", () => {
  it("returns to the summary from the question side", () => {
    expect(escapeActionFor("card", card)).toBe("summary");
  });

  it("cancels the answer side back to the question side", () => {
    expect(escapeActionFor("card", { ...card, revealed: true })).toBe(
      "cancel",
    );
  });

  it("does nothing on the summary, over an overlay, or after a grade", () => {
    expect(escapeActionFor("summary", card)).toBe("none");
    expect(escapeActionFor("card", { ...card, overlayOpen: true })).toBe(
      "none",
    );
    expect(escapeActionFor("card", { ...card, paused: true })).toBe("none");
    expect(
      escapeActionFor("card", {
        ...card,
        revealed: true,
        paused: true,
      }),
    ).toBe("none");
  });

  it("renders the summary above the card", () => {
    expect(reviewViewFor({ summaryOpen: true })).toBe("summary");
    expect(reviewViewFor({ summaryOpen: false })).toBe("card");
  });

  it("shows the summary on the active rising edge only", () => {
    expect(shouldShowSummaryOnActivation(false, true)).toBe(true);
    expect(shouldShowSummaryOnActivation(true, true)).toBe(false);
    expect(shouldShowSummaryOnActivation(false, false)).toBe(false);
    expect(shouldShowSummaryOnActivation(true, false)).toBe(false);
  });
});
