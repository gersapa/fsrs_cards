import { describe, expect, it } from "vitest";

import {
  resolveCloseShortcut,
  resolveSaveShortcut,
} from "../src/shell/saveShortcut";
import { resolveStartReviewShortcut } from "../src/shell/startReviewShortcut";

const base = {
  key: "l",
  ctrlKey: true,
  metaKey: false,
  altKey: false,
  shiftKey: false,
};

describe("start review shortcut", () => {
  it("accepts Ctrl/Cmd+L, including Caps Lock", () => {
    expect(resolveStartReviewShortcut(base)).toBe(true);
    expect(
      resolveStartReviewShortcut({ ...base, key: "L", ctrlKey: false, metaKey: true }),
    ).toBe(true);
  });

  it("rejects missing or extra modifiers and in-flight keys", () => {
    expect(
      resolveStartReviewShortcut({ ...base, ctrlKey: false, metaKey: false }),
    ).toBe(false);
    expect(resolveStartReviewShortcut({ ...base, altKey: true })).toBe(false);
    expect(resolveStartReviewShortcut({ ...base, shiftKey: true })).toBe(false);
    expect(resolveStartReviewShortcut({ ...base, repeat: true })).toBe(false);
    expect(resolveStartReviewShortcut({ ...base, isComposing: true })).toBe(false);
    expect(resolveStartReviewShortcut({ ...base, altGraph: true })).toBe(false);
  });

  it("does not collide with the save and close chords", () => {
    expect(resolveStartReviewShortcut({ ...base, key: "k" })).toBe(false);
    expect(resolveSaveShortcut(base)).toBe(false);
    expect(resolveCloseShortcut(base)).toBe(false);
  });
});
