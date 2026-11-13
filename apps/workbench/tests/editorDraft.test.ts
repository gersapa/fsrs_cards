import type { NoteOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  defaultOptions,
  exportFileBase,
  previewText,
  sameFields,
  sameOptions,
  type OptionDraft,
} from "../src/noteEditor/editorDraft";

function note(overrides: Partial<NoteOut> = {}): NoteOut {
  return {
    guid: "guid-1",
    fields: {},
    options: [],
    ...overrides,
  } as NoteOut;
}

describe("note editor draft helpers", () => {
  it("builds a safe export file base from the first field", () => {
    expect(
      exportFileBase(note({ fields: { front: "  Hello: world/again  " } })),
    ).toBe("Hello- world-again");
  });

  it("falls back to the guid when the first field is empty", () => {
    expect(exportFileBase(note({ fields: { front: "   " } }))).toBe("guid-1");
    expect(exportFileBase(note())).toBe("guid-1");
  });

  it("creates two default multiple-choice options", () => {
    expect(defaultOptions()).toEqual([
      { text: "", is_correct: true },
      { text: "", is_correct: false },
    ]);
  });

  it("previews the front, prompt, or first cloze answer", () => {
    expect(previewText(note({ fields: { front: "Front" } }))).toBe("Front");
    expect(previewText(note({ fields: { front: "" } }))).toBe("(empty)");
    expect(previewText(note({ fields: { prompt: "Prompt" } }))).toBe("Prompt");
    expect(previewText(note({ fields: { prompt: "" } }))).toBe("(no prompt)");
    expect(
      previewText(note({ fields: { answer: "A {{c1::cloze}} answer" } })),
    ).toBe("A cloze answer");
    expect(previewText(note())).toBe("(empty)");
  });

  it("compares field maps with missing keys as empty", () => {
    expect(sameFields({ a: "1" }, { a: "1", b: "" })).toBe(true);
    expect(sameFields({ a: "1" }, { a: "2" })).toBe(false);
    expect(sameFields({ a: "" }, {})).toBe(true);
  });

  it("compares option drafts with saved options", () => {
    const draft: OptionDraft[] = [
      { text: "A", is_correct: true },
      { text: "B", is_correct: false },
    ];
    const saved = [
      { option_id: "o1", text: "A", is_correct: true },
      { option_id: "o2", text: "B", is_correct: false },
    ] as NoteOut["options"];
    expect(sameOptions(draft, saved)).toBe(true);
    expect(sameOptions([...draft, { text: "C", is_correct: false }], saved)).toBe(
      false,
    );
    expect(sameOptions([{ text: "B", is_correct: true }], saved)).toBe(false);
  });
});
