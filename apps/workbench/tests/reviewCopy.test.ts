import { describe, expect, it } from "vitest";

import {
  buildReviewCardCopyText,
  stripLeadingFront,
} from "../src/panels/review/reviewCopy";

const basic = {
  kind: "basic",
  question: "Front",
  answer: "",
  options: [],
  correctOptionIndexes: [],
  answered: false,
  choicesOnFront: false,
};

describe("review card copy text", () => {
  it("keeps the front and drops the repeated front from the answer", () => {
    expect(
      buildReviewCardCopyText({
        ...basic,
        answer: "Front\n\n<hr id=answer>\n\nBack",
      }),
    ).toBe("Front\n\nBack");
  });

  it("keeps a trailing source line and an answer that equals the front once", () => {
    expect(
      buildReviewCardCopyText({
        ...basic,
        answer: "Front\n\n<hr id=answer>\n\nBack\n\nSource",
      }),
    ).toBe("Front\n\nBack\n\nSource");
    expect(buildReviewCardCopyText({ ...basic, answer: "Front" })).toBe(
      "Front",
    );
  });

  it("keeps legitimate later repeats and partial prefixes untouched", () => {
    expect(
      buildReviewCardCopyText({ ...basic, answer: "Front\n\nBody\n\nFront" }),
    ).toBe("Front\n\nBody\n\nFront");
    expect(
      stripLeadingFront("A\nB", "A\nX\nB"),
    ).toBe("A\nX\nB");
  });

  it("drops a repeated occlusion header", () => {
    expect(
      buildReviewCardCopyText({
        ...basic,
        kind: "image_occlusion",
        question: "Header",
        answer: "Header<br>\nExtra",
      }),
    ).toBe("Header\n\nExtra");
  });

  it("normalizes HTML entities, NBSP, and CRLF", () => {
    expect(
      buildReviewCardCopyText({
        ...basic,
        question: "A&nbsp;&amp; B",
        answer: "A&nbsp;&amp; B\r\n\r\nBack",
      }),
    ).toBe("A & B\n\nBack");
  });

  it("drops template indentation and collapses blank runs", () => {
    expect(
      buildReviewCardCopyText({
        ...basic,
        answer: "Front   \n   \n   \nHistory answer",
      }),
    ).toBe("Front\n\nHistory answer");
  });

  it("keeps an answer when the front is empty and returns nothing when both are", () => {
    expect(
      buildReviewCardCopyText({ ...basic, question: "", answer: "Back" }),
    ).toBe("Back");
    expect(
      buildReviewCardCopyText({ ...basic, question: "", answer: "" }),
    ).toBe("");
  });

  it("writes multiple choice questions with lettered options", () => {
    expect(
      buildReviewCardCopyText({
        ...basic,
        kind: "multiple_choice",
        question: "Pick one",
        options: ["One", "Two"],
        choicesOnFront: true,
      }),
    ).toBe("Pick one\n\na) One\nb) Two");
  });

  it("adds the correct multiple choice options only after answering", () => {
    expect(
      buildReviewCardCopyText({
        ...basic,
        kind: "multiple_choice",
        question: "Pick one",
        options: ["One", "Two"],
        correctOptionIndexes: [1],
        answered: true,
        choicesOnFront: true,
      }),
    ).toBe("Pick one\n\na) One\nb) Two\n\nb) Two");
    expect(
      buildReviewCardCopyText({
        ...basic,
        kind: "multiple_choice",
        question: "Pick one",
        options: ["One", "Two"],
        correctOptionIndexes: [1],
        answered: true,
        choicesOnFront: false,
      }),
    ).toBe("Pick one\n\nb) Two");
  });
});
