import type { DeckOut, NoteTypeOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  buildFastAddFields,
  buildFastAddPayload,
  fastAddKeyAction,
  humanizeFieldName,
  isFastAddCompatible,
  mergeFastAddTags,
  parseFastAddTags,
  resolveFastAddDeckId,
  resolveFastAddType,
  validateFastAddDraft,
  type FastAddDraft,
} from "../src/shell/fastAdd/fastAdd";

function type(
  key: string,
  kind: string,
  fieldNames: string[],
  optionalFields: string[] = [],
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
    fields: fieldNames.map((name, ordinal) => ({
      name,
      ordinal,
      required: !optionalFields.includes(name),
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
              render: { kind: "cloze", field: fieldNames[0] },
            },
          ]
        : [],
  } as unknown as NoteTypeOut;
}

function deck(
  id: string,
  name: string,
  parentId: string | null = null,
): DeckOut {
  return {
    deck_id: id,
    name,
    parent_id: parentId,
    position: 0,
    preset_id: "preset",
    retention_override: null,
    branch_importance: 5,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  } as unknown as DeckOut;
}

const basic = type("basic", "basic", ["front", "back"]);
const draft: FastAddDraft = {
  question: "Capital of France?",
  answer: "Paris",
  tagsText: "Geography, geography, Europe",
  deckId: "deck-1",
};

describe("Fast Add type resolution", () => {
  it("picks the first compatible basic or cloze type", () => {
    const cloze = type("cloze", "cloze", ["text"]);
    const choice = type("multiple_choice", "multiple_choice", [
      "front",
      "choice_1",
    ]);
    const three = type("basic_optional", "basic", ["front", "back", "add_reverse"]);
    expect(resolveFastAddType([cloze, choice, three, basic])?.key).toBe("cloze");
    expect(resolveFastAddType([choice, three, basic])?.key).toBe("basic");
    expect(resolveFastAddType([choice, three])).toBeNull();
  });

  it("accepts basic types and cloze types with optional extras, not MC or required extras", () => {
    expect(isFastAddCompatible(type("one", "basic", ["front"]))).toBe(true);
    expect(isFastAddCompatible(type("cloze", "cloze", ["text"]))).toBe(true);
    expect(
      isFastAddCompatible(
        type("cloze-back-extra", "cloze", ["text", "back_extra"], [
          "back_extra",
        ]),
      ),
    ).toBe(true);
    expect(
      isFastAddCompatible(type("cloze-extra", "cloze", ["text", "source"])),
    ).toBe(false);
    expect(
      isFastAddCompatible(type("three", "basic", ["front", "back", "extra"])),
    ).toBe(false);
    expect(
      isFastAddCompatible(type("choice", "multiple_choice", ["front"])),
    ).toBe(false);
  });
});

describe("Fast Add fields and tags", () => {
  it("maps the question and answer by ordinal, not by field name", () => {
    const custom = type("custom", "basic", ["prompt", "reply"]);
    expect(buildFastAddFields(custom, "Q", "A")).toEqual({
      prompt: "Q",
      reply: "A",
    });
    expect(buildFastAddFields(type("one", "basic", ["prompt"]), "Q", "A")).toEqual({
      prompt: "Q",
    });
  });

  it("maps the cloze text to the template field and drops the answer", () => {
    expect(
      buildFastAddFields(
        type("cloze", "cloze", ["text"]),
        "The {{c1::cell}} is small",
        "ignored",
      ),
    ).toEqual({ text: "The {{c1::cell}} is small" });
  });

  it("parses comma-separated tags with case-insensitive dedupe", () => {
    expect(parseFastAddTags(" Geography, geography ,,Europe, ")).toEqual([
      "Geography",
      "Europe",
    ]);
  });

  it("merges included suggestions and respects removed ones", () => {
    expect(
      mergeFastAddTags("cells", ["biology", "Cells", "anatomy"], new Set(["anatomy"]), true),
    ).toEqual(["cells", "biology"]);
    expect(mergeFastAddTags("", ["biology"], new Set(), false)).toEqual([]);
  });

  it("humanizes field names for labels", () => {
    expect(humanizeFieldName("add_reverse")).toBe("Add Reverse");
    expect(humanizeFieldName("choice_1")).toBe("Choice 1");
  });
});

