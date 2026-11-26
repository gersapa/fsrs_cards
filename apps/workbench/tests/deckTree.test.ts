import type { DeckOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  buildDeckTree,
  canMoveDeck,
  canPlaceDeck,
  isDeckInSubtree,
  rollUpDeckCounts,
  sumRootCounts,
} from "../src/shell/deckTreeBuilder";

function deck(
  deck_id: string,
  name: string,
  parent_id: string | null = null,
  position = 0,
): DeckOut {
  return {
    deck_id,
    parent_id,
    name,
    preset_id: "preset-1",
    retention_override: null,
    branch_importance: 5,
    default_importance_tier: null,
    new_per_day: null,
    reviews_per_day: null,
    position,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
  };
}

describe("buildDeckTree", () => {
  it("nests subdecks and sorts by position then name", () => {
    const tree = buildDeckTree([
      deck("root-b", "Beta", null, 2),
      deck("root-a", "Alpha", null, 1),
      deck("child-b", "Zeta", "root-a", 2),
      deck("child-a", "Aardvark", "root-a", 1),
      deck("grandchild", "Nested", "child-a"),
    ]);

    expect(tree.map((node) => node.deck.name)).toEqual(["Alpha", "Beta"]);
    expect(tree[0]?.children.map((node) => node.deck.name)).toEqual([
      "Aardvark",
      "Zeta",
    ]);
    expect(tree[0]?.children[0]?.children[0]?.deck.name).toBe("Nested");
  });

  it("shows decks with a missing parent at the top level", () => {
    const tree = buildDeckTree([
      deck("orphan", "Orphan", "missing-parent"),
      deck("root", "Root"),
    ]);

    expect(tree.map((node) => node.deck.name).sort()).toEqual([
      "Orphan",
      "Root",
    ]);
  });

  it("returns an empty list for no decks", () => {
    expect(buildDeckTree([])).toEqual([]);
  });
});

describe("deck moves", () => {
  const root = deck("root", "Root");
  const other = deck("other", "Other");
  const child = deck("child", "Child", "root");
  const grandchild = deck("grandchild", "Grandchild", "child");
  const byId = new Map([
    [root.deck_id, root],
    [other.deck_id, other],
    [child.deck_id, child],
    [grandchild.deck_id, grandchild],
  ]);

  it("detects a deck and its descendants", () => {
    expect(isDeckInSubtree("root", "root", byId)).toBe(true);
    expect(isDeckInSubtree("root", "grandchild", byId)).toBe(true);
    expect(isDeckInSubtree("root", "other", byId)).toBe(false);
  });

  it("allows moving under an unrelated deck or out to the top level", () => {
    expect(canMoveDeck(other, "root", byId)).toBe(true);
    expect(canMoveDeck(grandchild, "other", byId)).toBe(true);
    expect(canMoveDeck(child, null, byId)).toBe(true);
  });

  it("rejects self, descendant, and same-parent moves", () => {
    expect(canMoveDeck(root, "root", byId)).toBe(false);
    expect(canMoveDeck(root, "child", byId)).toBe(false);
    expect(canMoveDeck(root, "grandchild", byId)).toBe(false);
    expect(canMoveDeck(child, "root", byId)).toBe(false);
    expect(canMoveDeck(root, null, byId)).toBe(false);
  });

  it("allows between-sibling placement, including the same parent", () => {
    expect(canPlaceDeck(root, null, byId)).toBe(true);
    expect(canPlaceDeck(child, "root", byId)).toBe(true);
    expect(canPlaceDeck(root, "other", byId)).toBe(true);
    expect(canPlaceDeck(root, "root", byId)).toBe(false);
    expect(canPlaceDeck(root, "child", byId)).toBe(false);
    expect(canPlaceDeck(root, "grandchild", byId)).toBe(false);
  });
});

describe("rollUpDeckCounts", () => {
  it("sums own counts into every ancestor and defaults to zero", () => {
    const tree = buildDeckTree([
      deck("root", "Root"),
      deck("child", "Child", "root"),
      deck("grandchild", "Grandchild", "child"),
    ]);
    const counts = rollUpDeckCounts(
      tree,
      new Map([
        ["root", { new: 1, learn: 2, due: 3, total: 10, mature: 4, young: 5 }],
        ["child", { new: 4, learn: 5, due: 6, total: 20, mature: 7, young: 8 }],
        [
          "grandchild",
          { new: 7, learn: 8, due: 9, total: 30, mature: 10, young: 11 },
        ],
      ]),
    );

    expect(counts.get("grandchild")).toEqual({
      new: 7,
      learn: 8,
      due: 9,
      total: 30,
      mature: 10,
      young: 11,
    });
    expect(counts.get("child")).toEqual({
      new: 11,
      learn: 13,
      due: 15,
      total: 50,
      mature: 17,
      young: 19,
    });
    expect(counts.get("root")).toEqual({
      new: 12,
      learn: 15,
      due: 18,
      total: 60,
      mature: 21,
      young: 24,
    });
  });
});

describe("sumRootCounts", () => {
  it("returns zero totals for an empty collection", () => {
    expect(sumRootCounts([], new Map())).toEqual({
      new: 0,
      learn: 0,
      due: 0,
      total: 0,
      mature: 0,
      young: 0,
    });
  });

  it("uses a root's rolled-up entry without walking children again", () => {
    const tree = buildDeckTree([
      deck("root", "Root"),
      deck("child", "Child", "root"),
      deck("grandchild", "Grandchild", "child"),
    ]);
    const counts = rollUpDeckCounts(
      tree,
      new Map([
        ["root", { new: 1, learn: 2, due: 3, total: 10, mature: 4, young: 5 }],
        ["child", { new: 4, learn: 5, due: 6, total: 20, mature: 7, young: 8 }],
        [
          "grandchild",
          { new: 7, learn: 8, due: 9, total: 30, mature: 10, young: 11 },
        ],
      ]),
    );

    expect(sumRootCounts(tree, counts)).toEqual(counts.get("root"));
  });

  it("adds multiple roots without double-counting descendants", () => {
    const tree = buildDeckTree([
      deck("root", "Root"),
      deck("child", "Child", "root"),
      deck("other", "Other"),
    ]);
    const counts = rollUpDeckCounts(
      tree,
      new Map([
        ["root", { new: 1, learn: 2, due: 3, total: 10, mature: 4, young: 5 }],
        ["child", { new: 4, learn: 5, due: 6, total: 20, mature: 7, young: 8 }],
        ["other", { new: 2, learn: 3, due: 4, total: 9, mature: 1, young: 2 }],
      ]),
    );

    expect(sumRootCounts(tree, counts)).toEqual({
      new: 7,
      learn: 10,
      due: 13,
      total: 39,
      mature: 12,
      young: 15,
    });
  });
});
