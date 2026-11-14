import { describe, expect, it } from "vitest";

import {
  nextEscapeTarget,
  reviewViewFor,
  shouldShowSummaryOnActivation,
} from "../src/panels/review/reviewNavigation";

describe("review navigation", () => {
  it("walks one level up from the card to the gate to the summary", () => {
    expect(
      nextEscapeTarget("card", { revealed: false, overlayOpen: false }),
    ).toBe("gate");
    expect(
      nextEscapeTarget("gate", { revealed: false, overlayOpen: false }),
    ).toBe("summary");
    expect(
      nextEscapeTarget("summary", { revealed: false, overlayOpen: false }),
    ).toBe("summary");
  });

  it("does not leave the card once the answer is showing", () => {
    expect(
      nextEscapeTarget("card", { revealed: true, overlayOpen: false }),
    ).toBe("card");
    expect(
      nextEscapeTarget("gate", { revealed: true, overlayOpen: false }),
    ).toBe("gate");
  });

  it("lets an open overlay keep Escape", () => {
    expect(
      nextEscapeTarget("card", { revealed: false, overlayOpen: true }),
    ).toBe("card");
    expect(
      nextEscapeTarget("gate", { revealed: false, overlayOpen: true }),
    ).toBe("gate");
  });

  it("renders the summary above the gate and the card", () => {
    expect(reviewViewFor({ summaryOpen: true, gateActive: true })).toBe(
      "summary",
    );
    expect(reviewViewFor({ summaryOpen: false, gateActive: true })).toBe("gate");
    expect(reviewViewFor({ summaryOpen: false, gateActive: false })).toBe("card");
  });

  it("shows the summary on the active rising edge only", () => {
    expect(shouldShowSummaryOnActivation(false, true)).toBe(true);
    expect(shouldShowSummaryOnActivation(true, true)).toBe(false);
    expect(shouldShowSummaryOnActivation(false, false)).toBe(false);
    expect(shouldShowSummaryOnActivation(true, false)).toBe(false);
  });
});
