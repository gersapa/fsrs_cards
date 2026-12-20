import { describe, expect, it } from "vitest";

import {
  applyInlineFormat,
  applyNoteFieldFormat,
  deleteInlineRange,
  deleteNoteFieldRange,
  EMPTY_INLINE_FORMAT_STATE,
  HIGHLIGHT_CLASSES,
  HIGHLIGHT_COLORS,
  INLINE_SYMBOLS,
  highlightColorFromClass,
  highlightFormat,
  inlineFormatTags,
  insertInlineText,
  insertNoteFieldText,
  isInlineInsertOffset,
  locateNoteFieldCaret,
  locateNoteFieldRange,
  locateNoteFieldSelection,
  locateSelectionInFields,
  mapClozeCaretOffset,
  mapClozeSelectionRange,
  replaceInlineSelection,
  replaceNoteFieldSelection,
  wordRangeInText,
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
      ["superscript", "sup"],
      ["subscript", "sub"],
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
    expect(inlineFormatTags("superscript")).toEqual({
      open: "<sup>",
      close: "</sup>",
    });
    expect(inlineFormatTags("subscript")).toEqual({
      open: "<sub>",
      close: "</sub>",
    });
    expect(HIGHLIGHT_COLORS).toEqual([
      "red",
      "orange",
      "yellow",
      "green",
      "blue",
    ]);
  });

  it("offers the extended study symbol set", () => {
    expect(INLINE_SYMBOLS.map((entry) => entry.symbol)).toEqual([
      "↑",
      "↓",
      "→",
      "←",
      "±",
      "×",
      "÷",
      "≈",
      "≠",
      "≤",
      "≥",
      "°",
      "µ",
      "Δ",
      "α",
      "β",
      "✓",
      "✗",
    ]);
    expect(new Set(INLINE_SYMBOLS.map((entry) => entry.label)).size).toBe(18);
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

describe("replaceNoteFieldSelection", () => {
  it("replaces the selected rendered text with the symbol", () => {
    expect(
      replaceInlineSelection("blood pressure rises", { start: 15, end: 20 }, "↑"),
    ).toBe("blood pressure ↑");
    expect(
      replaceInlineSelection("<b>hello</b>", { start: 3, end: 8 }, "→"),
    ).toBe("<b>→</b>");
    expect(
      replaceInlineSelection("<b>hello</b> rest", { start: 0, end: 17 }, "✓"),
    ).toBe("✓");
  });

  it("rejects invalid, whitespace, and tag-crossing ranges", () => {
    expect(replaceInlineSelection("hello", { start: 0, end: 0 }, "↑")).toBeNull();
    expect(replaceInlineSelection("hello", { start: -1, end: 2 }, "↑")).toBeNull();
    expect(replaceInlineSelection("hello", { start: 0, end: 2 }, "")).toBeNull();
    expect(replaceInlineSelection("a   b", { start: 1, end: 4 }, "↑")).toBeNull();
    expect(
      replaceInlineSelection("<b>hello</b> rest", { start: 1, end: 4 }, "↑"),
    ).toBeNull();
    expect(
      replaceInlineSelection("<b>hello</b> rest", { start: 6, end: 10 }, "↑"),
    ).toBeNull();
  });

  it("maps rendered selection through fields, cloze answers, and hints", () => {
    expect(
      replaceNoteFieldSelection(
        { Front: "rises and rises" },
        "rises and rises",
        { start: 10, end: 15 },
        "↑",
      ),
    ).toEqual({ field: "Front", value: "rises and ↑" });
    expect(
      replaceNoteFieldSelection(
        { Text: "{{c1::cancer}} and cancer" },
        "cancer and cancer",
        { start: 0, end: 6 },
        "✓",
      ),
    ).toEqual({ field: "Text", value: "{{c1::✓}} and cancer" });
    expect(
      replaceNoteFieldSelection(
        { Text: "A {{c1::kidney::organ}} filters blood" },
        "A [organ] filters blood",
        { start: 3, end: 8 },
        "→",
      ),
    ).toEqual({ field: "Text", value: "A {{c1::kidney::→}} filters blood" });
    expect(
      replaceNoteFieldSelection(
        { Front: "alpha" },
        "Hint: alpha",
        { start: 0, end: 4 },
        "↑",
      ),
    ).toBeNull();
  });
});

describe("insertInlineText and caret mapping", () => {
  it("inserts literal text at a valid offset and keeps wrappers", () => {
    expect(insertInlineText("glucose", 7, "↑")).toBe("glucose↑");
    expect(insertInlineText("glucose", 0, "↑")).toBe("↑glucose");
    expect(insertInlineText("<b>hello</b>", 3, "→")).toBe("<b>→hello</b>");
    expect(insertInlineText("<b>hello</b>", 8, "→")).toBe("<b>hello→</b>");
    expect(insertInlineText("<b>hello</b>", 4, "→")).toBe("<b>h→ello</b>");
    expect(insertInlineText("<b>hello</b>", 0, "→")).toBe("→<b>hello</b>");
    expect(insertInlineText("<b>hello</b>", 12, "→")).toBe("<b>hello</b>→");
    expect(insertInlineText("hello", 5, "")).toBeNull();
    expect(insertInlineText("hello", 6, "↑")).toBeNull();
    expect(insertInlineText("hello", 1.5, "↑")).toBeNull();
    expect(insertInlineText("<b>hello</b>", 1, "↑")).toBeNull();
    expect(insertInlineText("<b>hello</b>", 9, "↑")).toBeNull();
    expect(isInlineInsertOffset("<b>hello</b>", 4)).toBe(true);
    expect(isInlineInsertOffset("<b>hello</b>", 1)).toBe(false);
  });

  it("locates a caret in field copies and rejects literals or ambiguity", () => {
    expect(
      locateNoteFieldCaret({ Front: "rises and rises" }, "rises and rises", 5),
    ).toEqual({ field: "Front", offset: 5 });
    expect(
      locateNoteFieldCaret({ Front: "cat", Back: "dog" }, "Pet: cat", 2),
    ).toBeNull();
    expect(
      locateNoteFieldCaret({ Front: "cat", Back: "dog" }, "Pet: cat", 5),
    ).toEqual({ field: "Front", offset: 0 });
    expect(
      locateNoteFieldCaret({ Front: "cat", Back: "dog" }, "Pet: cat", 8),
    ).toEqual({ field: "Front", offset: 3 });
    expect(
      locateNoteFieldCaret({ Front: "same", Back: "same" }, "same", 2),
    ).toBeNull();
  });

  it("maps a caret through cloze answers, hints, and placeholder rejection", () => {
    const field = "The {{c1::mitochondria}} makes ATP";
    const rendered = "The mitochondria makes ATP";
    expect(mapClozeCaretOffset(field, rendered, 6)).toBe(12);
    expect(
      locateNoteFieldCaret({ Text: field }, rendered, 6),
    ).toEqual({ field: "Text", offset: 12 });
    expect(
      insertNoteFieldText({ Text: field }, rendered, 6, "↑"),
    ).toEqual({
      field: "Text",
      value: "The {{c1::mi↑tochondria}} makes ATP",
    });
    expect(
      mapClozeCaretOffset(field, rendered, 12),
    ).toBe(18);
    expect(
      mapClozeCaretOffset(field, "The [...] makes ATP", 6),
    ).toBeNull();
    expect(
      locateNoteFieldCaret({ Text: field }, "The [...] makes ATP", 6),
    ).toBeNull();

    const hinted = "A {{c1::kidney::organ}} filters blood";
    expect(
      insertNoteFieldText(
        { Text: hinted },
        "A [organ] filters blood",
        5,
        "↑",
      ),
    ).toEqual({
      field: "Text",
      value: "A {{c1::kidney::or↑gan}} filters blood",
    });
    expect(mapClozeCaretOffset("{{c1::a}}b", "ab", 1)).toBeNull();
  });

  it("rejects equidistant or out-of-range caret offsets", () => {
    expect(locateNoteFieldCaret({ Front: "cat" }, "cat", -1)).toBeNull();
    expect(locateNoteFieldCaret({ Front: "cat" }, "cat", 4)).toBeNull();
    expect(locateNoteFieldCaret({ Front: "cat" }, "cat", 1.5)).toBeNull();
    expect(
      insertNoteFieldText({ Front: "alpha" }, "Hint: alpha", 0, "↑"),
    ).toBeNull();
  });
});

describe("simple typing and word ranges", () => {
  it("inserts letters, punctuation, and spaces at the caret", () => {
    expect(insertInlineText("glucose rises", 7, " ")).toBe("glucose  rises");
    expect(insertInlineText("glucose rises", 8, "!")).toBe("glucose !rises");
    expect(insertInlineText("<b>glucose</b>", 10, " ")).toBe(
      "<b>glucose </b>",
    );
    expect(insertInlineText("<b>glucose</b>", 1, "x")).toBeNull();
  });

  it("finds adjacent word ranges including skipped whitespace", () => {
    expect(wordRangeInText("alpha beta gamma", 16, "backspace")).toEqual({
      start: 11,
      end: 16,
    });
    expect(wordRangeInText("alpha beta gamma", 10, "backspace")).toEqual({
      start: 6,
      end: 10,
    });
    expect(wordRangeInText("alpha |beta", 6, "backspace")).toEqual({
      start: 0,
      end: 6,
    });
    expect(wordRangeInText("alpha beta gamma", 11, "delete")).toEqual({
      start: 11,
      end: 16,
    });
    expect(wordRangeInText("alpha  gamma", 6, "delete")).toEqual({
      start: 6,
      end: 12,
    });
    expect(wordRangeInText("alpha", 0, "backspace")).toBeNull();
    expect(wordRangeInText("alpha", 5, "delete")).toBeNull();
    expect(wordRangeInText("alpha", 6, "delete")).toBeNull();
  });
});

describe("deleteInlineRange and deleteNoteFieldRange", () => {
  it("deletes one raw character inside text and rejects tag boundaries", () => {
    expect(deleteInlineRange("glucose rises", { start: 7, end: 8 })).toBe(
      "glucoserises",
    );
    expect(deleteInlineRange("glucose rises", { start: 8, end: 9 })).toBe(
      "glucose ises",
    );
    expect(deleteInlineRange("<b>hello</b>", { start: 3, end: 4 })).toBe(
      "<b>ello</b>",
    );
    expect(deleteInlineRange("<b>hello</b>", { start: 7, end: 8 })).toBe(
      "<b>hell</b>",
    );
    expect(deleteInlineRange("<b>hello</b>", { start: 2, end: 3 })).toBeNull();
    expect(deleteInlineRange("<b>hello</b>", { start: 8, end: 9 })).toBeNull();
    expect(deleteInlineRange("<b>hello</b>", { start: 1, end: 2 })).toBeNull();
    expect(deleteInlineRange("hello", { start: 2, end: 2 })).toBeNull();
    expect(deleteInlineRange("hello", { start: -1, end: 1 })).toBeNull();
  });

  it("maps rendered character ranges to fields, whitespace and cloze included", () => {
    expect(
      locateNoteFieldRange({ Front: "glucose rises" }, "glucose rises", {
        start: 7,
        end: 8,
      }),
    ).toEqual({ field: "Front", start: 7, end: 8 });
    expect(
      deleteNoteFieldRange({ Front: "glucose rises" }, "glucose rises", {
        start: 7,
        end: 8,
      }),
    ).toEqual({ field: "Front", value: "glucoserises" });
    expect(
      deleteNoteFieldRange(
        { Front: "same", Back: "same" },
        "same",
        { start: 1, end: 2 },
      ),
    ).toBeNull();

    const field = "The {{c1::mitochondria}} makes ATP";
    const rendered = "The mitochondria makes ATP";
    expect(
      deleteNoteFieldRange({ Text: field }, rendered, { start: 6, end: 7 }),
    ).toEqual({
      field: "Text",
      value: "The {{c1::miochondria}} makes ATP",
    });
    expect(
      deleteNoteFieldRange({ Text: field }, rendered, { start: 3, end: 4 }),
    ).toEqual({
      field: "Text",
      value: "The{{c1::mitochondria}} makes ATP",
    });
    expect(
      deleteNoteFieldRange(
        { Text: "A {{c1::kidney::organ}} filters blood" },
        "A [organ] filters blood",
        { start: 2, end: 3 },
      ),
    ).toBeNull();
    expect(
      deleteNoteFieldRange(
        { Front: "alpha", Back: "beta" },
        "Hint: alpha",
        { start: 0, end: 1 },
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
