import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DECK_EXPANSION_STORAGE,
  loadExpandedDecks,
  reconcileExpandedDecks,
  saveExpandedDecks,
} from "../src/shell/deckExpansion";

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

describe("deck expansion persistence", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("starts collapsed and ignores malformed entries", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(loadExpandedDecks()).toEqual(new Set());

    vi.stubGlobal(
      "localStorage",
      fakeStorage({ [DECK_EXPANSION_STORAGE]: '["a", 2, "b"]' }),
    );
    expect(loadExpandedDecks()).toEqual(new Set(["a", "b"]));

    vi.stubGlobal(
      "localStorage",
      fakeStorage({ [DECK_EXPANSION_STORAGE]: "not-json" }),
    );
    expect(loadExpandedDecks()).toEqual(new Set());
  });

  it("round-trips expanded deck ids", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    saveExpandedDecks(["parent", "child"]);
    expect(storage.values.get(DECK_EXPANSION_STORAGE)).toBe(
      JSON.stringify(["parent", "child"]),
    );
    expect(loadExpandedDecks()).toEqual(new Set(["parent", "child"]));
  });

  it("prunes decks that no longer exist", () => {
    const expanded = new Set(["a", "b", "gone"]);
    const known = new Set(["a", "b"]);
    expect(reconcileExpandedDecks(expanded, known)).toEqual(new Set(["a", "b"]));
    expect(reconcileExpandedDecks(expanded, new Set(["a", "b", "gone"]))).toBe(
      expanded,
    );
  });
});
