import { describe, expect, it } from "vitest";

import {
  emptyReviewMessage,
  reviewCompleted,
} from "../src/panels/review/reviewEmptyState";

const allDecks = { deckId: null, label: "All decks" };

function sessionState(remaining: number, reviewed: number, skipped = 0) {
  return {
    session: { status: "active" },
    counts: { remaining, reviewed, planned: remaining + reviewed, skipped },
    items: [],
  } as unknown as Parameters<typeof emptyReviewMessage>[1];
}

describe("review empty state", () => {
  it("describes an empty stream scope", () => {
    expect(emptyReviewMessage("stream", null, allDecks)).toBe(
      "Nothing is due today.",
    );
    expect(
      emptyReviewMessage("stream", null, { deckId: "deck-1", label: "Geo" }),
    ).toBe("Nothing is due in Geo.");
  });

  it("describes an empty session", () => {
    expect(emptyReviewMessage("session", sessionState(3, 0), allDecks)).toBe(
      "This session is active with 3 planned cards.",
    );
    expect(emptyReviewMessage("session", sessionState(0, 2), allDecks)).toBe(
      "No cards are left in this session.",
    );
  });

  it("describes an empty ad-hoc scope by mode", () => {
    expect(
      emptyReviewMessage("stream", null, allDecks, {
        label: "Filter",
        mode: "cram",
      }),
    ).toBe("No cards in this Cram scope.");
    expect(
      emptyReviewMessage("stream", null, allDecks, {
        label: "Filter",
        mode: "forced",
      }),
    ).toBe("No cards match this forced review.");
  });

  it("shows the end screen only after real work", () => {
    expect(reviewCompleted("session", sessionState(0, 2), 0)).toBe(true);
    expect(reviewCompleted("session", sessionState(1, 2), 0)).toBe(false);
    expect(reviewCompleted("session", sessionState(0, 0), 0)).toBe(false);
    expect(reviewCompleted("stream", null, 3)).toBe(true);
    expect(reviewCompleted("stream", null, 0)).toBe(false);
  });
});
