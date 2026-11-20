import type { NoteTypeOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_CAPTURE_PREFERENCES,
  type CapturePreferences,
} from "../src/noteTypes/capturePreferences";
import { prepareFastAddCapture } from "../src/shell/fastAdd/fastAddCapture";

function type(key: string, kind: string, fields: string[]): NoteTypeOut {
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

const basic = type("basic", "basic", ["front", "back"]);
const cloze = type("cloze", "cloze", ["text", "back_extra"]);
const types = [basic, cloze];
const prefs: CapturePreferences = DEFAULT_CAPTURE_PREFERENCES;

function run(
  question: string,
  overrides: {
    answer?: string;
    type?: NoteTypeOut;
    source?: "change" | "paste" | "save";
    allowAutoSwitch?: boolean;
    preferences?: CapturePreferences;
    types?: NoteTypeOut[];
  } = {},
) {
  return prepareFastAddCapture({
    question,
    answer: overrides.answer ?? "",
    type: overrides.type ?? basic,
    types: overrides.types ?? types,
    preferences: overrides.preferences ?? prefs,
    allowAutoSwitch: overrides.allowAutoSwitch ?? true,
    source: overrides.source ?? "change",
  });
}

describe("Fast Add cloze capture", () => {
  it("switches to Cloze and converts the pair", () => {
    const result = run("Main color is ==red|basic color==");
    expect(result.switched).toBe(true);
    expect(result.type?.key).toBe("cloze");
    expect(result.question).toBe(
      "Main color is {{c1::red::basic color}}",
    );
    expect(result.handled).toBe(true);
    expect(result.notice).toBeNull();
  });

  it("respects a manual type choice", () => {
    const result = run("==red==", { allowAutoSwitch: false });
    expect(result.handled).toBe(false);
    expect(result.switched).toBe(false);
    expect(result.notice).toBe("manual-type");
    expect(result.question).toBe("==red==");
  });

  it("does not silently drop a filled answer", () => {
    const result = run("==red==", { answer: "already here" });
    expect(result.handled).toBe(false);
    expect(result.notice).toBe("cloze-answer");
    expect(result.answer).toBe("already here");
  });

  it("reports a missing cloze type", () => {
    const result = run("==red==", { types: [basic] });
    expect(result.notice).toBe("no-cloze");
  });

  it("converts in place when the type is already Cloze", () => {
    const result = run("==red==", { type: cloze });
    expect(result.switched).toBe(false);
    expect(result.question).toBe("{{c1::red}}");
  });

  it("leaves the text literal when the preference is off", () => {
    const result = run("==red==", {
      preferences: { ...prefs, clozeSugar: false },
    });
    expect(result.handled).toBe(false);
    expect(result.question).toBe("==red==");
  });
});

describe("Fast Add question/answer split", () => {
  it("splits on paste and save, never on change", () => {
    expect(run("Question::Answer", { source: "change" }).handled).toBe(false);
    for (const source of ["paste", "save"] as const) {
      const result = run("Question::Answer", { source });
      expect(result.question).toBe("Question");
      expect(result.answer).toBe("Answer");
      expect(result.handled).toBe(true);
    }
  });

  it("supports the standalone multiline separator", () => {
    const result = run("first line\nsecond line\n::\nfour", {
      source: "paste",
    });
    expect(result.question).toBe("first line\nsecond line");
    expect(result.answer).toBe("four");
  });

  it("leaves the separator literal when the answer already has text", () => {
    const result = run("Question::Answer", {
      answer: "Old answer",
      source: "paste",
    });
    expect(result.notice).toBe("split-answer");
    expect(result.handled).toBe(false);
    expect(result.answer).toBe("Old answer");
  });

  it("lets cloze sugar win over the split", () => {
    const result = run("Q::A ==red==", { source: "paste" });
    expect(result.type?.key).toBe("cloze");
    expect(result.question).toBe("Q::A {{c1::red}}");
    expect(result.answer).toBe("");
  });

  it("never splits a cloze type", () => {
    const result = run("Q::A", { type: cloze, source: "paste" });
    expect(result.handled).toBe(false);
    expect(result.question).toBe("Q::A");
  });
});
