import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DECK_PINS_STORAGE,
  loadDeckPins,
  reconcileDeckPins,
  saveDeckPins,
  toggleDeckPin,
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

  it("starts with no pins", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(loadDeckPins()).toEqual({ deckIds: [] });
  });

  it("round-trips pin order", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    const pins: DeckPins = { deckIds: ["a", "b"] };

    saveDeckPins(pins);

    expect(storage.values.get(DECK_PINS_STORAGE)).toBe(JSON.stringify(pins));
    expect(loadDeckPins()).toEqual(pins);
  });

  it("drops malformed ids, duplicates, and legacy section state", () => {
    vi.stubGlobal(
      "localStorage",
      fakeStorage({
        [DECK_PINS_STORAGE]: JSON.stringify({
          deckIds: ["a", "a", 7],
          section: "compact",
        }),
      }),
    );
    expect(loadDeckPins()).toEqual({ deckIds: ["a"] });

    vi.stubGlobal(
      "localStorage",
      fakeStorage({ [DECK_PINS_STORAGE]: JSON.stringify({ section: "full" }) }),
    );
    expect(loadDeckPins()).toEqual({ deckIds: [] });

    vi.stubGlobal(
      "localStorage",
      fakeStorage({ [DECK_PINS_STORAGE]: "not-json" }),
    );
    expect(loadDeckPins()).toEqual({ deckIds: [] });
  });

  it("pins at the end and unpins in place", () => {
    const pins: DeckPins = { deckIds: ["a", "b"] };

    const pinned = toggleDeckPin(pins, "c");
    expect(pinned.deckIds).toEqual(["a", "b", "c"]);

    const unpinned = toggleDeckPin(pinned, "a");
    expect(unpinned.deckIds).toEqual(["b", "c"]);
  });

  it("prunes decks that no longer exist and keeps the same object otherwise", () => {
    const pins: DeckPins = { deckIds: ["a", "gone", "b"] };

    const reconciled = reconcileDeckPins(pins, new Set(["a", "b"]));
    expect(reconciled).toEqual({ deckIds: ["a", "b"] });
    expect(reconcileDeckPins(reconciled, new Set(["a", "b"]))).toBe(reconciled);
  });
});
