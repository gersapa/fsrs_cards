import { describe, expect, it } from "vitest";

import {
  ALL_DECKS_SCOPE,
  getOverviewScope,
  reconcileOverviewScope,
  resetOverviewScope,
  setOverviewScope,
  subscribeOverviewScope,
} from "../src/shell/overviewScope";

describe("overview scope", () => {
  it("starts at All Decks and notifies subscribers on change", () => {
    resetOverviewScope();
    expect(getOverviewScope()).toEqual(ALL_DECKS_SCOPE);
    let calls = 0;
    const off = subscribeOverviewScope(() => {
      calls += 1;
    });
    setOverviewScope({ deckId: "deck-1", query: "", label: null });
    expect(getOverviewScope().deckId).toBe("deck-1");
    setOverviewScope({ deckId: null, query: "tag:geo", label: "geo" });
    expect(getOverviewScope()).toEqual({
      deckId: null,
      query: "tag:geo",
      label: "geo",
    });
    expect(calls).toBe(2);
    off();
    resetOverviewScope();
    expect(getOverviewScope()).toEqual(ALL_DECKS_SCOPE);
    expect(calls).toBe(2);
  });

  it("does not notify when the scope is unchanged", () => {
    resetOverviewScope();
    let calls = 0;
    const off = subscribeOverviewScope(() => {
      calls += 1;
    });
    setOverviewScope(ALL_DECKS_SCOPE);
    expect(calls).toBe(0);
    off();
  });

  it("falls back to All Decks when the scoped deck is deleted", () => {
    resetOverviewScope();
    setOverviewScope({ deckId: "deck-1", query: "", label: null });
    reconcileOverviewScope(["deck-1", "deck-2"]);
    expect(getOverviewScope().deckId).toBe("deck-1");
    reconcileOverviewScope(["deck-2"]);
    expect(getOverviewScope()).toEqual(ALL_DECKS_SCOPE);

    resetOverviewScope();
    setOverviewScope({ deckId: null, query: "tag:geo", label: "geo" });
    reconcileOverviewScope([]);
    expect(getOverviewScope().query).toBe("tag:geo");
    resetOverviewScope();
  });
});
