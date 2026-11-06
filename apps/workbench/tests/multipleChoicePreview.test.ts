import type { NoteTypeOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  choiceOptionsFromFields,
  choiceSpecOf,
  renderPreview,
  stripChoicePrefix,
} from "../src/noteTypes/preview";

function mcNoteType(): NoteTypeOut {
  return {
    note_type_id: "00000000-0000-4000-8000-000000000004",
    key: "multiple_choice",
    name: "Multiple Choice",
    kind: "multiple_choice",
    is_builtin: true,
    note_count: 1,
    latex_header: null,
    latex_footer: null,
    latex_svg: false,
    allows_multiple_correct: false,
    quick_add: false,
    fields: [
      "front",
      "choice_1",
      "choice_2",
      "choice_3",
      "choice_4",
      "choice_5",
      "choice_6",
      "choice_7",
      "choice_8",
      "correct",
      "explanation",
    ].map((name, ordinal) => ({
      name,
      field_type: "text",
      required: name === "front" || name === "choice_1" || name === "choice_2",
      description: null,
      font_name: null,
      font_size: null,
      html_editor: false,
      rtl: false,
      collapsed: false,
      exclude_from_search: false,
      sort_field: ordinal === 0,
      ordinal,
    })),
    templates: [
      {
        template_id: "00000000-0000-4000-8000-000000001401",
        key: "mc_single",
        name: "Multiple Choice",
        ordinal: 0,
        render: {
          kind: "multiple_choice",
          question: "{{front}}\n{{choices}}",
          answer:
            "{{front}}\n{{choices}}\n" +
            "Correct answer(s): {{correct_answers}}\n{{explanation}}",
          choice_fields: [
            "choice_1",
            "choice_2",
            "choice_3",
            "choice_4",
            "choice_5",
            "choice_6",
            "choice_7",
            "choice_8",
          ],
          correct_field: "correct",
        },
      },
    ],
  };
}

describe("field-based multiple choice preview", () => {
  it("detects the template marker", () => {
    expect(choiceSpecOf(mcNoteType())?.correctField).toBe("correct");
  });

  it("strips only the prefix that matches the slot", () => {
    expect(stripChoicePrefix("a. Paris", 0)).toBe("Paris");
    expect(stripChoicePrefix("b) London", 1)).toBe("London");
    expect(stripChoicePrefix("c. Berlin", 1)).toBe("c. Berlin");
    expect(stripChoicePrefix("Paris", 0)).toBe("Paris");
  });

  it("derives options and correctness from fields", () => {
    const options = choiceOptionsFromFields(mcNoteType(), {
      front: "Capital of France?",
      choice_1: "a. Paris",
      choice_2: "b. London",
      choice_3: "",
      correct: "a",
    });
    expect(options).toEqual([
      { text: "Paris", is_correct: true },
      { text: "London", is_correct: false },
    ]);
  });

  it("renders the front and the derived options", () => {
    const content = renderPreview(
      mcNoteType(),
      {
        key: "mc_single-0",
        label: "Multiple Choice",
        templateKey: "mc_single",
        ordinal: 0,
      },
      {
        front: "Capital of France?",
        choice_1: "Paris",
        choice_2: "London",
        correct: "a",
      },
      [],
    );
    expect(content.question).toBe("Capital of France?");
    expect(content.options).toEqual(["Paris", "London"]);
    expect(content.correct).toEqual(["Paris"]);
    expect(content.answer).toBe("Capital of France?\n\nCorrect answer(s):");
    expect(content.freeRecall).toBe(false);
    expect(content.correctAnswersText).toBe("a)");
    expect(content.front.map((segment) => segment.kind)).toEqual([
      "text",
      "choices",
    ]);
    expect(content.back.map((segment) => segment.kind)).toEqual([
      "text",
      "choices",
      "text",
      "correct_answers",
      "text",
    ]);
  });

  it("labels authored choices contiguously after blank slots", () => {
    const content = renderPreview(
      mcNoteType(),
      {
        key: "mc_single-0",
        label: "Multiple Choice",
        templateKey: "mc_single",
        ordinal: 0,
      },
      {
        front: "Pick one",
        choice_1: "a. one",
        choice_2: "",
        choice_3: "c. three",
        correct: "c",
      },
      [],
    );
    expect(
      content.choices.map((row) => [row.letter, row.text, row.isCorrect]),
    ).toEqual([
      ["a)", "one", false],
      ["b)", "three", true],
    ]);
    expect(content.correctAnswersText).toBe("b)");
  });

  it("builds an answer key when the front has no choices token", () => {
    const noteType = mcNoteType();
    noteType.templates[0]!.render.question = "{{front}}";
    const content = renderPreview(
      noteType,
      {
        key: "mc_single-0",
        label: "Multiple Choice",
        templateKey: "mc_single",
        ordinal: 0,
      },
      {
        front: "Capital of France?",
        choice_1: "Paris",
        choice_2: "London",
        correct: "a",
      },
      [],
    );
    expect(content.freeRecall).toBe(true);
    expect(content.front.map((segment) => segment.kind)).toEqual(["text"]);
    expect(content.back).toEqual([
      {
        kind: "text",
        text: "Capital of France?\n\nCorrect answer(s): \na) Paris\n",
      },
    ]);
  });
});
