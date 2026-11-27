import { describe, expect, it } from "vitest";

import {
  deckReviewTarget,
  flagReviewTarget,
  noteTypeReviewTarget,
  savedSearchReviewTarget,
  stateReviewTarget,
  tagReviewTarget,
  todayReviewTarget,
  untaggedReviewTarget,
} from "../src/panels/browse/treeReviewTargets";
import type { SavedSearch } from "../src/shell/savedSearches";

describe("tree review targets", () => {
  it("uses a real deck id with subdecks", () => {
    const target = deckReviewTarget({
      path: "Step 1::Cardiology",
      deckId: "deck-1",
      subtreeIds: ["deck-1", "deck-2"],
      count: 3,
      busy: false,
    });
    expect(target.label).toBe("Deck: Step 1::Cardiology");
    expect(target.disabled).toBe(false);
    expect(target.scope).toMatchObject({
      deck_ids: ["deck-1"],
      include_subdecks: true,
      query: null,
    });
  });

  it("falls back to every descendant id for a synthetic deck parent", () => {
    const target = deckReviewTarget({
      path: "Step 1",
      subtreeIds: ["deck-1", "deck-2"],
      count: 3,
      busy: false,
    });
    expect(target.scope.deck_ids).toEqual(["deck-1", "deck-2"]);
    expect(target.scope.include_subdecks).toBe(true);
  });

  it("falls back to the deck query when no id is known", () => {
    const target = deckReviewTarget({
      path: "No::Id",
      subtreeIds: [],
      busy: false,
    });
    expect(target.scope.query).toBe("deck:No::Id");
    expect(target.scope.deck_ids).toEqual([]);
  });

  it("builds tag, untagged, and note-type queries", () => {
    expect(tagReviewTarget({ path: "geo::europe", total: 2, busy: false }))
      .toMatchObject({
        label: "Tag: geo::europe",
        disabled: false,
        scope: { query: "tag:geo::europe" },
      });
    expect(untaggedReviewTarget(false)).toMatchObject({
      label: "Untagged",
      scope: { query: "-tag:*" },
    });
    expect(noteTypeReviewTarget("Basic", 4, false)).toMatchObject({
      label: "Note type: Basic",
      scope: { query: "note:Basic" },
    });
  });

  it("disables suspended and buried state rows", () => {
    expect(
      stateReviewTarget(
        { label: "Suspended", query: "is:suspended", countKey: "suspended" },
        2,
        false,
      ),
    ).toMatchObject({
      disabled: true,
      title: "The review queue skips suspended and buried cards.",
    });
    expect(
      stateReviewTarget(
        { label: "Review", query: "is:review", countKey: "review" },
        2,
        false,
      ),
    ).toMatchObject({ disabled: false, scope: { query: "is:review" } });
  });

  it("uses Today and flag queries and their zero counts", () => {
    expect(
      todayReviewTarget(
        { label: "Due today", query: "prop:due=0", countKey: "today" },
        0,
        false,
      ),
    ).toMatchObject({
      label: "Today: Due today",
      disabled: true,
      scope: { query: "prop:due=0" },
    });
    expect(flagReviewTarget(1, "Red", undefined, false)).toMatchObject({
      label: "Flag: Red",
      disabled: false,
      scope: { query: "flag:1" },
    });
  });

  it("carries a saved search grammar and its own RSD, not the current one", () => {
    const search: SavedSearch = {
      name: "Hard cards",
      query: "is:review",
      rsd: { targetDate: "2027-01-10", min: 0, max: 0.6, mode: "include" },
    };
    const target = savedSearchReviewTarget(search, false);
    expect(target).toMatchObject({
      label: "Saved search: Hard cards",
      disabled: false,
      scope: { query: "is:review" },
    });
    expect(target.scope.rsd).toMatchObject({
      target_date: "2027-01-10",
      min: 0,
      max: 0.6,
      mode: "include",
    });
  });

  it("disables a saved search with no grammar", () => {
    expect(
      savedSearchReviewTarget({ name: "Meaning only", query: "  " }, false),
    ).toMatchObject({
      disabled: true,
      title:
        "This saved search has no grammar; reviewing it would mean every card.",
    });
  });
});
