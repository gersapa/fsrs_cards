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
    expect(html).toContain("fsrs-segments");
    expect(html).toContain("fsrs-text");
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
    expect(html).toContain("fsrs-correct-answers");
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
    expect(html).toContain("fsrs-choices");
    expect(html).toContain("fsrs-choice");
    expect(html).toContain("fsrs-choice-letter");
    expect(html).toContain("fsrs-choice-text");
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
    expect(html).toContain("fsrs-pending");
    expect(html).not.toContain("data-choice-key");
  });

  it("renders a user note as a labelled block", () => {
    const html = renderToStaticMarkup(
      createElement(TemplateSegments, {
        segments: [{ kind: "user_note", text: "**mine**" }],
        mode: "static",
      }),
    );

    expect(html).toContain('data-segment-kind="user_note"');
    expect(html).toContain('data-note-role="user"');
    expect(html).toContain("fsrs-note--user");
    expect(html).toContain("fsrs-note-heading");
    expect(html).toContain("fsrs-note-body");
    expect(html).toContain("User note");
    expect(html).toContain("<strong>mine</strong>");
  });

  it("renders an AI note with its own subtitle", () => {
    const html = renderToStaticMarkup(
      createElement(TemplateSegments, {
        segments: [{ kind: "ai_note", text: "drafted" }],
        mode: "static",
      }),
    );

    expect(html).toContain('data-segment-kind="ai_note"');
    expect(html).toContain('data-note-role="ai"');
    expect(html).toContain("fsrs-note--ai");
    expect(html).toContain("AI note");
  });

  it("tags hints and typed answers with stable hooks", () => {
    const html = renderToStaticMarkup(
      createElement(TemplateSegments, {
        segments: [
          { kind: "hint", text: "a hint" },
          { kind: "type", text: "answer", modifiers: [] },
        ],
        mode: "static",
        revealed: true,
      }),
    );

    expect(html).toContain("fsrs-hint");
    expect(html).toContain("fsrs-hint-toggle");
    expect(html).toContain("fsrs-typed");
    expect(html).toContain("fsrs-typed-input");
    expect(html).toContain("fsrs-typed-expected");
  });

  it("labels a question field with plain text framing", () => {
    const html = renderToStaticMarkup(
      createElement(TemplateSegments, {
        segments: [{ kind: "text", text: "What is it?" }],
        mode: "static",
        fieldFrame: "question",
      }),
    );

    expect(html).toContain('data-field-role="question"');
    expect(html).toContain("fsrs-field--question");
    expect(html).toContain(">Question</div>");
    expect(html).not.toContain("fsrs-field--answer");
  });

  it("splits an answer side into a plain question and an answer-only rail", () => {
    const html = renderToStaticMarkup(
      createElement(TemplateSegments, {
        segments: [
          {
            kind: "text",
            text: "What is it?\n\n<hr id=answer>\n\nIt works.\n",
          },
          { kind: "ai_note", text: "drafted" },
          { kind: "user_note", text: "mine" },
        ],
        mode: "static",
        fieldFrame: "answer",
      }),
    );
    const answer = html.match(
      /<section[^>]*data-field-role="answer"[^>]*>([\s\S]*?)<\/section>/,
    );

    expect(answer).not.toBeNull();
    expect(html).toContain('data-field-role="question"');
    expect(html).not.toContain("<hr");
    expect(html).toContain(">Question</div>");
    expect(html).toContain(">Answer</div>");
    expect(answer?.[1]).toContain("It works.");
    expect(answer?.[1]).not.toContain("What is it?");
    expect(answer?.[1]).not.toContain("drafted");
    expect(answer?.[1]).not.toContain("mine");
    expect(html).toContain('data-note-role="ai"');
    expect(html).toContain('data-note-role="user"');
  });

  it("frames back text as the answer when no separator is present", () => {
    const html = renderToStaticMarkup(
      createElement(TemplateSegments, {
        segments: [
          { kind: "text", text: "Back text" },
          { kind: "user_note", text: "mine" },
        ],
        mode: "static",
        fieldFrame: "answer",
      }),
    );
    const answer = html.match(
      /<section[^>]*data-field-role="answer"[^>]*>([\s\S]*?)<\/section>/,
    );

    expect(answer?.[1]).toContain("Back text");
    expect(answer?.[1]).not.toContain("mine");
    expect(html).not.toContain('data-field-role="question"');
  });

  it("omits a blank note block", () => {
    const html = renderToStaticMarkup(
      createElement(TemplateSegments, {
        segments: [{ kind: "user_note", text: "   " }],
        mode: "static",
      }),
    );

    expect(html).not.toContain("data-note-role");
    expect(html).not.toContain("User note");
  });
});
