import { beforeEach, describe, expect, it } from "vitest";

import {
  clearReviewCardSubject,
  getReviewCardDeck,
  getReviewCardSubject,
  resetReviewCardSubject,
  setReviewCardDeck,
  setReviewCardSubject,
  type ReviewCardSubject,
} from "../src/shell/reviewCardScope";

const subject: ReviewCardSubject = {
  noteId: "n1",
  cardId: "c1",
  deckId: "d1",
  kind: "basic",
  label: "Basic · Forward",
  question: "What is mitosis?",
  answer: "Cell division",
  options: [],
  answerRevealed: false,
};

describe("review card scope", () => {
  beforeEach(() => {
    resetReviewCardSubject();
    setReviewCardDeck(null);
  });

  it("keeps the current deck for the Add action", () => {
    expect(getReviewCardDeck()).toBeNull();
    setReviewCardDeck("d1");
    expect(getReviewCardDeck()).toBe("d1");
    setReviewCardDeck(null);
    expect(getReviewCardDeck()).toBeNull();
  });

  it("publishes and resets the on-screen card subject", () => {
    expect(getReviewCardSubject()).toBeNull();
    const owner = Symbol("review");
    setReviewCardSubject(owner, subject);
    expect(getReviewCardSubject()).toEqual(subject);
    resetReviewCardSubject();
    expect(getReviewCardSubject()).toBeNull();
  });

  it("does not let another pane clear the active subject", () => {
    const owner = Symbol("review");
    setReviewCardSubject(owner, subject);

    clearReviewCardSubject(Symbol("other"));
    expect(getReviewCardSubject()).toEqual(subject);

    clearReviewCardSubject(owner);
    expect(getReviewCardSubject()).toBeNull();
  });
});
