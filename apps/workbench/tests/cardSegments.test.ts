import { describe, expect, it } from "vitest";

import {
  CHOICES_TOKEN,
  CORRECT_ANSWERS_TOKEN,
  VIRTUAL_TOKENS,
  answerKeySeparator,
  correctAnswerLetters,
  formatAnswerKey,
  formatCorrectAnswers,
  groupSegments,
  renderTemplateSegments,
  segmentsText,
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

  it("marks note fields and flushes surrounding text into separate groups", () => {
    const segments = renderTemplateSegments(
      "before {{User Note}} after",
      { "User Note": "mine" },
      VIRTUAL_TOKENS,
    );

    expect(segments).toEqual([
      { kind: "text", text: "before " },
      { kind: "user_note", text: "mine" },
      { kind: "text", text: " after" },
    ]);
    expect(groupSegments(segments)).toEqual([
      { kind: "markdown", parts: [{ kind: "text", text: "before " }] },
      { kind: "user_note", text: "mine" },
      { kind: "markdown", parts: [{ kind: "text", text: " after" }] },
    ]);
    expect(segmentsText(segments)).toBe("before mine after");
  });

  it("omits a blank note field from the groups", () => {
    const segments = renderTemplateSegments(
      "x{{agent_notes}}y",
      { agent_notes: "" },
      VIRTUAL_TOKENS,
    );

    expect(groupSegments(segments)).toEqual([
      { kind: "markdown", parts: [{ kind: "text", text: "xy" }] },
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
    expect(formatCorrectAnswers(["b", "e"])).toBe("b), e)");
    expect(formatCorrectAnswers(["a", "b", "e"])).toBe("a), b), e)");
  });

  it("derives letters from rows and builds a free-recall key", () => {
    const rows = [
      { key: "choice_1", text: "one", letter: "a)", isCorrect: true },
      { key: "choice_2", text: "two", letter: "b)", isCorrect: false },
      { key: "choice_3", text: "other", letter: "c)", isCorrect: true },
    ];
    expect(correctAnswerLetters(rows)).toEqual(["a", "c"]);
    expect(formatAnswerKey(rows)).toBe("a) one\nb) other");
  });

  it("drops correct_answers when it is not an allowed virtual token", () => {
    const segments = renderTemplateSegments(
      "{{front}}{{correct_answers}}",
      { front: "Q" },
      new Set([CHOICES_TOKEN]),
    );
    expect(segments).toEqual([{ kind: "text", text: "Q" }]);
  });

  it("substitutes virtual text without creating a marker", () => {
    const segments = renderTemplateSegments(
      "Correct answer(s): {{correct_answers}}\n{{explanation}}",
      { explanation: "" },
      VIRTUAL_TOKENS,
      { [CORRECT_ANSWERS_TOKEN]: "\na) Paris" },
    );
    expect(segments).toEqual([
      { kind: "text", text: "Correct answer(s): \na) Paris\n" },
    ]);
  });

  it("groups text around choices and keeps the answer marker inline", () => {
    const groups = groupSegments(
      [
        { kind: "text", text: "Correct answer(s): " },
        { kind: "correct_answers", text: "c)" },
        { kind: "text", text: "Explanation" },
        { kind: "choices" },
      ],
      "",
    );

    expect(groups).toEqual([
      {
        kind: "markdown",
        parts: [
          { kind: "text", text: "Correct answer(s): " },
          { kind: "correct_answers", text: "c)" },
          { kind: "text", text: "Explanation" },
        ],
      },
      { kind: "choices" },
    ]);
  });

  it("uses the supplied answer text for an empty marker and skips blanks", () => {
    const groups = groupSegments(
      [
        { kind: "text", text: "   " },
        { kind: "correct_answers", text: "" },
      ],
      "b), e)",
    );

    expect(groups).toEqual([
      {
        kind: "markdown",
        parts: [{ kind: "correct_answers", text: "b), e)" }],
      },
    ]);
  });

  it("keeps a key below an inline label", () => {
    expect(
      answerKeySeparator("{{front}}\nCorrect answer(s): {{correct_answers}}"),
    ).toBe("\n");
    expect(
      answerKeySeparator("{{front}}\nCorrect answer(s):\n{{correct_answers}}"),
    ).toBe("");
    expect(answerKeySeparator("{{front}}")).toBe("");
  });
});
