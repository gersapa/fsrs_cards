import { describe, expect, it } from "vitest";

import { ALL_DECKS_SCOPE } from "../src/shell/overviewScope";
import { overviewScopeForReview } from "../src/shell/reviewOverviewReturn";

function adHoc(scope: Record<string, unknown>) {
  return {
    source: "adHoc" as const,
    adHoc: {
      mode: "standard" as const,
      label: "Filter",
      scope: {
        include_new: true,
        include_subdecks: false,
        deck_ids: [],
        card_ids: [],
        tag: null,
        group_id: null,
        query: null,
        rsd: null,
        ...scope,
      },
    },
  };
}

function session(scope: Record<string, unknown>) {
  return {
    source: "session" as const,
    session: {
      mode: "normal",
      scope,
      settings: {},
      coverage: {},
      target_count: null,
      allow_ahead: false,
      status: "active",
    },
  } as unknown as Parameters<typeof overviewScopeForReview>[0];
}

describe("review origin to Overview scope", () => {
  it("maps a deck stream and All decks", () => {
    expect(
      overviewScopeForReview({
        source: "stream",
        deckScope: { deckId: "deck-1", label: "Deck 1" },
      }),
    ).toEqual({ deckId: "deck-1", query: "", label: null });
    expect(
      overviewScopeForReview({
        source: "stream",
        deckScope: { deckId: null, label: "All decks" },
      }),
    ).toEqual(ALL_DECKS_SCOPE);
  });

  it("maps an ad-hoc query and a single-deck scope", () => {
    expect(
      overviewScopeForReview(
        adHoc({ query: "tag:geo", deck_ids: [] }),
      ),
    ).toEqual({ deckId: null, query: "tag:geo", label: "Filter" });
    expect(
      overviewScopeForReview(adHoc({ deck_ids: ["deck-1"] })),
    ).toEqual({ deckId: "deck-1", query: "", label: null });
  });

  it("maps a tag scope through the browser grammar", () => {
    expect(overviewScopeForReview(adHoc({ tag: "Biology Cells" }))).toEqual({
      deckId: null,
      query: 'tag:"Biology Cells"',
      label: "Filter",
    });
  });

  it("returns null for scopes the Overview cannot express", () => {
    expect(overviewScopeForReview(adHoc({ card_ids: ["card-1"] }))).toBeNull();
    expect(overviewScopeForReview(adHoc({ group_id: "group-1" }))).toBeNull();
    expect(
      overviewScopeForReview(adHoc({ deck_ids: ["deck-1", "deck-2"] })),
    ).toBeNull();
    expect(overviewScopeForReview(adHoc({ include_new: false }))).toBeNull();
    expect(overviewScopeForReview(adHoc({ rsd: { target_day: "2026-12-09" } }))).toBeNull();
  });

  it("maps a session query and derives its label", () => {
    expect(overviewScopeForReview(session({ query: "deck:Geo" }))).toEqual({
      deckId: null,
      query: "deck:Geo",
      label: "Search: deck:Geo",
    });
    expect(
      overviewScopeForReview(
        session({ deck_ids: ["deck-1"], include_new: true }),
      ),
    ).toEqual({ deckId: "deck-1", query: "", label: null });
  });

  it("returns null for a session card selection or multi-deck set", () => {
    expect(
      overviewScopeForReview(session({ card_ids: ["card-1"] })),
    ).toBeNull();
    expect(
      overviewScopeForReview(
        session({ deck_ids: ["deck-1", "deck-2"] }),
      ),
    ).toBeNull();
  });
});
