import { describe, expect, it } from "vitest";

import { resolveFastAddShortcut } from "../src/shell/fastAdd/installFastAddShortcut";

function shortcut(
  overrides: Partial<Parameters<typeof resolveFastAddShortcut>[0]> = {},
) {
  return resolveFastAddShortcut({
    key: "A",
    code: "KeyA",
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey: true,
    fastAddOpen: false,
    ...overrides,
  });
}

describe("Quick Add shortcut", () => {
  it("opens on Ctrl+Shift+A and Cmd+Shift+A", () => {
    expect(shortcut()).toBe("open");
    expect(shortcut({ ctrlKey: false, metaKey: true })).toBe("open");
    expect(shortcut({ key: "a" })).toBe("open");
    // A layout-specific character still matches the physical key.
    expect(shortcut({ key: "Æ", code: "KeyA" })).toBe("open");
  });

  it("keeps the legacy Ctrl+Alt+N binding", () => {
    expect(
      shortcut({ key: "n", code: "KeyN", shiftKey: false, altKey: true }),
    ).toBe("open");
    expect(
      shortcut({
        key: "N",
        code: "KeyN",
        ctrlKey: false,
        metaKey: true,
        shiftKey: false,
        altKey: true,
      }),
    ).toBe("open");
  });

  it("does not take plain Ctrl+A or unrelated chords", () => {
    expect(shortcut({ shiftKey: false })).toBeNull();
    expect(
      shortcut({ key: "n", code: "KeyN", altKey: false, shiftKey: true }),
    ).toBeNull();
    expect(
      shortcut({ key: "a", code: "KeyA", altKey: true, shiftKey: true }),
    ).toBeNull();
    expect(
      shortcut({ key: "n", code: "KeyN", altKey: true, shiftKey: true }),
    ).toBeNull();
    expect(shortcut({ ctrlKey: false, metaKey: false })).toBeNull();
  });

  it("ignores repeated, composing, AltGr, and handled presses", () => {
    expect(shortcut({ repeat: true })).toBeNull();
    expect(shortcut({ isComposing: true })).toBeNull();
    expect(shortcut({ altGraph: true })).toBeNull();
    expect(shortcut({ defaultPrevented: true })).toBeNull();
  });

  it("focuses the open window instead of opening another", () => {
    expect(shortcut({ fastAddOpen: true })).toBe("focus");
    expect(
      shortcut({
        fastAddOpen: true,
        key: "n",
        code: "KeyN",
        shiftKey: false,
        altKey: true,
      }),
    ).toBe("focus");
  });
});
