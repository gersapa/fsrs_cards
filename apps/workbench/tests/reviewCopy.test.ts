import { describe, expect, it } from "vitest";

import type { PresentationOut } from "@fsrs-cards/api-client";

import type { ReviewHistoryEntry } from "../src/shell/reviewPeek";
import {
  buildReviewCardCopyText,
  buildReviewHistoryCopyText,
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

function historyEntry(
  content: Partial<ReviewHistoryEntry["card"]["content"]> = {},
  presentation: PresentationOut | null = null,
): ReviewHistoryEntry {
  return {
    id: "log-1",
    card: {
      cardId: "card-1",
      presetId: "preset-1",
      state: 2,
      due: "2026-01-01T00:00:00Z",
      reps: 1,
      lapses: 0,
      stability: null,
      difficulty: null,
      importanceTier: "c",
      importanceValue: 0,
      content: {
        allows_multiple_correct: false,
        answer: "",
        answer_segments: [],
        card_definition_id: "definition-1",
        css: "",
        front_segments: [],
        kind: "basic",
        multiple_correct_answers: false,
        note_id: "note-1",
        note_type: "basic",
        note_type_name: "Basic",
        options: [],
        question: "Front",
        template: "template-1",
        template_name: "Card 1",
        ...content,
      },
      itemId: null,
      originalDue: null,
    },
    rating: 3,
    presentation,
    selectedOptionIds: [],
    typedInput: "",
    typedInputs: {},
    sessionId: null,
    source: "session",
    mode: null,
    gradedAt: 0,
  };
}

const multipleChoicePresentation: PresentationOut = {
  answered_at: "2026-01-01T00:00:01Z",
  card_id: "card-1",
  is_correct: true,
  note_id: "note-1",
  options: [
    {
      display_position: 1,
      is_correct: false,
      option_id: "option-2",
      selected: false,
      text: "Two",
    },
    {
      display_position: 0,
      is_correct: true,
      option_id: "option-1",
      selected: true,
      text: "One",
    },
  ],
  presentation_id: "presentation-1",
  question: "Pick one",
  review_log_id: "log-1",
  selected_option_id: "option-1",
  selected_option_ids: ["option-1"],
  served_at: "2026-01-01T00:00:00Z",
};

describe("review history card copy text", () => {
  it("copies a past basic card from its rendered snapshot", () => {
    expect(
      buildReviewHistoryCopyText(
        historyEntry({ answer: "Front<hr id=answer>Back" }),
      ),
    ).toBe("Front\n\nBack");
  });

  it("copies a past multiple choice card in served order with its answer", () => {
    expect(
      buildReviewHistoryCopyText(
        historyEntry(
          {
            kind: "multiple_choice",
            question: "Pick one",
            front_segments: [{ kind: "choices", modifiers: [], text: "" }],
          },
          multipleChoicePresentation,
        ),
      ),
    ).toBe("Pick one\n\na) One\nb) Two\n\na) One");
  });

  it("falls back to the card content when no presentation was captured", () => {
    expect(
      buildReviewHistoryCopyText(
        historyEntry({ question: "Front", answer: "Front\nBack" }),
      ),
    ).toBe("Front\n\nBack");
  });
});
