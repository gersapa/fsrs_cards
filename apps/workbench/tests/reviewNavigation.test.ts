import { describe, expect, it } from "vitest";

import { escapeActionFor } from "../src/panels/review/reviewNavigation";
import { presentationEscapeActionFor } from "../src/panels/review/reviewPresentation";

const card = {
  overlayOpen: false,
  paused: false,
  revealed: false,
};

describe("review navigation", () => {
  it("leaves for the Overview from the ungraded question side", () => {
    expect(escapeActionFor(card)).toBe("overview");
  });

  it("cancels the answer side back to the question side", () => {
    expect(escapeActionFor({ ...card, revealed: true })).toBe("cancel");
  });

  it("leaves for the Overview after a grade without cancelling it", () => {
    expect(escapeActionFor({ ...card, paused: true })).toBe("overview");
    expect(
      escapeActionFor({ ...card, revealed: true, paused: true }),
    ).toBe("overview");
  });

  it("does nothing over an overlay", () => {
    expect(escapeActionFor({ ...card, overlayOpen: true })).toBe("none");
    expect(
      escapeActionFor({ ...card, revealed: true, overlayOpen: true }),
    ).toBe("none");
  });

  it("returns from a read-only past card before any other layer", () => {
    expect(escapeActionFor({ ...card, peeking: true })).toBe("exit-peek");
    expect(
      escapeActionFor({
        ...card,
        peeking: true,
        revealed: true,
        paused: true,
      }),
    ).toBe("exit-peek");
    expect(escapeActionFor({ ...card, peeking: true, overlayOpen: true })).toBe(
      "none",
    );
  });

  it("finishes a guest batch after a past card and before the pause", () => {
    expect(escapeActionFor({ ...card, guest: true })).toBe("exit-guest");
    expect(
      escapeActionFor({
        ...card,
        guest: true,
        peeking: true,
        revealed: true,
        paused: true,
      }),
    ).toBe("exit-peek");
    expect(
      escapeActionFor({ ...card, guest: true, revealed: true, paused: true }),
    ).toBe("exit-guest");
    expect(escapeActionFor({ ...card, guest: true, overlayOpen: true })).toBe(
      "none",
    );
  });

  it("exits a presentation mode before leaving for the Overview", () => {
    expect(presentationEscapeActionFor(card)).toBe("exit-presentation");
    expect(presentationEscapeActionFor({ ...card, paused: true })).toBe(
      "exit-presentation",
    );
    expect(presentationEscapeActionFor({ ...card, revealed: true })).toBe(
      "cancel",
    );
    expect(presentationEscapeActionFor({ ...card, peeking: true })).toBe(
      "exit-peek",
    );
    expect(presentationEscapeActionFor({ ...card, guest: true })).toBe(
      "exit-guest",
    );
    expect(presentationEscapeActionFor({ ...card, overlayOpen: true })).toBe(
      "none",
    );
  });
});
