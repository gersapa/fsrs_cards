import { beforeEach, describe, expect, it } from "vitest";

import {
  getReviewScope,
  resetReviewScope,
  setReviewScope,
} from "../src/shell/reviewScope";

describe("review scope", () => {
  beforeEach(() => {
    resetReviewScope();
  });

  it("defaults to all decks", () => {
    expect(getReviewScope()).toEqual({ deckId: null, label: "All decks" });
  });

  it("remembers a deck scope until it is reset", () => {
    setReviewScope({ deckId: "deck-1", label: "Medicine > Cardiology" });

    expect(getReviewScope()).toEqual({
      deckId: "deck-1",
      label: "Medicine > Cardiology",
    });

    resetReviewScope();
    expect(getReviewScope().deckId).toBeNull();
  });
});
