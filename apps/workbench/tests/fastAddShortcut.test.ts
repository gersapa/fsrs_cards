import { describe, expect, it } from "vitest";

import { resolveFastAddShortcut } from "../src/shell/fastAdd/installFastAddShortcut";

function shortcut(
  overrides: Partial<Parameters<typeof resolveFastAddShortcut>[0]> = {},
) {
  return resolveFastAddShortcut({
    key: "n",
    code: "KeyN",
    ctrlKey: true,
    metaKey: false,
    altKey: true,
    shiftKey: false,
    fastAddOpen: false,
    ...overrides,
  });
}

describe("Quick Add shortcut", () => {
  it("opens on Ctrl+Alt+N and Cmd+Alt+N", () => {
    expect(shortcut()).toBe("open");
    expect(shortcut({ ctrlKey: false, metaKey: true })).toBe("open");
    expect(shortcut({ key: "N" })).toBe("open");
    // A layout-specific character still matches the physical key.
    expect(shortcut({ key: "ñ", code: "KeyN" })).toBe("open");
  });

  it("does not take chords the app or browsers own", () => {
    // Ctrl+A is select-all, Ctrl+Shift+A is browser tab search/add-ons, and
    // plain Ctrl+N / Ctrl+Shift+N are browser window commands.
    expect(shortcut({ key: "a", code: "KeyA" })).toBeNull();
    expect(
      shortcut({
        key: "A",
        code: "KeyA",
        altKey: false,
        shiftKey: true,
      }),
    ).toBeNull();
    expect(shortcut({ altKey: false })).toBeNull();
    expect(shortcut({ shiftKey: true })).toBeNull();
    expect(shortcut({ ctrlKey: false, metaKey: false })).toBeNull();
    expect(shortcut({ key: "m", code: "KeyM" })).toBeNull();
  });

  it("ignores repeated, composing, AltGr, and handled presses", () => {
    expect(shortcut({ repeat: true })).toBeNull();
    expect(shortcut({ isComposing: true })).toBeNull();
    expect(shortcut({ altGraph: true })).toBeNull();
    expect(shortcut({ defaultPrevented: true })).toBeNull();
  });

  it("focuses the open window instead of opening another", () => {
    expect(shortcut({ fastAddOpen: true })).toBe("focus");
  });
});
