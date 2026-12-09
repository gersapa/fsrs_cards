import { describe, expect, it } from "vitest";

import {
  ALL_DECKS_SCOPE,
  getOverviewScope,
  getPreviousOverviewScope,
  reconcileOverviewScope,
  resetOverviewScope,
  restoreOverviewScope,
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

  it("remembers and restores the scope a Review return replaced", () => {
    resetOverviewScope();
    setOverviewScope({ deckId: "deck-1", query: "", label: null });
    setOverviewScope(
      { deckId: "deck-2", query: "", label: null },
      { rememberPrevious: true },
    );
    expect(getPreviousOverviewScope()?.deckId).toBe("deck-1");
    expect(getOverviewScope().deckId).toBe("deck-2");

    restoreOverviewScope();
    expect(getOverviewScope().deckId).toBe("deck-1");
    expect(getPreviousOverviewScope()).toBeNull();
  });

  it("keeps the memory across a focus-only no-op and clears it on a plain change", () => {
    resetOverviewScope();
    setOverviewScope({ deckId: "deck-1", query: "", label: null });
    setOverviewScope(
      { deckId: "deck-2", query: "", label: null },
      { rememberPrevious: true },
    );
    // A focus-only emit re-sends the current scope; the memory must survive.
    setOverviewScope({ deckId: "deck-2", query: "", label: null });
    expect(getPreviousOverviewScope()?.deckId).toBe("deck-1");

    setOverviewScope({ deckId: "deck-3", query: "", label: null });
    expect(getPreviousOverviewScope()).toBeNull();
    resetOverviewScope();
  });

  it("clears the remembered scope on reset and when its deck is deleted", () => {
    resetOverviewScope();
    setOverviewScope({ deckId: "deck-1", query: "", label: null });
    setOverviewScope(
      { deckId: "deck-2", query: "", label: null },
      { rememberPrevious: true },
    );
    reconcileOverviewScope(["deck-2"]);
    expect(getPreviousOverviewScope()).toBeNull();

    setOverviewScope(
      { deckId: "deck-3", query: "", label: null },
      { rememberPrevious: true },
    );
    expect(getPreviousOverviewScope()).not.toBeNull();
    resetOverviewScope();
    expect(getPreviousOverviewScope()).toBeNull();
  });
});