describe("Fast Add deck resolution", () => {
  const decks = [
    deck("default", "Default"),
    deck("child", "Child", "default"),
    deck("other", "Other"),
  ];

  it("prefers the pane context, then the last used deck", () => {
    expect(
      resolveFastAddDeckId(decks, {
        contextDeckId: "child",
        lastUsedDeckId: "other",
      }),
    ).toBe("child");
    expect(
      resolveFastAddDeckId(decks, {
        contextDeckId: "deleted",
        lastUsedDeckId: "other",
      }),
    ).toBe("other");
  });

  it("falls back to the root Default deck, then the first deck", () => {
    expect(resolveFastAddDeckId(decks, {})).toBe("default");
    expect(resolveFastAddDeckId([deck("only", "Inbox")], {})).toBe("only");
    expect(resolveFastAddDeckId([], {})).toBe("");
  });
});

describe("Fast Add validation and payload", () => {
  it("accepts a question-only draft but rejects an empty question", () => {
    expect(
      validateFastAddDraft(basic, { ...draft, answer: "" }, true),
    ).toBeNull();
    expect(
      validateFastAddDraft(basic, { ...draft, question: "   " }, true),
    ).toMatchObject({ field: "question" });
  });

  it("requires a cloze deletion for cloze types", () => {
    const cloze = type("cloze", "cloze", ["text"]);
    expect(
      validateFastAddDraft(cloze, { ...draft, question: "No deletion" }, true),
    ).toMatchObject({ field: "question" });
    expect(
      validateFastAddDraft(
        cloze,
        { ...draft, question: "The {{c1::cell}} is small" },
        true,
      ),
    ).toBeNull();
  });

  it("requires a deck and limits tag length", () => {
    expect(validateFastAddDraft(basic, draft, false)).toMatchObject({
      field: "deck",
    });
    expect(
      validateFastAddDraft(
        basic,
        { ...draft, tagsText: "x".repeat(512) },
        true,
      ),
    ).toBeNull();
    expect(
      validateFastAddDraft(
        basic,
        { ...draft, tagsText: "x".repeat(513) },
        true,
      ),
    ).toMatchObject({ field: "tags" });
  });

  it("builds the minimal create payload with tier c", () => {
    expect(buildFastAddPayload(basic, draft, ["geography"])).toEqual({
      note_type: "basic",
      deck_id: "deck-1",
      fields: { front: "Capital of France?", back: "Paris" },
      options: [],
      tags: ["geography"],
      importance_tier: "c",
    });
    expect(
      buildFastAddPayload(
        type("cloze", "cloze", ["text"]),
        { ...draft, question: "The {{c1::cell}}" },
        [],
      ),
    ).toMatchObject({
      note_type: "cloze",
      fields: { text: "The {{c1::cell}}" },
    });
  });
});

describe("Fast Add key mapping", () => {
  const base = {
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
  };

  it("maps Ctrl/Cmd+S and Escape", () => {
    expect(fastAddKeyAction({ ...base, key: "s", ctrlKey: true })).toBe("save");
    expect(fastAddKeyAction({ ...base, key: "S", metaKey: true })).toBe("save");
    expect(
      fastAddKeyAction({ ...base, key: "s", ctrlKey: true, shiftKey: true }),
    ).toBe("ignore");
    expect(
      fastAddKeyAction({ ...base, key: "s", ctrlKey: true, altKey: true }),
    ).toBe("ignore");
    expect(fastAddKeyAction({ ...base, key: "Enter", ctrlKey: true })).toBe("ignore");
    expect(fastAddKeyAction({ ...base, key: "Enter", metaKey: true })).toBe("ignore");
    expect(fastAddKeyAction({ ...base, key: "Escape" })).toBe("close");
    expect(fastAddKeyAction({ ...base, key: "Enter" })).toBe("ignore");
  });

  it("ignores composition, repeat, and AltGr", () => {
    expect(
      fastAddKeyAction({ ...base, key: "s", ctrlKey: true, isComposing: true }),
    ).toBe("ignore");
    expect(
      fastAddKeyAction({ ...base, key: "s", ctrlKey: true, repeat: true }),
    ).toBe("ignore");
    expect(
      fastAddKeyAction({ ...base, key: "s", ctrlKey: true, altGraph: true }),
    ).toBe("ignore");
  });
});
