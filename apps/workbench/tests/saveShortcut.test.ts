import { describe, expect, it } from "vitest";

import {
  resolveCloseShortcut,
  resolveSaveShortcut,
} from "../src/shell/saveShortcut";

const save = {
  key: "s",
  ctrlKey: true,
  metaKey: false,
  altKey: false,
  shiftKey: false,
};

const close = { ...save, key: "w" };

describe("Ctrl/Cmd keyboard shortcuts", () => {
  it("accepts Ctrl+S, Cmd+S, Ctrl+W, and Cmd+W", () => {
    expect(resolveSaveShortcut(save)).toBe(true);
    expect(resolveSaveShortcut({ ...save, ctrlKey: false, metaKey: true })).toBe(
      true,
    );
    expect(resolveSaveShortcut({ ...save, key: "S" })).toBe(true);
    expect(resolveCloseShortcut(close)).toBe(true);
    expect(resolveCloseShortcut({ ...close, ctrlKey: false, metaKey: true })).toBe(
      true,
    );
    expect(resolveCloseShortcut({ ...close, key: "W" })).toBe(true);
  });

  it("keeps save and close separate", () => {
    expect(resolveSaveShortcut(close)).toBe(false);
    expect(resolveCloseShortcut(save)).toBe(false);
  });

  it("rejects extra modifiers, repeats, IME, and AltGraph", () => {
    for (const resolve of [resolveSaveShortcut, resolveCloseShortcut]) {
      const chord = resolve === resolveSaveShortcut ? save : close;
      expect(resolve({ ...chord, ctrlKey: false })).toBe(false);
      expect(resolve({ ...chord, altKey: true })).toBe(false);
      expect(resolve({ ...chord, shiftKey: true })).toBe(false);
      expect(resolve({ ...chord, repeat: true })).toBe(false);
      expect(resolve({ ...chord, isComposing: true })).toBe(false);
      expect(resolve({ ...chord, altGraph: true })).toBe(false);
    }
  });
});
