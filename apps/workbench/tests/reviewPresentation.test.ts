import { describe, expect, it } from "vitest";

import {
  presentationEscapeActionFor,
  togglePresentation,
} from "../src/panels/review/reviewPresentation";

const card = {
  overlayOpen: false,
  paused: false,
  revealed: false,
};

describe("review presentation", () => {
  it("toggles a mode off and switches between the two modes", () => {
    expect(togglePresentation("normal", "focus")).toBe("focus");
    expect(togglePresentation("normal", "theater")).toBe("theater");
    expect(togglePresentation("focus", "focus")).toBe("normal");
    expect(togglePresentation("theater", "theater")).toBe("normal");
    expect(togglePresentation("focus", "theater")).toBe("theater");
    expect(togglePresentation("theater", "focus")).toBe("focus");
  });

  it("leaves the mode from the question side and the graded pause", () => {
    expect(presentationEscapeActionFor(card)).toBe("exit-presentation");
    expect(presentationEscapeActionFor({ ...card, paused: true })).toBe(
      "exit-presentation",
    );
    expect(presentationEscapeActionFor({ ...card, overlayOpen: true })).toBe(
      "none",
    );
  });

  it("keeps the answer-side cancel and the past-card peek", () => {
    expect(presentationEscapeActionFor({ ...card, revealed: true })).toBe(
      "cancel",
    );
    expect(
      presentationEscapeActionFor({ ...card, revealed: true, paused: true }),
    ).toBe("exit-presentation");
    expect(presentationEscapeActionFor({ ...card, peeking: true })).toBe(
      "exit-peek",
    );
  });
});
