import { describe, expect, it } from "vitest";

import {
  CHOICES_TOKEN,
  CORRECT_ANSWERS_TOKEN,
  VIRTUAL_TOKENS,
  correctAnswerLetters,
  formatAnswerKey,
  formatCorrectAnswers,
  renderTemplateSegments,
} from "../src/noteTypes/cardSegments";

describe("card segments", () => {
  it("splits text runs from virtual markers", () => {
    const segments = renderTemplateSegments(
      "{{front}}\n{{ choices }}\n{{back}}",
      { front: "Question", back: "Answer" },
      new Set([CHOICES_TOKEN]),
    );
    expect(segments).toEqual([
      { kind: "text", text: "Question\n" },
      { kind: "choices" },
      { kind: "text", text: "\nAnswer" },
    ]);
  });

  it("never rescans field values for tokens", () => {
    const segments = renderTemplateSegments(
      "{{front}}",
      { front: "literal {{choices}}" },
      VIRTUAL_TOKENS,
    );
    expect(segments).toEqual([
      { kind: "text", text: "literal {{choices}}" },
    ]);
  });

  it("formats correct-answer letters", () => {
    expect(formatCorrectAnswers(["a"])).toBe("a)");
    expect(formatCorrectAnswers(["b", "e"])).toBe("b) and e)");
    expect(formatCorrectAnswers(["a", "b", "e"])).toBe("a), b) and e)");
  });

  it("derives letters from rows and builds a free-recall key", () => {
    const rows = [
      { key: "choice_1", text: "one", letter: "a)", isCorrect: true },
      { key: "choice_2", text: "two", letter: "b)", isCorrect: false },
      { key: "choice_3", text: "other", letter: "c)", isCorrect: true },
    ];
    expect(correctAnswerLetters(rows)).toEqual(["a", "c"]);
    expect(formatAnswerKey(rows)).toBe(
      "Correct answer(s):\na) one\nb) other",
    );
  });

  it("drops correct_answers when it is not an allowed virtual token", () => {
    const segments = renderTemplateSegments(
      "{{front}}{{correct_answers}}",
      { front: "Q" },
      new Set([CHOICES_TOKEN]),
    );
    expect(segments).toEqual([{ kind: "text", text: "Q" }]);
  });
});
