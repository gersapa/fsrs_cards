import { describe, expect, it } from "vitest";

import {
  CARD_ACTION_MNEMONICS,
  CARD_ACTION_TABS,
  cardActionMnemonicAvailability,
  cardActionsTabIndex,
  edgeCardActionsTab,
  nextCardActionsRowIndex,
  nextCardActionsTab,
  resolveCardActionMnemonic,
  splitMnemonicLabel,
  type CardActionMnemonicAvailability,
  type CardActionMnemonicInput,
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

const ALL_AVAILABLE: CardActionMnemonicAvailability = {
  undo: true,
  bury: true,
  skip: true,
  reschedule: true,
};

function keyEvent(
  overrides: Partial<CardActionMnemonicInput> = {},
): CardActionMnemonicInput {
  return {
    key: "u",
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    ...overrides,
  };
}

describe("card action access keys", () => {
  it("maps U, B, K, and R regardless of letter case", () => {
    expect(CARD_ACTION_MNEMONICS).toEqual({
      undo: "u",
      bury: "b",
      skip: "k",
      reschedule: "r",
    });
    for (const key of ["u", "U"]) {
      expect(resolveCardActionMnemonic(keyEvent({ key }), ALL_AVAILABLE)).toBe(
        "undo",
      );
    }
    for (const key of ["b", "B"]) {
      expect(resolveCardActionMnemonic(keyEvent({ key }), ALL_AVAILABLE)).toBe(
        "bury",
      );
    }
    for (const key of ["k", "K"]) {
      expect(resolveCardActionMnemonic(keyEvent({ key }), ALL_AVAILABLE)).toBe(
        "skip",
      );
    }
    for (const key of ["r", "R"]) {
      expect(resolveCardActionMnemonic(keyEvent({ key }), ALL_AVAILABLE)).toBe(
        "reschedule",
      );
    }
    // Caps Lock reports an uppercase key without Shift.
    expect(
      resolveCardActionMnemonic(
        keyEvent({ key: "U", shiftKey: false }),
        ALL_AVAILABLE,
      ),
    ).toBe("undo");
  });

  it("rejects modifier chords and handled key events", () => {
    const rejections: Array<Partial<CardActionMnemonicInput>> = [
      { altKey: true },
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { repeat: true },
      { isComposing: true },
      { altGraph: true },
      { defaultPrevented: true },
    ];
    for (const rejection of rejections) {
      expect(
        resolveCardActionMnemonic(keyEvent(rejection), ALL_AVAILABLE),
      ).toBeNull();
    }
  });

  it("offers a letter only while its action is available", () => {
    const noUndo: CardActionMnemonicAvailability = {
      undo: false,
      bury: true,
      skip: true,
      reschedule: true,
    };
    const newCard: CardActionMnemonicAvailability = {
      undo: true,
      bury: true,
      skip: true,
      reschedule: false,
    };
    expect(
      resolveCardActionMnemonic(keyEvent({ key: "u" }), noUndo),
    ).toBeNull();
    expect(
      resolveCardActionMnemonic(keyEvent({ key: "r" }), newCard),
    ).toBeNull();
    expect(
      resolveCardActionMnemonic(keyEvent({ key: "b" }), noUndo),
    ).toBe("bury");
  });

  it("leaves letters without an action alone", () => {
    for (const key of ["s", "d", "m", "f", "p", "x", "Enter", "ArrowDown"]) {
      expect(
        resolveCardActionMnemonic(keyEvent({ key }), ALL_AVAILABLE),
      ).toBeNull();
    }
  });

  it("derives availability from the grade and card state", () => {
    expect(cardActionMnemonicAvailability("Good", 3)).toEqual(ALL_AVAILABLE);
    const newCard = cardActionMnemonicAvailability(null, 0);
    expect(newCard).toEqual({
      undo: false,
      bury: true,
      skip: true,
      reschedule: false,
    });
    expect(cardActionMnemonicAvailability("Good", 3, false)).toEqual({
      undo: true,
      bury: true,
      skip: false,
      reschedule: true,
    });
  });

  it("splits a label around its access key", () => {
    expect(splitMnemonicLabel("Undo grade", "u")).toEqual({
      before: "",
      match: "U",
      after: "ndo grade",
    });
    expect(splitMnemonicLabel("Bury until tomorrow (buried)", "b")).toEqual({
      before: "",
      match: "B",
      after: "ury until tomorrow (buried)",
    });
    expect(splitMnemonicLabel("Reschedule…", "r")?.match).toBe("R");
    expect(splitMnemonicLabel("Skip…", "k")).toEqual({
      before: "S",
      match: "k",
      after: "ip…",
    });
    expect(splitMnemonicLabel("Undo grade", "z")).toBeNull();
    expect(splitMnemonicLabel("Undo grade", "")).toBeNull();
  });
});
