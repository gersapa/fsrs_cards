import { describe, expect, it } from "vitest";

import { resolveSaveShortcut } from "../src/shell/saveShortcut";

const chord = {
  key: "s",
  ctrlKey: true,
  metaKey: false,
  altKey: false,
  shiftKey: false,
};

describe("Ctrl/Cmd+S", () => {
  it("accepts Ctrl+S and Cmd+S", () => {
    expect(resolveSaveShortcut(chord)).toBe(true);
    expect(resolveSaveShortcut({ ...chord, ctrlKey: false, metaKey: true })).toBe(
      true,
    );
    expect(resolveSaveShortcut({ ...chord, key: "S" })).toBe(true);
  });

  it("rejects extra modifiers, repeats, IME, and AltGraph", () => {
    expect(resolveSaveShortcut({ ...chord, ctrlKey: false })).toBe(false);
    expect(resolveSaveShortcut({ ...chord, altKey: true })).toBe(false);
    expect(resolveSaveShortcut({ ...chord, shiftKey: true })).toBe(false);
    expect(resolveSaveShortcut({ ...chord, repeat: true })).toBe(false);
    expect(resolveSaveShortcut({ ...chord, isComposing: true })).toBe(false);
    expect(resolveSaveShortcut({ ...chord, altGraph: true })).toBe(false);
    expect(resolveSaveShortcut({ ...chord, key: "a" })).toBe(false);
  });
});
