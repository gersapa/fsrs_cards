import { describe, expect, it } from "vitest";

import {
  cardToolForLetter,
  resolveCardToolShortcut,
  type CardToolShortcutInput,
} from "../src/shell/cardToolShortcuts";

function key(
  value: string,
  overrides: Partial<CardToolShortcutInput> = {},
): CardToolShortcutInput {
  return {
    key: value,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    ...overrides,
  };
}

describe("card tool shortcuts", () => {
  it("maps the card tool letters", () => {
    expect(cardToolForLetter("f")).toBe("flags");
    expect(cardToolForLetter("P")).toBe("properties");
    expect(cardToolForLetter("m")).toBe("actions");
    expect(cardToolForLetter("s")).toBe("stats");
    expect(cardToolForLetter("e")).toBeNull();
  });

  it("resolves plain and Alt letters", () => {
    expect(resolveCardToolShortcut(key("f"))).toEqual({
      tool: "flags",
      alt: false,
    });
    expect(resolveCardToolShortcut(key("p", { altKey: true }))).toEqual({
      tool: "properties",
      alt: true,
    });
    expect(resolveCardToolShortcut(key("M"))).toEqual({
      tool: "actions",
      alt: false,
    });
  });

  it("falls back to the physical key when Option changes the letter", () => {
    expect(
      resolveCardToolShortcut(
        key("π", { code: "KeyP", altKey: true }),
      ),
    ).toEqual({ tool: "properties", alt: true });
  });

  it("rejects chords, repeats, IME, AltGr, and handled events", () => {
    expect(resolveCardToolShortcut(key("f", { ctrlKey: true }))).toBeNull();
    expect(resolveCardToolShortcut(key("f", { metaKey: true }))).toBeNull();
    expect(resolveCardToolShortcut(key("f", { shiftKey: true }))).toBeNull();
    expect(resolveCardToolShortcut(key("f", { repeat: true }))).toBeNull();
    expect(resolveCardToolShortcut(key("f", { isComposing: true }))).toBeNull();
    expect(resolveCardToolShortcut(key("f", { altGraph: true }))).toBeNull();
    expect(
      resolveCardToolShortcut(key("f", { defaultPrevented: true })),
    ).toBeNull();
    expect(resolveCardToolShortcut(key("t"))).toBeNull();
  });

  it("keeps plain letters away from typing while Alt still works", () => {
    const context = { plainUnavailable: true };
    expect(resolveCardToolShortcut(key("p"), context)).toBeNull();
    expect(
      resolveCardToolShortcut(key("p", { altKey: true }), context),
    ).toEqual({ tool: "properties", alt: true });
  });

  it("resolves stats, including while a trio menu is open", () => {
    expect(resolveCardToolShortcut(key("s"))).toEqual({
      tool: "stats",
      alt: false,
    });
    expect(
      resolveCardToolShortcut(key("s"), {
        openTool: "properties",
        plainUnavailable: true,
      }),
    ).toEqual({ tool: "stats", alt: false });
    expect(
      resolveCardToolShortcut(key("s"), { plainUnavailable: true }),
    ).toBeNull();
  });

  it("lets the open trio menu toggle and switches to another tool", () => {
    expect(
      resolveCardToolShortcut(key("f"), {
        openTool: "flags",
        plainUnavailable: true,
      }),
    ).toEqual({ tool: "flags", alt: false });
    expect(
      resolveCardToolShortcut(key("p"), {
        openTool: "flags",
        plainUnavailable: true,
      }),
    ).toEqual({ tool: "properties", alt: false });
  });

  it("keeps every key for another overlay", () => {
    expect(
      resolveCardToolShortcut(key("m"), { otherOverlayOpen: true }),
    ).toBeNull();
    expect(
      resolveCardToolShortcut(key("m", { altKey: true }), {
        otherOverlayOpen: true,
      }),
    ).toBeNull();
  });
});
