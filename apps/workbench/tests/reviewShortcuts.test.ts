import { describe, expect, it } from "vitest";

import { resolveReviewBuryShortcut } from "../src/panels/review/reviewShortcuts";

const base = {
  key: "b",
  code: "KeyB",
  altKey: true,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
};

describe("review bury shortcut", () => {
  it("accepts Alt+B by key and by physical key", () => {
    expect(resolveReviewBuryShortcut(base)).toBe(true);
    // macOS Option+B reports "∫" as the key; the physical key stays KeyB.
    expect(resolveReviewBuryShortcut({ ...base, key: "∫" })).toBe(true);
    expect(resolveReviewBuryShortcut({ ...base, key: "Unidentified" })).toBe(
      true,
    );
  });

  it("rejects missing or extra modifiers, repeats, IME, and AltGraph", () => {
    expect(resolveReviewBuryShortcut({ ...base, altKey: false })).toBe(false);
    expect(resolveReviewBuryShortcut({ ...base, ctrlKey: true })).toBe(false);
    expect(resolveReviewBuryShortcut({ ...base, metaKey: true })).toBe(false);
    expect(resolveReviewBuryShortcut({ ...base, shiftKey: true })).toBe(false);
    expect(resolveReviewBuryShortcut({ ...base, repeat: true })).toBe(false);
    expect(resolveReviewBuryShortcut({ ...base, isComposing: true })).toBe(
      false,
    );
    expect(resolveReviewBuryShortcut({ ...base, altGraph: true })).toBe(false);
    expect(
      resolveReviewBuryShortcut({ ...base, key: "x", code: "KeyX" }),
    ).toBe(false);
  });

  it("lets typing, media, dialog, and menu targets keep the key", () => {
    const keepsKey = { closest: () => ({}) } as unknown as Element;
    expect(resolveReviewBuryShortcut({ ...base, target: keepsKey })).toBe(
      false,
    );
    const plain = { closest: () => null } as unknown as Element;
    expect(resolveReviewBuryShortcut({ ...base, target: plain })).toBe(true);
    expect(resolveReviewBuryShortcut({ ...base, target: null })).toBe(true);
  });
});
