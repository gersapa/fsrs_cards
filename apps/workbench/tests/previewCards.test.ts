import type { NoteTypeOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import { previewCards } from "../src/noteTypes/preview";

function noteType(
  templates: Array<{ key: string; name: string; render: Record<string, unknown> }>,
): NoteTypeOut {
  return {
    key: "custom",
    name: "Custom",
    note_type_id: "00000000-0000-4000-8000-0000000000aa",
    kind: "basic",
    is_builtin: false,
    note_count: 0,
    latex_header: null,
    latex_footer: null,
    latex_svg: false,
    sort_field_index: 0,
    fields: [
      {
        name: "front",
        field_type: "text",
        required: true,
        description: null,
        font_name: null,
        font_size: null,
        html_editor: false,
        rtl: false,
        collapsed: false,
        exclude_from_search: false,
        sort_field: false,
        ordinal: 0,
      },
      {
        name: "add_reverse",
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
        ordinal: 1,
      },
    ],
    templates: templates.map((template, ordinal) => ({
      template_id: `00000000-0000-4000-8000-00000000010${ordinal}`,
      ordinal,
      ...template,
    })),
  } as unknown as NoteTypeOut;
}

const FORWARD = {
  key: "forward",
  name: "Forward",
  render: { kind: "basic", question: "{{front}}", answer: "{{front}}" },
};

const REVERSE = {
  key: "reverse",
  name: "Reverse",
  render: {
    kind: "basic",
    question: "{{front}}",
    answer: "{{front}}",
    requires_field: "add_reverse",
  },
};

describe("previewCards", () => {
  it("skips a template whose requires_field is blank, like card generation", () => {
    const type = noteType([FORWARD, REVERSE]);
    expect(previewCards(type, { front: "q", add_reverse: "" })).toHaveLength(1);
  });

  it("shows the conditional card once its field has a value", () => {
    const type = noteType([FORWARD, REVERSE]);
    const cards = previewCards(type, { front: "q", add_reverse: "y" });
    expect(cards.map((card) => card.templateKey)).toEqual(["forward", "reverse"]);
  });
});
