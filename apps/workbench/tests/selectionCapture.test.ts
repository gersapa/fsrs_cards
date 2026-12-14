import { describe, expect, it } from "vitest";

import {
  MAX_SELECTION_LENGTH,
  normalizeQuickNoteSelection,
} from "../src/shell/fastAdd/selectionCapture";

describe("Quick Add selection text", () => {
  it("tidies indentation and spacing but keeps paragraphs", () => {
    expect(
      normalizeQuickNoteSelection(
        "  The cell membrane\r\n\tcontrols entry.  \r\n\r\n\r\n  It is   selective.  ",
      ),
    ).toEqual({
      text: "The cell membrane\ncontrols entry.\n\nIt is selective.",
      truncated: false,
    });
  });

  it("returns empty text for a blank selection", () => {
    expect(normalizeQuickNoteSelection(" \n\t  ")).toEqual({
      text: "",
      truncated: false,
    });
  });

  it("cuts a long selection at a word boundary and flags it", () => {
    const words = Array.from({ length: 500 }, (_, index) => `word${index}`);
    const raw = words.join(" ");
    const result = normalizeQuickNoteSelection(raw);
    expect(result.truncated).toBe(true);
    expect(result.text.length).toBeLessThanOrEqual(MAX_SELECTION_LENGTH);
    expect(result.text).not.toMatch(/\s$/);
    // The cut lands after a whole word, never inside one.
    expect(raw[result.text.length]).toBe(" ");
    expect(raw.startsWith(result.text)).toBe(true);
  });

  it("does not flag text at the limit", () => {
    const text = "a".repeat(MAX_SELECTION_LENGTH);
    expect(normalizeQuickNoteSelection(text)).toEqual({
      text,
      truncated: false,
    });
  });
});
