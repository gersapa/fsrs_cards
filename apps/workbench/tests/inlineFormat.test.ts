import { describe, expect, it } from "vitest";

import {
  applyInlineFormat,
  applyNoteFieldFormat,
  EMPTY_INLINE_FORMAT_STATE,
  HIGHLIGHT_CLASSES,
  HIGHLIGHT_COLORS,
  highlightColorFromClass,
  highlightFormat,
  inlineFormatTags,
  locateNoteFieldSelection,
  locateSelectionInFields,
  mapClozeSelectionRange,
  type InlineFormat,
  type InlineFormatState,
} from "../src/noteTypes/inlineFormat";

function activeState(
  overrides: Partial<InlineFormatState>,
): InlineFormatState {
  return { ...EMPTY_INLINE_FORMAT_STATE, ...overrides };
}

function innerRange(
  wrapped: string,
  open: string,
  close: string,
): {
  start: number;
  end: number;
} {
  return { start: open.length, end: wrapped.length - close.length };
}

describe("inlineFormat", () => {
  it("wraps each style and unwraps the exact same selection", () => {
    const source = "Aquagenic pruritus (itching).";
    const selected = "Aquagenic pruritus";
    const range = { start: 0, end: selected.length };
    const cases: Array<[InlineFormat, string]> = [
      ["bold", "b"],
      ["italic", "i"],
      ["underline", "u"],
      ["strike", "s"],
    ];
    for (const [format, tag] of cases) {
      const open = `<${tag}>`;
      const close = `</${tag}>`;
      const wrapped = applyInlineFormat(source, range, format);
      expect(wrapped).toBe(`${open}${selected}${close} (itching).`);
      if (wrapped === null) {
        throw new Error("expected a wrap");
      }
      const toggled = applyInlineFormat(
        wrapped,
        { start: open.length, end: open.length + selected.length },
        format,
      );
      expect(toggled).toBe(source);
    }
  });

  it("does not nest the same style", () => {
    const source = "<b>Aquagenic pruritus</b>";
    expect(
      applyInlineFormat(source, { start: 13, end: 21 }, "bold"),
    ).toBeNull();
    expect(
      applyInlineFormat(
        "**bold text**",
        { start: 5, end: 9 },
        "bold",
        activeState({ bold: true }),
      ),
    ).toBeNull();
  });

  it("nests a different style inside an existing one", () => {
    const source = "<b>Aquagenic pruritus</b>";
    const wrapped = applyInlineFormat(source, { start: 3, end: 21 }, "italic");
    expect(wrapped).toBe("<b><i>Aquagenic pruritus</i></b>");
  });

  it("wraps a range that contains a complete element", () => {
    const source = "pre <b>world</b> post";
    expect(applyInlineFormat(source, { start: 0, end: source.length }, "italic")).toBe(
      "<i>pre <b>world</b> post</i>",
    );
  });

  it("rejects a selection that only partially overlaps an element", () => {
    const source = "<b>world</b> rest";
    expect(
      applyInlineFormat(source, { start: 3, end: source.length }, "italic"),
    ).toBeNull();
  });

  it("unwraps exact Markdown emphasis delimiters", () => {
    const cases: Array<[string, { start: number; end: number }, InlineFormat, string]> = [
      ["**bold** text", { start: 2, end: 6 }, "bold", "bold text"],
      ["__bold__ text", { start: 2, end: 6 }, "bold", "bold text"],
      ["*ital* text", { start: 1, end: 5 }, "italic", "ital text"],
      ["_ital_ text", { start: 1, end: 5 }, "italic", "ital text"],
      ["~~gone~~ text", { start: 2, end: 6 }, "strike", "gone text"],
    ];
    for (const [source, range, format, expected] of cases) {
      expect(applyInlineFormat(source, range, format)).toBe(expected);
    }
  });

  it("leaves mixed emphasis runs alone instead of corrupting them", () => {
    expect(
      applyInlineFormat(
        "***both***",
        { start: 3, end: 7 },
        "bold",
        activeState({ bold: true }),
      ),
    ).toBeNull();
  });

  it("applies, toggles, and switches each highlight color", () => {
    const source = "Aquagenic pruritus";
    for (const color of HIGHLIGHT_COLORS) {
      const open = `<mark class="${HIGHLIGHT_CLASSES[color]}">`;
      const close = "</mark>";
      const wrapped = applyInlineFormat(
        source,
        { start: 0, end: source.length },
        highlightFormat(color),
      );
      expect(wrapped).toBe(`${open}${source}${close}`);
      if (wrapped === null) {
        throw new Error("expected a highlight");
      }
      expect(
        applyInlineFormat(
          wrapped,
          { start: open.length, end: open.length + source.length },
          highlightFormat(color),
        ),
      ).toBe(source);    }

    const red = `<mark class="hl-red">${source}</mark>`;
    const switched = applyInlineFormat(
      red,
      innerRange(red, '<mark class="hl-red">', "</mark>"),
      highlightFormat("blue"),
    );
    expect(switched).toBe(`<mark class="hl-blue">${source}</mark>`);
  });

  it("does not nest a highlight inside an existing one", () => {
    const source = '<mark class="hl-red">hello world</mark>';
    expect(
      applyInlineFormat(
        source,
        { start: 21 + 6, end: 21 + 11 },
        highlightFormat("blue"),
      ),
    ).toBeNull();
    expect(
      applyInlineFormat(
        source,
        { start: 21 + 6, end: 21 + 11 },
        highlightFormat("red"),
        activeState({ highlight: "red" }),
      ),
    ).toBeNull();
  });

  it("allows style wrappers inside a highlight and highlights inside a style", () => {
    const marked = '<mark class="hl-red">hello</mark>';
    expect(
      applyInlineFormat(marked, { start: 21, end: 26 }, "underline"),
    ).toBe('<mark class="hl-red"><u>hello</u></mark>');

    const bold = "<b>hello</b>";
    expect(
      applyInlineFormat(bold, { start: 3, end: 8 }, highlightFormat("yellow")),
    ).toBe('<b><mark class="hl-yellow">hello</mark></b>');
  });

  it("adds a highlight class to an unclassed mark", () => {
    const source = "<mark>high</mark>";
    expect(
      applyInlineFormat(source, { start: 6, end: 10 }, highlightFormat("green")),
    ).toBe('<mark class="hl-green">high</mark>');
  });

  it("rejects invalid or whitespace-only ranges", () => {
    const source = "hello world";
    expect(applyInlineFormat(source, { start: 0, end: 0 }, "bold")).toBeNull();
    expect(applyInlineFormat(source, { start: 5, end: 5 }, "bold")).toBeNull();
    expect(applyInlineFormat(source, { start: 5, end: 6 }, "bold")).toBeNull();
    expect(applyInlineFormat(source, { start: -1, end: 3 }, "bold")).toBeNull();
    expect(applyInlineFormat(source, { start: 0, end: 99 }, "bold")).toBeNull();
    expect(applyInlineFormat(source, { start: 0.5, end: 2 }, "bold")).toBeNull();
  });

  it("maps highlight classes and format tags", () => {
    expect(highlightColorFromClass("hl-blue other")).toBe("blue");
    expect(highlightColorFromClass("hl-orange")).toBe("orange");
    expect(highlightColorFromClass("c-red")).toBeNull();
    expect(highlightColorFromClass(null)).toBeNull();
    expect(inlineFormatTags("bold")).toEqual({ open: "<b>", close: "</b>" });
    expect(inlineFormatTags("highlight:orange")).toEqual({
      open: '<mark class="hl-orange">',
      close: "</mark>",
    });
    expect(HIGHLIGHT_COLORS).toEqual([
      "red",
      "orange",
      "yellow",
      "green",
      "blue",
    ]);
  });
});

