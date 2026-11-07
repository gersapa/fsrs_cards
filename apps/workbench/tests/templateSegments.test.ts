import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TemplateSegments } from "../src/noteTypes/TemplateSegments";

describe("TemplateSegments with Markdown", () => {
  it("renders text segments as formatted card text", () => {
    const html = renderToStaticMarkup(
      createElement(TemplateSegments, {
        segments: [{ kind: "text", text: "**Bold** and <u>under</u>" }],
        mode: "static",
      }),
    );

    expect(html).toContain('<div class="');
    expect(html).toContain('data-segment-kind="text"');
    expect(html).toContain("<strong>Bold</strong>");
    expect(html).toContain("<u>under</u>");
  });

  it("keeps the correct-answer marker inline and testable", () => {
    const html = renderToStaticMarkup(
      createElement(TemplateSegments, {
        segments: [
          { kind: "text", text: "Correct answer(s): " },
          { kind: "correct_answers", text: "" },
        ],
        mode: "static",
        correctAnswers: "c)",
      }),
    );

    expect(html).toContain('data-testid="correct-answers"');
    expect(html).toContain(">c)</span>");
    expect(html).toContain("Correct answer(s):");
    expect(html).toContain(" ");
  });

  it("renders Markdown inside a choice row without block wrappers", () => {
    const html = renderToStaticMarkup(
      createElement(TemplateSegments, {
        segments: [{ kind: "choices" }],
        choices: [
          { key: "a", text: "**Bold** choice", letter: "a)" },
          { key: "b", text: "plain choice", letter: "b)" },
        ],
        mode: "static",
      }),
    );

    expect(html).toContain("<strong>Bold</strong>");
    expect(html).not.toContain("<ul><li><p>");
  });

  it("shows the pending state instead of unshuffled choices", () => {
    const html = renderToStaticMarkup(
      createElement(TemplateSegments, {
        segments: [{ kind: "choices" }],
        choices: [{ key: "a", text: "one", letter: "a)" }],
        mode: "select",
        pending: true,
      }),
    );

    expect(html).toContain("Shuffling options");
    expect(html).not.toContain("data-choice-key");
  });
});
