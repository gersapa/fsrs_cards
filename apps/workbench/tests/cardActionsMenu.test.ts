import { describe, expect, it } from "vitest";

import {
  CARD_ACTION_TABS,
  cardActionsTabIndex,
  edgeCardActionsTab,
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