describe("locateSelectionInFields", () => {
  it("uses field copies in expanded segment text and keeps repeated words exact", () => {
    const fields = { Front: "cancer and cancer", Back: "other" };
    const second = fields.Front.indexOf("cancer", 7);
    expect(
      locateSelectionInFields(fields, fields.Front, {
        start: second,
        end: second + 6,
      }),
    ).toEqual({ field: "Front", start: second, end: second + 6 });
  });

  it("maps the answer copy to its owning field", () => {
    const fields = { Front: "alpha", Back: "beta" };
    const segment = "alpha\n\nbeta";
    expect(locateSelectionInFields(fields, segment, { start: 0, end: 5 })).toEqual({
      field: "Front",
      start: 0,
      end: 5,
    });
    expect(locateSelectionInFields(fields, segment, { start: 7, end: 11 })).toEqual({
      field: "Back",
      start: 0,
      end: 4,
    });
  });

  it("stays conservative when identical values could belong to either field", () => {
    const fields = { Front: "same", Back: "same" };
    const segment = "same\n\nsame";
    expect(
      locateSelectionInFields(fields, segment, { start: 0, end: 4 }),
    ).toBeNull();
    expect(
      locateSelectionInFields(fields, segment, { start: 6, end: 10 }),
    ).toBeNull();
  });

  it("hides template literal text and ambiguous transformed matches", () => {
    expect(
      locateSelectionInFields({ Front: "alpha" }, "Hint: alpha", {
        start: 0,
        end: 4,
      }),
    ).toBeNull();
    expect(
      locateSelectionInFields({ Front: "x", Back: "x" }, "x and y", {
        start: 0,
        end: 1,
      }),
    ).toBeNull();
  });

  it("falls back to a unique selected slice for transformed output", () => {
    expect(
      locateSelectionInFields({ Text: "<b>hello</b>" }, "hello", {
        start: 0,
        end: 5,
      }),
    ).toEqual({ field: "Text", start: 3, end: 8 });
  });
});

