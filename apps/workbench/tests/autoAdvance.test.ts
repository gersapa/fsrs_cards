import { describe, expect, it } from "vitest";

import {
  answerAutoAdvance,
  questionAutoAdvance,
  REMINDER_CHOOSE_ANSWER,
  REMINDER_RATE_CARD,
  REMINDER_REVEAL_ANSWER,
} from "../src/panels/review/autoAdvance";

const basicCard = { isMultipleChoice: false, multipleChoiceFreeRecall: false };
const recognitionCard = {
  isMultipleChoice: true,
  multipleChoiceFreeRecall: false,
};
const freeRecallCard = {
  isMultipleChoice: true,
  multipleChoiceFreeRecall: true,
};

describe("questionAutoAdvance", () => {
  it("reveals a basic card after Show Answer", () => {
    expect(questionAutoAdvance("show_answer", basicCard)).toEqual({
      kind: "reveal",
    });
  });

  it("only reminds on a basic card after Show Reminder", () => {
    expect(questionAutoAdvance("show_reminder", basicCard)).toEqual({
      kind: "reminder",
      message: REMINDER_REVEAL_ANSWER,
    });
  });

  it("never reveals a recognition card on a timer", () => {
    expect(questionAutoAdvance("show_answer", recognitionCard)).toEqual({
      kind: "wait",
    });
  });

  it("asks for an answer on a recognition card after Show Reminder", () => {
    expect(questionAutoAdvance("show_reminder", recognitionCard)).toEqual({
      kind: "reminder",
      message: REMINDER_CHOOSE_ANSWER,
    });
  });

  it("treats a free-recall multiple-choice card as a basic card", () => {
    expect(questionAutoAdvance("show_answer", freeRecallCard)).toEqual({
      kind: "reveal",
    });
    expect(questionAutoAdvance("show_reminder", freeRecallCard)).toEqual({
      kind: "reminder",
      message: REMINDER_REVEAL_ANSWER,
    });
  });
});

describe("answerAutoAdvance", () => {
  it("maps each answer action to its rating", () => {
    expect(answerAutoAdvance("answer_again")).toEqual({
      kind: "rate",
      rating: 1,
    });
    expect(answerAutoAdvance("answer_hard")).toEqual({
      kind: "rate",
      rating: 2,
    });
    expect(answerAutoAdvance("answer_good")).toEqual({
      kind: "rate",
      rating: 3,
    });
  });

  it("reminds with no rating after Show Reminder", () => {
    expect(answerAutoAdvance("show_reminder")).toEqual({
      kind: "reminder",
      message: REMINDER_RATE_CARD,
    });
  });
});
