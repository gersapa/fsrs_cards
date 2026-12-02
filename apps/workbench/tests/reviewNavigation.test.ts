import { describe, expect, it } from "vitest";

import {
  escapeActionFor,
  reviewViewFor,
  shouldShowSummaryOnActivation,
} from "../src/panels/review/reviewNavigation";
import { presentationEscapeActionFor } from "../src/panels/review/reviewPresentation";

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

  it("returns to the summary after a grade without cancelling it", () => {
    expect(escapeActionFor("card", { ...card, paused: true })).toBe("summary");
    expect(
      escapeActionFor("card", {
        ...card,
        revealed: true,
        paused: true,
      }),
    ).toBe("summary");
  });

  it("does nothing on the summary or over an overlay", () => {
    expect(escapeActionFor("summary", card)).toBe("none");
    expect(
      escapeActionFor("summary", { ...card, revealed: true, paused: true }),
    ).toBe("none");
    expect(escapeActionFor("card", { ...card, overlayOpen: true })).toBe(
      "none",
    );
    expect(
      escapeActionFor("card", {
        ...card,
        revealed: true,
        overlayOpen: true,
      }),
    ).toBe("none");
  });

  it("returns from a read-only past card before any other layer", () => {
    expect(escapeActionFor("card", { ...card, peeking: true })).toBe(
      "exit-peek",
    );
    expect(
      escapeActionFor("card", {
        ...card,
        peeking: true,
        revealed: true,
      }),
    ).toBe("exit-peek");
    expect(
      escapeActionFor("card", {
        ...card,
        peeking: true,
        revealed: true,
        paused: true,
      }),
    ).toBe("exit-peek");
    expect(
      escapeActionFor("card", {
        ...card,
        peeking: true,
        overlayOpen: true,
      }),
    ).toBe("none");
    expect(escapeActionFor("summary", { ...card, peeking: true })).toBe("none");
  });

  it("propagates the peek exit through presentation modes", () => {
    expect(
      presentationEscapeActionFor("card", { ...card, peeking: true }),
    ).toBe("exit-peek");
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
