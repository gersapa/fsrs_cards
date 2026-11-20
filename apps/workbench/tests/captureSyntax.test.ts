import type { NoteTypeOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  captureClozeType,
  isCaptureShortcutType,
  parseCaptureSyntax,
  primaryCaptureFieldName,
  secondaryCaptureFieldName,
} from "../src/noteTypes/captureSyntax";

function type(
  key: string,
  kind: string,
  fields: string[],
): NoteTypeOut {
  return {
    note_type_id: `id-${key}`,
    key,
    name: key,
    kind,
    is_builtin: true,
    note_count: 0,
    latex_header: null,
    latex_footer: null,
    latex_svg: false,
    allows_multiple_correct: false,
    fields: fields.map((name, ordinal) => ({
      name,
      ordinal,
      required: ordinal === 0,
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
              template_id: `template-${key}`,
              key: "cloze",
              name: "Cloze",
              ordinal: 0,
              render: { kind: "cloze", field: fields[0] },
            },
          ]
        : [],
  } as unknown as NoteTypeOut;
}

describe("cloze sugar", () => {
  it("converts an answer and an optional hint to native cloze markers", () => {
    expect(parseCaptureSyntax("Main color is ==red==").text).toBe(
      "Main color is {{c1::red}}",
    );
    expect(
      parseCaptureSyntax("Main color is ==red|basic color==").text,
    ).toBe("Main color is {{c1::red::basic color}}");
  });

  it("numbers multiple pairs in order and continues after existing markers", () => {
    expect(
      parseCaptureSyntax("==red== and ==white==").text,
    ).toBe("{{c1::red}} and {{c2::white}}");
    expect(
      parseCaptureSyntax("{{c2::old}} then ==new==").text,
    ).toBe("{{c2::old}} then {{c3::new}}");
  });

  it("splits the hint at the first pipe", () => {
    expect(parseCaptureSyntax("==red|a|b==").text).toBe(
      "{{c1::red::a|b}}",
    );
  });

  it("keeps a single equals sign inside the answer", () => {
    expect(parseCaptureSyntax("A ==x=y== B").text).toBe(
      "A {{c1::x=y}} B",
    );
  });

  it("leaves spaced or escaped pairs alone", () => {
    expect(parseCaptureSyntax("== red ==").text).toBe("== red ==");
    expect(parseCaptureSyntax("==red ==").text).toBe("==red ==");
    expect(parseCaptureSyntax("\\==red==").text).toBe("\\==red==");
    expect(parseCaptureSyntax("==red\\==").text).toBe("==red\\==");
  });

  it("ignores pairs inside code, fields, links, and URLs", () => {
    const cases = [
      "`==red==`",
      "```\n==red==\n```",
      "{{field ==red==}}",
      "[label](https://example.com/a==b==)",
      "https://example.com/a==b==",
      "www.example.com/a==b==",
    ];
    for (const value of cases) {
      expect(parseCaptureSyntax(value).text).toBe(value);
    }
  });

  it("translates the caret through a conversion", () => {
    const result = parseCaptureSyntax("abc ==red==", {
      cloze: true,
      cursor: 11,
    });
    expect(result.text).toBe("abc {{c1::red}}");
    expect(result.cursor).toBe(result.text.length);
    expect(parseCaptureSyntax("abc ==red==", { cursor: 2 }).cursor).toBe(2);
  });

  it("detects but does not convert when cloze is disabled", () => {
    const result = parseCaptureSyntax("==red==", { cloze: false });
    expect(result.text).toBe("==red==");
    expect(result.detectedCloze).toBe(true);
    expect(result.cloze).toBeNull();
  });
});

describe("question/answer split", () => {
  it("splits the first top-level separator", () => {
    expect(parseCaptureSyntax("Question::Answer").split).toEqual({
      front: "Question",
      back: "Answer",
    });
    expect(parseCaptureSyntax("Q::A::B").split).toEqual({
      front: "Q",
      back: "A::B",
    });
  });

  it("supports a standalone multiline separator and trims the outer text", () => {
    expect(
      parseCaptureSyntax("first line\nsecond line\n::\nfour").split,
    ).toEqual({ front: "first line\nsecond line", back: "four" });
  });

  it("ignores separators inside cloze markers, code, URLs, and escapes", () => {
    expect(parseCaptureSyntax("{{c1::cell}} is::small").split).toEqual({
      front: "{{c1::cell}} is",
      back: "small",
    });
    expect(parseCaptureSyntax("`a::b`").split).toBeNull();
    expect(parseCaptureSyntax("```\na::b\n```").split).toBeNull();
    expect(parseCaptureSyntax("https://example.com/a::b").split).toBeNull();
    expect(parseCaptureSyntax("\\::").split).toBeNull();
    expect(parseCaptureSyntax("a:::b").split).toBeNull();
  });

  it("does not split an empty side", () => {
    expect(parseCaptureSyntax("::Answer").split).toBeNull();
    expect(parseCaptureSyntax("Question::").split).toBeNull();
  });

  it("lets cloze sugar win when both shortcuts appear", () => {
    const result = parseCaptureSyntax("Q::A ==red==");
    expect(result.text).toBe("Q::A {{c1::red}}");
    expect(result.split).toBeNull();
    expect(result.detectedSplit).toBe(true);
  });

  it("detects but does not split when splitting is disabled", () => {
    const result = parseCaptureSyntax("Q::A", { split: false });
    expect(result.split).toBeNull();
    expect(result.detectedSplit).toBe(true);
    expect(result.text).toBe("Q::A");
  });
});

describe("capture field helpers", () => {
  const basic = type("basic", "basic", ["front", "back"]);
  const cloze = type("cloze", "cloze", ["text", "back_extra"]);

  it("selects the question/front field for each note kind", () => {
    expect(primaryCaptureFieldName(basic)).toBe("front");
    expect(primaryCaptureFieldName(cloze)).toBe("text");
    expect(secondaryCaptureFieldName(basic)).toBe("back");
    expect(secondaryCaptureFieldName(cloze)).toBeNull();
  });

  it("prefers the built-in cloze type for a capture switch", () => {
    const clone = type("cloze_clone", "cloze", ["text"]);
    expect(captureClozeType([clone, cloze], basic)?.key).toBe("cloze");
    expect(captureClozeType([clone], basic)?.key).toBe("cloze_clone");
    expect(captureClozeType([basic], basic)).toBeNull();
    expect(captureClozeType([clone], cloze)?.key).toBe("cloze");
  });

  it("only authors the basic and cloze shapes", () => {
    expect(isCaptureShortcutType(basic)).toBe(true);
    expect(isCaptureShortcutType(cloze)).toBe(true);
    expect(isCaptureShortcutType(type("mc", "multiple_choice", ["front"]))).toBe(
      false,
    );
    expect(isCaptureShortcutType(null)).toBe(false);
  });
});
