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

  it("leaves the mode from the summary when nothing owns Escape", () => {
    expect(presentationEscapeActionFor("summary", card)).toBe(
      "exit-presentation",
    );
    expect(
      presentationEscapeActionFor("summary", { ...card, overlayOpen: true }),
    ).toBe("none");
    expect(
      presentationEscapeActionFor("summary", { ...card, paused: true }),
    ).toBe("none");
  });

  it("keeps the card escape hierarchy from ADR 0199 and ADR 0207", () => {
    expect(presentationEscapeActionFor("card", card)).toBe("summary");
    expect(
      presentationEscapeActionFor("card", { ...card, revealed: true }),
    ).toBe("cancel");
    expect(
      presentationEscapeActionFor("card", {
        ...card,
        revealed: true,
        paused: true,
      }),
    ).toBe("summary");
    expect(
      presentationEscapeActionFor("card", {
        ...card,
        revealed: true,
        overlayOpen: true,
      }),
    ).toBe("none");
  });
});
