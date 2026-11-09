import type { NoteTypeOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  droppedPositionalValues,
  mapFieldsPositionally,
} from "../src/noteEditor/noteTypeMapping";

function noteType(key: string, fieldNames: string[]): NoteTypeOut {
  return {
    key,
    name: key,
    note_type_id: "00000000-0000-4000-8000-0000000000aa",
    kind: "basic",
    is_builtin: false,
    note_count: 0,
    latex_header: null,
    latex_footer: null,
    latex_svg: false,
    allows_multiple_correct: false,
    quick_add: false,
    fields: fieldNames.map((name, ordinal) => ({
      name,
      field_type: "text",
      required: false,
      description: null,
      font_name: null,
      font_size: null,
      html_editor: false,
      rtl: false,
      collapsed: false,
      exclude_from_search: false,
      sort_field: false,
      ordinal,
    })),
    templates: [],
  };
}

describe("positional note-type mapping", () => {
  it("keeps same-shaped fields by position", () => {
    const basic = noteType("basic", ["front", "back"]);
    const reversed = noteType("basic_reversed", ["front", "back"]);

    expect(
      mapFieldsPositionally(basic, reversed, { front: "Q", back: "A" }),
    ).toEqual({ front: "Q", back: "A" });
  });

  it("maps same-count fields with different names by position", () => {
    const source = noteType("source", ["question", "answer"]);
    const target = noteType("target", ["front", "back"]);

    expect(
      mapFieldsPositionally(source, target, {
        question: "First",
        answer: "Second",
      }),
    ).toEqual({ front: "First", back: "Second" });
  });

  it("fills extra target fields empty and drops extra source values", () => {
    const basic = noteType("basic", ["front", "back"]);
    const optional = noteType("basic_optional_reversed", [
      "front",
      "back",
      "add_reverse",
    ]);

    expect(
      mapFieldsPositionally(basic, optional, { front: "Q", back: "A" }),
    ).toEqual({ front: "Q", back: "A", add_reverse: "" });

    const filled = { front: "Q", back: "A", add_reverse: "yes" };
    expect(
      mapFieldsPositionally(optional, basic, filled),
    ).toEqual({ front: "Q", back: "A" });
    expect(droppedPositionalValues(optional, basic, filled)).toEqual([
      "add_reverse",
    ]);
  });

  it("maps the cloze text field to the first basic field", () => {
    const cloze = noteType("cloze", ["text"]);
    const basic = noteType("basic", ["front", "back"]);

    expect(
      mapFieldsPositionally(cloze, basic, { text: "{{c1::Paris}}" }),
    ).toEqual({ front: "{{c1::Paris}}", back: "" });
  });

  it("maps the basic answer into Cloze Back Extra", () => {
    const basic = noteType("basic", ["front", "back"]);
    const cloze = noteType("cloze", ["text", "back_extra"]);

    expect(
      mapFieldsPositionally(basic, cloze, { front: "Q", back: "A" }),
    ).toEqual({ text: "Q", back_extra: "A" });
    expect(
      droppedPositionalValues(basic, cloze, { front: "Q", back: "A" }),
    ).toEqual([]);
  });
});
