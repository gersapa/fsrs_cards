import { describe, expect, it } from "vitest";

import cases from "./fixtures/templateLanguage.json";
import {
  parseTemplate,
  renderTemplateRuns,
  runsText,
  TemplateSyntaxError,
  type RenderRun,
} from "../src/noteTypes/templateLanguage";

function runsJson(runs: RenderRun[]): Array<Record<string, unknown>> {
  return runs.map((run) => {
    const item: Record<string, unknown> = { kind: run.kind };
    if (run.text) {
      item.text = run.text;
    }
    if (run.modifiers && run.modifiers.length > 0) {
      item.modifiers = run.modifiers;
    }
    return item;
  });
}

describe("shared template-language fixtures", () => {
  for (const testCase of cases.render) {
    it(`renders: ${testCase.name}`, () => {
      const runs = renderTemplateRuns(parseTemplate(testCase.template), {
        fields: (testCase.fields ?? {}) as Record<string, string>,
        specials: testCase.specials as Record<string, string> | undefined,
        virtualTokens: new Set(testCase.virtual ?? []),
        frontSide: (testCase.frontSide ?? []) as RenderRun[],
      });
      expect(runsJson(runs)).toEqual(testCase.runs);
    });
  }

  for (const testCase of cases.errors) {
    it(`rejects: ${testCase.template}`, () => {
      expect(() => parseTemplate(testCase.template, { strict: true })).toThrow(
        TemplateSyntaxError,
      );
      expect(() => parseTemplate(testCase.template, { strict: true })).toThrow(
        testCase.message,
      );
    });
  }

  it("joins note text unless notes are excluded", () => {
    const runs = renderTemplateRuns(parseTemplate("x{{User Note}}"), {
      fields: { "User Note": "mine" },
    });
    expect(runsText(runs)).toBe("xmine");
    expect(runsText(runs, { includeNotes: false })).toBe("x");
  });
});
