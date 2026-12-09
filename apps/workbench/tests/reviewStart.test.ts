import { describe, expect, it } from "vitest";

import { reviewStartTarget } from "../src/shell/reviewStart";

describe("review start target", () => {
  it("starts a Standard ad-hoc review for a query scope", () => {
    const target = reviewStartTarget(
      { deckId: null, query: "tag:bio", label: "bio" },
      null,
    );
    expect(target.kind).toBe("adHoc");
    if (target.kind !== "adHoc") {
      return;
    }
    expect(target.request.mode).toBe("standard");
    expect(target.request.label).toBe("bio");
    expect(target.request.scope.query).toBe("tag:bio");
    expect(target.request.scope.deck_ids).toEqual([]);
    expect(target.request.scope.include_new).toBe(true);
  });

  it("prefers the query even when a deck id is also scoped", () => {
    const target = reviewStartTarget(
      { deckId: "deck-1", query: "tag:bio", label: null },
      "Biology",
    );
    expect(target.kind).toBe("adHoc");
    if (target.kind !== "adHoc") {
      return;
    }
    expect(target.request.label).toBe("Filter");
    expect(target.request.scope.query).toBe("tag:bio");
  });

  it("streams a deck with its resolved label", () => {
    const target = reviewStartTarget(
      { deckId: "deck-1", query: "", label: null },
      "Parent > Biology",
    );
    expect(target).toEqual({
      kind: "stream",
      scope: { deckId: "deck-1", label: "Parent > Biology" },
    });
  });

  it("streams All decks when no deck is scoped", () => {
    expect(
      reviewStartTarget({ deckId: null, query: "", label: null }, null),
    ).toEqual({
      kind: "stream",
      scope: { deckId: null, label: "All decks" },
    });
  });

  it("falls back to a generic deck label", () => {
    expect(
      reviewStartTarget({ deckId: "deck-1", query: "", label: null }, null),
    ).toEqual({
      kind: "stream",
      scope: { deckId: "deck-1", label: "Deck" },
    });
  });
});
