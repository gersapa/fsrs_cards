import { describe, expect, it } from "vitest";

import {
  reviewViewFor,
  shouldCancelRepetition,
  shouldShowSummaryOnActivation,
} from "../src/panels/review/reviewNavigation";

describe("review navigation", () => {
  it("cancels an unrated repetition from the card, front or answer side", () => {
    expect(
      shouldCancelRepetition("card", { overlayOpen: false, paused: false }),
    ).toBe(true);
  });

  it("does nothing on the summary, over an overlay, or after a grade", () => {
    expect(
      shouldCancelRepetition("summary", { overlayOpen: false, paused: false }),
    ).toBe(false);
    expect(
      shouldCancelRepetition("card", { overlayOpen: true, paused: false }),
    ).toBe(false);
    expect(
      shouldCancelRepetition("card", { overlayOpen: false, paused: true }),
    ).toBe(false);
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
