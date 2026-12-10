import { describe, expect, it } from "vitest";

import { resolveQuickFindShortcut } from "../src/shell/quickFind/installQuickFindShortcut";

function shortcut(
  overrides: Partial<Parameters<typeof resolveQuickFindShortcut>[0]> = {},
) {
  return resolveQuickFindShortcut({
    key: "f",
    code: "KeyF",
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    quickFindOpen: false,
    browseActive: false,
    modalOpen: false,
    ...overrides,
  });
}

describe("Quick Find shortcut", () => {
  it("opens on Ctrl+F and Cmd+F", () => {
    expect(shortcut()).toBe("open");
    expect(shortcut({ ctrlKey: false, metaKey: true })).toBe("open");
    expect(shortcut({ key: "F" })).toBe("open");
    // A layout-specific character still matches the physical key.
    expect(shortcut({ key: "ƒ", code: "KeyF" })).toBe("open");
  });

  it("keeps other chords and modified presses", () => {
    expect(shortcut({ ctrlKey: false })).toBeNull();
    expect(shortcut({ altKey: true })).toBeNull();
    expect(shortcut({ shiftKey: true })).toBeNull();
    expect(shortcut({ key: "g", code: "KeyG" })).toBeNull();
  });

  it("ignores repeated, composing, AltGr, and handled presses", () => {
    expect(shortcut({ repeat: true })).toBeNull();
    expect(shortcut({ isComposing: true })).toBeNull();
    expect(shortcut({ altGraph: true })).toBeNull();
    expect(shortcut({ defaultPrevented: true })).toBeNull();
  });

  it("defers to Browse and modal dialogs", () => {
    expect(shortcut({ browseActive: true })).toBeNull();
    expect(shortcut({ modalOpen: true })).toBeNull();
  });

  it("focuses the open window instead of opening another", () => {
    expect(shortcut({ quickFindOpen: true })).toBe("focus");
    expect(
      shortcut({ quickFindOpen: true, browseActive: true, modalOpen: true }),
    ).toBe("focus");
  });
});
