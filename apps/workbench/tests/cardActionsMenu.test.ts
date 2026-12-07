import { describe, expect, it } from "vitest";

import {
  CARD_ACTION_TABS,
  cardActionsTabIndex,
  edgeCardActionsTab,
  nextCardActionsItemIndex,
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

describe("card actions entries", () => {
  it("moves up and down through the enabled entries, wrapping", () => {
    expect(nextCardActionsItemIndex(0, 4, "ArrowDown")).toBe(1);
    expect(nextCardActionsItemIndex(3, 4, "ArrowDown")).toBe(0);
    expect(nextCardActionsItemIndex(0, 4, "ArrowUp")).toBe(3);
    expect(nextCardActionsItemIndex(2, 4, "ArrowUp")).toBe(1);
  });

  it("jumps to the first and last entries", () => {
    expect(nextCardActionsItemIndex(2, 4, "Home")).toBe(0);
    expect(nextCardActionsItemIndex(2, 4, "End")).toBe(3);
  });

  it("enters the list when focus is not on an entry", () => {
    expect(nextCardActionsItemIndex(-1, 4, "ArrowDown")).toBe(0);
    expect(nextCardActionsItemIndex(-1, 4, "ArrowUp")).toBe(3);
  });

  it("has nowhere to go without enabled entries", () => {
    expect(nextCardActionsItemIndex(0, 0, "ArrowDown")).toBeNull();
    expect(nextCardActionsItemIndex(-1, 0, "End")).toBeNull();
  });
});
