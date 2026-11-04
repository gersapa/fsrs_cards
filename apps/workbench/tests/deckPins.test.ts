import { afterEach, describe, expect, it, vi } from "vitest";

import {
  cyclePinnedSection,
  DECK_PINS_STORAGE,
  loadDeckPins,
  reconcileDeckPins,
  saveDeckPins,
  toggleDeckPin,
  visiblePinnedDeckIds,
  type DeckPins,
} from "../src/shell/deckPins";

function fakeStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    values,
  };
}

describe("pinned decks", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("starts collapsed with no pins", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(loadDeckPins()).toEqual({ deckIds: [], section: "collapsed" });
  });

  it("round-trips pins and the section state", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    const pins: DeckPins = { deckIds: ["a", "b"], section: "compact" };

    saveDeckPins(pins);

    expect(storage.values.get(DECK_PINS_STORAGE)).toBe(JSON.stringify(pins));
    expect(loadDeckPins()).toEqual(pins);
  });

  it("drops malformed storage and duplicate ids", () => {
    vi.stubGlobal(
      "localStorage",
      fakeStorage({
        [DECK_PINS_STORAGE]: JSON.stringify({ deckIds: ["a", "a", 7] }),
      }),
    );
    expect(loadDeckPins()).toEqual({ deckIds: ["a"], section: "collapsed" });

    vi.stubGlobal(
      "localStorage",
      fakeStorage({ [DECK_PINS_STORAGE]: JSON.stringify({ section: "wide" }) }),
    );
    expect(loadDeckPins()).toEqual({ deckIds: [], section: "collapsed" });

    vi.stubGlobal(
      "localStorage",
      fakeStorage({ [DECK_PINS_STORAGE]: "not-json" }),
    );
    expect(loadDeckPins()).toEqual({ deckIds: [], section: "collapsed" });
  });

  it("pins at the end and unpins in place", () => {
    const pins: DeckPins = { deckIds: ["a", "b"], section: "compact" };

    const pinned = toggleDeckPin(pins, "c");
    expect(pinned.deckIds).toEqual(["a", "b", "c"]);

    const unpinned = toggleDeckPin(pinned, "a");
    expect(unpinned.deckIds).toEqual(["b", "c"]);
    expect(unpinned.section).toBe("compact");
  });

  it("prunes decks that no longer exist and keeps the same object otherwise", () => {
    const pins: DeckPins = { deckIds: ["a", "gone", "b"], section: "full" };

    const reconciled = reconcileDeckPins(pins, new Set(["a", "b"]));
    expect(reconciled).toEqual({ deckIds: ["a", "b"], section: "full" });
    expect(reconcileDeckPins(reconciled, new Set(["a", "b"]))).toBe(reconciled);
  });

  it("cycles collapsed, compact, full, and back", () => {
    expect(cyclePinnedSection("collapsed")).toBe("compact");
    expect(cyclePinnedSection("compact")).toBe("full");
    expect(cyclePinnedSection("full")).toBe("collapsed");
  });

  it("shows nothing collapsed, three when compact, everything when full", () => {
    const pins: DeckPins = {
      deckIds: ["a", "b", "c", "d"],
      section: "collapsed",
    };

    expect(visiblePinnedDeckIds(pins)).toEqual([]);
    expect(visiblePinnedDeckIds({ ...pins, section: "compact" })).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(visiblePinnedDeckIds({ ...pins, section: "full" })).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
  });

  it("keeps a compact list of three or fewer pins whole", () => {
    const pins: DeckPins = { deckIds: ["a", "b"], section: "compact" };
    expect(visiblePinnedDeckIds(pins)).toEqual(["a", "b"]);
  });
});
