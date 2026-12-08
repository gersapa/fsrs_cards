import { describe, expect, it } from "vitest";

import {
  CARD_ACTION_TABS,
  cardActionsTabIndex,
  edgeCardActionsTab,
  nextCardActionsRowIndex,
  nextCardActionsTab,
} from "../src/panels/review/cardActionsMenuModel";

describe("card actions tabs", () => {
  it("orders Card, Note, Deck, Media", () => {
    expect(CARD_ACTION_TABS.map((tab) => tab.id)).toEqual([
      "card",
      "note",
      "deck",
      "media",
    ]);
    expect(CARD_ACTION_TABS.map((tab) => tab.label)).toEqual([
      "Card",
      "Note",
      "Deck",
      "Media",
    ]);
  });

  it("wraps in both directions", () => {
    expect(nextCardActionsTab("card", 1)).toBe("note");
    expect(nextCardActionsTab("media", 1)).toBe("card");
    expect(nextCardActionsTab("card", -1)).toBe("media");
    expect(nextCardActionsTab("deck", -1)).toBe("note");
  });

  it("moves to the first and last tab", () => {
    expect(edgeCardActionsTab("first")).toBe("card");
    expect(edgeCardActionsTab("last")).toBe("media");
  });

  it("reports a stable index", () => {
    expect(cardActionsTabIndex("card")).toBe(0);
    expect(cardActionsTabIndex("deck")).toBe(2);
  });
});

describe("card actions rows", () => {
  it("steps between content rows and wraps through the tab strip", () => {
    expect(nextCardActionsRowIndex(-1, 4, "ArrowDown")).toBe(0);
    expect(nextCardActionsRowIndex(0, 4, "ArrowDown")).toBe(1);
    expect(nextCardActionsRowIndex(3, 4, "ArrowDown")).toBe(-1);
    expect(nextCardActionsRowIndex(-1, 4, "ArrowUp")).toBe(3);
    expect(nextCardActionsRowIndex(0, 4, "ArrowUp")).toBe(-1);
    expect(nextCardActionsRowIndex(2, 4, "ArrowUp")).toBe(1);
  });

  it("returns to the tab strip on Home and the last row on End", () => {
    expect(nextCardActionsRowIndex(2, 4, "Home")).toBe(-1);
    expect(nextCardActionsRowIndex(2, 4, "End")).toBe(3);
  });

  it("stays on the tab strip without enabled rows", () => {
    expect(nextCardActionsRowIndex(-1, 0, "ArrowDown")).toBe(-1);
    expect(nextCardActionsRowIndex(-1, 0, "ArrowUp")).toBe(-1);
    expect(nextCardActionsRowIndex(0, 0, "End")).toBe(-1);
  });
});
