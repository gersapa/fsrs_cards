import { describe, expect, it } from "vitest";

import {
  CONTENT_DEFAULT_CSS,
  MAX_TEMPLATE_CSS,
  OCCLUSION_DEFAULT_CSS,
  cardKindFor,
  composeCardCss,
  defaultCssFor,
} from "../src/noteTypes/defaultCardCss";

function selectorsOf(css: string): string[] {
  return [...css.matchAll(/(?:^|\})\s*([^{}]+)\{/g)]
    .map((match) => (match[1] ?? "").trim())
    .filter(Boolean);
}

describe("defaultCardCss", () => {
  it("returns the content default for ordinary card kinds", () => {
    for (const kind of [undefined, null, "basic", "cloze", "multiple_choice"]) {
      expect(defaultCssFor(kind)).toBe(CONTENT_DEFAULT_CSS);
    }
  });

  it("adds the occlusion default for image occlusion", () => {
    const css = defaultCssFor("image_occlusion");
    expect(css.startsWith(CONTENT_DEFAULT_CSS.trim())).toBe(true);
    expect(css).toContain(OCCLUSION_DEFAULT_CSS.trim());
    expect(css).toContain(":where(.fsrs-occlusion)");
  });

  it("stays well under the template CSS authoring bound", () => {
    expect(CONTENT_DEFAULT_CSS.length).toBeLessThan(12_000);
    expect(defaultCssFor("image_occlusion").length).toBeLessThan(12_000);
    expect(defaultCssFor("image_occlusion").length).toBeLessThan(
      MAX_TEMPLATE_CSS,
    );
  });

  it("contains no at-rules or top-level comma selector lists", () => {
    for (const css of [CONTENT_DEFAULT_CSS, OCCLUSION_DEFAULT_CSS]) {
      expect(css).not.toMatch(/@[a-zA-Z-]+/);
      for (const selector of selectorsOf(css)) {
        expect(selector).not.toContain(",");
      }
    }
  });

  it("targets the stable card hooks", () => {
    const css = defaultCssFor("image_occlusion");
    for (const hook of [
      ":where(.fsrs-segments)",
      ":where(.fsrs-md)",
      ":where(.fsrs-choices)",
      ":where(.fsrs-choice)",
      ":where(.fsrs-note)",
      ":where(.fsrs-field)",
      ":where(.fsrs-field--answer)",
      ":where(.fsrs-field-label)",
      ":where(.fsrs-hint)",
      ":where(.fsrs-typed)",
      ":where(.fsrs-occlusion)",
      ":where(.fsrs-occlusion-viewport)",
    ]) {
      expect(css).toContain(hook);
    }
  });

  it("uses the generous reading rhythm for card text", () => {
    expect(CONTENT_DEFAULT_CSS).toContain("line-height: 1.6");
    expect(CONTENT_DEFAULT_CSS).toContain("margin: 0 0 1.25em");
    expect(CONTENT_DEFAULT_CSS).toContain("margin: 1.6em 0 0.4em");
    expect(CONTENT_DEFAULT_CSS).toContain("margin-top: 0.4em");
  });

  it("mirrors the module defaults it stands in for", () => {
    expect(CONTENT_DEFAULT_CSS).toContain("max-width: 80ch");
    expect(CONTENT_DEFAULT_CSS).toContain("padding: 8px 12px");
    expect(CONTENT_DEFAULT_CSS).toContain("gap: 8px");
    expect(CONTENT_DEFAULT_CSS).toContain("height: 1lh");
  });

  it("raises field text size and colours only the question label", () => {
    expect(CONTENT_DEFAULT_CSS).toMatch(
      /:where\(\.fsrs-field\) \{\s*min-width: 0;\s*font-size: 1\.1em;/,
    );
    expect(CONTENT_DEFAULT_CSS).toContain(
      ":where(.fsrs-field--question) :where(.fsrs-field-label)",
    );
    expect(CONTENT_DEFAULT_CSS).not.toContain(
      ":where(.fsrs-field--question) :where(.fsrs-text)",
    );
    expect(CONTENT_DEFAULT_CSS).toContain("var(--question-accent-text)");
  });

  it("sizes basic front/back text alike and added note fields at 0.9x", () => {
    const css = defaultCssFor("basic");
    expect(css).toMatch(/:where\(\.fsrs-text\) \{\s*font-size: 1em;/);
    expect(css).toMatch(
      /:where\(\.fsrs-md\) \{\s*min-width: 0;\s*font-family: inherit;\s*font-size: 1em;/,
    );
    expect(css).toMatch(
      /:where\(\.fsrs-note-body\) \{\s*font-size: 0\.9em;/,
    );
  });

  it("lets template CSS change the note-field ratio after the default", () => {
    const composed = composeCardCss(
      ":where(.fsrs-note-body) { font-size: 0.8em; }",
      "basic",
    );
    expect(composed.indexOf("font-size: 0.8em")).toBeGreaterThan(
      composed.indexOf("font-size: 0.9em"),
    );
  });

  it("places the default before the template CSS", () => {
    const composed = composeCardCss("p { color: red; }", "basic");
    expect(composed.startsWith(CONTENT_DEFAULT_CSS.trim())).toBe(true);
    expect(composed.endsWith("p { color: red; }")).toBe(true);
    expect(composed.indexOf("p { color: red; }")).toBeGreaterThan(
      composed.indexOf(".fsrs-md"),
    );
  });

  it("collapses an empty template CSS to the default only", () => {
    expect(composeCardCss("", "basic")).toBe(CONTENT_DEFAULT_CSS.trim());
    expect(composeCardCss("   \n", "basic")).toBe(CONTENT_DEFAULT_CSS.trim());
    expect(composeCardCss(undefined, "basic")).toBe(CONTENT_DEFAULT_CSS.trim());
  });
});

describe("cardKindFor", () => {
  const noteType = {
    kind: "basic",
    templates: [
      { key: "basic_forward", render: { kind: "basic" } },
      { key: "cloze", render: { kind: "cloze" } },
    ],
  };

  it("selects the template by key", () => {
    expect(cardKindFor(noteType, "cloze")).toBe("cloze");
  });

  it("falls back to the first template", () => {
    expect(cardKindFor(noteType, "missing")).toBe("basic");
    expect(cardKindFor(noteType, null)).toBe("basic");
  });

  it("falls back to the note type kind, then basic", () => {
    expect(cardKindFor({ kind: "image_occlusion" }, "missing")).toBe(
      "image_occlusion",
    );
    expect(cardKindFor(undefined, "missing")).toBe("basic");
  });
});
