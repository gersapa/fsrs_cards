import type { NoteTypeOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  hasClozeDeletion,
  insertClozeDeletion,
  isQuickAddCompatible,
  nextClozeOrdinal,
  quickAddTypes,
  resolveQuickAddType,
} from "../src/noteTypes/quickAdd";

function type(
  id: string,
  kind: string,
  fieldNames: string[],
  options: {
    quickAdd?: boolean;
    clozeField?: string;
    optionalFields?: string[];
  } = {},
): NoteTypeOut {
  return {
    note_type_id: id,
    key: id,
    name: id,
    kind,
    is_builtin: true,
    note_count: 0,
    latex_header: null,
    latex_footer: null,
    latex_svg: false,
    allows_multiple_correct: false,
    quick_add: options.quickAdd ?? false,
    fields: fieldNames.map((name, ordinal) => ({
      name,
      ordinal,
      required: !(options.optionalFields ?? []).includes(name),
      field_type: "text",
      rtl: false,
      font_name: null,
      font_size: null,
      html_editor: false,
      collapsed: false,
      description: "",
      exclude_from_search: false,
      sort_field: false,
    })),
    templates:
      kind === "cloze"
        ? [
            {
              template_id: `template-${id}`,
              key: "cloze",
              name: "Cloze",
              ordinal: 0,
              render: {
                kind: "cloze",
                field: options.clozeField ?? fieldNames[0],
              },
            },
          ]
        : [],
  } as unknown as NoteTypeOut;
}

describe("quick-add compatibility", () => {
  it("accepts basic one- and two-field types", () => {
    expect(isQuickAddCompatible(type("one", "basic", ["front"]))).toBe(true);
    expect(
      isQuickAddCompatible(type("two", "basic", ["front", "back"])),
    ).toBe(true);
    expect(
      isQuickAddCompatible(type("three", "basic", ["front", "back", "extra"])),
    ).toBe(false);
    expect(
      isQuickAddCompatible(
        type("three-optional", "basic", ["front", "back", "source"], {
          optionalFields: ["source"],
        }),
      ),
    ).toBe(true);
  });

  it("accepts a cloze type when its non-cloze fields are optional", () => {
    expect(isQuickAddCompatible(type("cloze", "cloze", ["text"]))).toBe(true);
    expect(
      isQuickAddCompatible(
        type("cloze-back-extra", "cloze", ["text", "back_extra"], {
          optionalFields: ["back_extra"],
        }),
      ),
    ).toBe(true);
    expect(
      isQuickAddCompatible(
        type("cloze-extra", "cloze", ["text", "source"]),
      ),
    ).toBe(false);
    expect(
      isQuickAddCompatible(
        type("cloze-mismatch", "cloze", ["text"], { clozeField: "body" }),
      ),
    ).toBe(false);
  });

  it("rejects multiple choice", () => {
    expect(
      isQuickAddCompatible(type("mc", "multiple_choice", ["front"])),
    ).toBe(false);
  });
});

describe("cloze insertion", () => {
  it("finds the next ordinal", () => {
    expect(nextClozeOrdinal("plain")).toBe(1);
    expect(nextClozeOrdinal("{{c1::one}}")).toBe(2);
    expect(
      nextClozeOrdinal("{{c1::one}} and {{c3::three::hint}}"),
    ).toBe(4);
  });

  it("wraps a selection and leaves the caret after it", () => {
    const result = insertClozeDeletion("the cell is small", 4, 8);
    expect(result.value).toBe("the {{c1::cell}} is small");
    expect(result.selectionStart).toBe(14);
    expect(result.selectionEnd).toBe(14);
  });

  it("inserts and selects the placeholder when nothing is selected", () => {
    const result = insertClozeDeletion("the  is small", 4, 4);
    expect(result.value).toBe("the {{c1::text}} is small");
    expect(result.selectionStart).toBe(10);
    expect(result.selectionEnd).toBe(14);
  });

  it("uses the requested ordinal and clamps out-of-range selections", () => {
    const result = insertClozeDeletion("abc", 10, 12, 2);
    expect(result.value).toBe("abc{{c2::text}}");
    expect(hasClozeDeletion(result.value)).toBe(true);
  });
});

describe("quick type selection", () => {
  const basic = type("basic", "basic", ["front", "back"], {
    quickAdd: true,
  });
  const cloze = type("cloze", "cloze", ["text"], { quickAdd: true });
  const reversed = type("reversed", "basic", ["front", "back"]);
  const mc = type("mc", "multiple_choice", ["front"], { quickAdd: true });

  it("returns marked compatible types only", () => {
    expect(quickAddTypes([basic, cloze, reversed, mc]).map((item) => item.key))
      .toEqual(["basic", "cloze"]);
  });

  it("falls back to all compatible types when nothing is marked", () => {
    expect(
      quickAddTypes([
        type("basic", "basic", ["front"], { quickAdd: false }),
        type("cloze", "cloze", ["text"], { quickAdd: false }),
        reversed,
        type("mc", "multiple_choice", ["front"], { quickAdd: false }),
      ]).map((item) => item.key),
    ).toEqual(["basic", "cloze", "reversed"]);
  });

  it("returns nothing when only incompatible types are marked", () => {
    const plainBasic = type("plain", "basic", ["front"], { quickAdd: false });
    expect(quickAddTypes([plainBasic, mc])).toEqual([]);
  });

  it("prefers the remembered id and otherwise takes the first", () => {
    expect(
      resolveQuickAddType([basic, cloze], cloze.note_type_id)?.key,
    ).toBe("cloze");
    expect(resolveQuickAddType([basic, cloze], "missing")?.key).toBe("basic");
    expect(resolveQuickAddType([cloze, basic], null)?.key).toBe("basic");
    expect(resolveQuickAddType([mc], basic.note_type_id)).toBeNull();
  });
});