describe("applyNoteFieldFormat", () => {
  it("unwraps existing Markdown bold that covers the selection", () => {
    const fields = { Front: "**bold** text" };
    expect(
      applyNoteFieldFormat(
        fields,
        fields.Front,
        { start: 2, end: 6 },
        "bold",
        activeState({ bold: true }),
      ),
    ).toEqual({ field: "Front", value: "bold text" });
  });

  it("wraps the raw field source in the requested format", () => {
    const fields = { Front: "**bold** text" };
    expect(
      applyNoteFieldFormat(fields, fields.Front, { start: 9, end: 13 }, "highlight:yellow"),
    ).toEqual({
      field: "Front",
      value: '**bold** <mark class="hl-yellow">text</mark>',
    });
  });

  it("returns null when the selection cannot be located", () => {
    expect(
      applyNoteFieldFormat(
        { Front: "alpha" },
        "Hint: alpha",
        { start: 0, end: 4 },
        "bold",
      ),
    ).toBeNull();
  });
});

describe("cloze field mapping", () => {
  const field =
    "An elderly patient has {{c1::chondrocalcinosis}} and {{c2::pseudogout}}.";
  const question = "An elderly patient has [...] and pseudogout.";
  const answer = "An elderly patient has chondrocalcinosis and pseudogout.";

  it("maps answer-side text inside a cloze back to its raw slot", () => {
    const start = answer.indexOf("chondrocalcinosis");
    const rawStart = field.indexOf("chondrocalcinosis");
    expect(
      mapClozeSelectionRange(field, answer, {
        start,
        end: start + "chondrocalcinosis".length,
      }),
    ).toEqual({ start: rawStart, end: rawStart + "chondrocalcinosis".length });
  });

  it("maps visible non-target clozes and literal text on the question side", () => {
    const pseudo = question.indexOf("pseudogout");
    const rawPseudo = field.lastIndexOf("pseudogout");
    expect(
      mapClozeSelectionRange(field, question, {
        start: pseudo,
        end: pseudo + "pseudogout".length,
      }),
    ).toEqual({
      start: rawPseudo,
      end: rawPseudo + "pseudogout".length,
    });

    const literal = question.indexOf("elderly");
    expect(
      mapClozeSelectionRange(field, question, {
        start: literal,
        end: literal + "elderly".length,
      }),
    ).toEqual({
      start: field.indexOf("elderly"),
      end: field.indexOf("elderly") + "elderly".length,
    });
  });

  it("rejects the generated placeholder and selections crossing a marker", () => {
    const placeholder = question.indexOf("[...]");
    expect(
      mapClozeSelectionRange(field, question, {
        start: placeholder,
        end: placeholder + 5,
      }),
    ).toBeNull();
    const crossing = answer.indexOf("chondrocalcinosis and");
    expect(
      mapClozeSelectionRange(field, answer, {
        start: crossing,
        end: crossing + "chondrocalcinosis and".length,
      }),
    ).toBeNull();
    expect(
      mapClozeSelectionRange("plain field", "plain field", {
        start: 0,
        end: 5,
      }),
    ).toEqual({ start: 0, end: 5 });
    expect(
      mapClozeSelectionRange(field, "unrelated rendered text", {
        start: 0,
        end: 5,
      }),
    ).toBeNull();
  });

  it("maps hint text to the raw hint slot and rejects its brackets", () => {
    const hinted = "A {{c1::kidney::organ}} filters blood";
    const hintedQuestion = "A [organ] filters blood";
    const hintStart = hintedQuestion.indexOf("organ");
    const rawHintStart = hinted.indexOf("organ");
    expect(
      mapClozeSelectionRange(hinted, hintedQuestion, {
        start: hintStart,
        end: hintStart + "organ".length,
      }),
    ).toEqual({ start: rawHintStart, end: rawHintStart + "organ".length });
    expect(
      mapClozeSelectionRange(hinted, hintedQuestion, {
        start: hintStart - 1,
        end: hintStart + "organ".length,
      }),
    ).toBeNull();
  });

  it("distinguishes repeated words inside and outside a cloze", () => {
    const repeated = "{{c1::cancer}} and cancer";
    const rendered = "cancer and cancer";
    const fields = { Text: repeated };
    expect(
      locateNoteFieldSelection(fields, rendered, { start: 0, end: 6 }),
    ).toEqual({ field: "Text", start: 6, end: 12 });
    expect(
      locateNoteFieldSelection(fields, rendered, { start: 11, end: 17 }),
    ).toEqual({ field: "Text", start: 19, end: 25 });
    expect(
      applyNoteFieldFormat(fields, rendered, { start: 0, end: 6 }, highlightFormat("yellow")),
    ).toEqual({
      field: "Text",
      value: '{{c1::<mark class="hl-yellow">cancer</mark>}} and cancer',
    });
    expect(
      applyNoteFieldFormat(fields, rendered, { start: 11, end: 17 }, "bold"),
    ).toEqual({
      field: "Text",
      value: "{{c1::cancer}} and <b>cancer</b>",
    });
  });

  it("round-trips a cloze field through a format and its exact toggle", () => {
    const wrapped = applyNoteFieldFormat(
      { Text: field },
      answer,
      { start: answer.indexOf("pseudogout"), end: answer.indexOf("pseudogout") + 10 },
      "underline",
    );
    expect(wrapped).toEqual({
      field: "Text",
      value:
        "An elderly patient has {{c1::chondrocalcinosis}} and {{c2::<u>pseudogout</u>}}.",
    });
    if (wrapped === null) {
      throw new Error("expected a cloze format");
    }
    const renderedAfter =
      "An elderly patient has chondrocalcinosis and <u>pseudogout</u>.";
    const inner = renderedAfter.indexOf("pseudogout");
    const toggled = applyNoteFieldFormat(
      { Text: wrapped.value },
      renderedAfter,
      { start: inner, end: inner + "pseudogout".length },
      "underline",
    );
    expect(toggled).toEqual({ field: "Text", value: field });
  });
});
