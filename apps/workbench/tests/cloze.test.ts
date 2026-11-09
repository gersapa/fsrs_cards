import type { NoteTypeOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  clozeAnswer,
  clozeQuestion,
  renderPreview,
  type PreviewCard,
} from "../src/noteTypes/preview";

describe("cloze hints", () => {
  it("shows the hint on the question and the text on the answer", () => {
    const text = "The {{c1::capital::city}} is Paris";
    expect(clozeQuestion(text, 1)).toBe("The [city] is Paris");
    expect(clozeAnswer(text)).toBe("The capital is Paris");
  });

  it("keeps the plain placeholder when there is no hint", () => {
    expect(clozeQuestion("The {{c1::capital}} is Paris", 1)).toBe(
      "The [...] is Paris",
    );
  });
});

describe("cloze back extra", () => {
  const noteType = {
    note_type_id: "00000000-0000-4000-8000-000000000003",
    key: "cloze",
    name: "Cloze",
    kind: "cloze",
    is_builtin: true,
    note_count: 0,
    latex_header: null,
    latex_footer: null,
    latex_svg: false,
    allows_multiple_correct: false,
    quick_add: true,
    fields: [
      {
        name: "text",
        field_type: "text",
        required: true,
        description: null,
        font_name: null,
        font_size: null,
        html_editor: false,
        rtl: false,
        collapsed: false,
        exclude_from_search: false,
        sort_field: true,
        ordinal: 0,
      },
      {
        name: "back_extra",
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
    templates: [
      {
        template_id: "t",
        key: "cloze",
        name: "Cloze",
        ordinal: 0,
        render: {
          kind: "cloze",
          field: "text",
          extra_field: "back_extra",
        },
      },
    ],
  } as unknown as NoteTypeOut;
  const card: PreviewCard = {
    key: "cloze-1",
    label: "Cloze 1",
    templateKey: "cloze",
    ordinal: 1,
  };

  it("appends Back Extra to the answer and not the question", () => {
    const preview = renderPreview(
      noteType,
      card,
      { text: "The {{c1::heart}} pumps blood", back_extra: "**Note**" },
      [],
    );
    expect(preview.question).toBe("The [...] pumps blood");
    expect(preview.answer).toBe("The heart pumps blood<br>\n**Note**");
    expect(preview.back).toEqual([
      { kind: "text", text: "The heart pumps blood<br>\n**Note**" },
    ]);
  });

  it("ignores a blank Back Extra", () => {
    const preview = renderPreview(
      noteType,
      card,
      { text: "The {{c1::heart}} pumps blood", back_extra: "   " },
      [],
    );
    expect(preview.answer).toBe("The heart pumps blood");
  });
});
