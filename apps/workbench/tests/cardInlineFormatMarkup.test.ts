import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  collapseDoubleBackslashMath,
  normalizeCardMath,
} from "../src/noteTypes/cardMath";
import { CardMarkdown } from "../src/noteTypes/CardMarkdown";
import type { CardMarkdownFormatting } from "../src/noteTypes/inlineFormatSelection";
import { buildNormalizedOffsetMap } from "../src/noteTypes/sourceOffsets";

const formatting: CardMarkdownFormatting = { resolve: () => null };

function render(content: string, editable: boolean): string {
  return renderToStaticMarkup(
    createElement(CardMarkdown, {
      content,
      formatting: editable ? formatting : undefined,
    }),
  );
}

interface AnnotatedSpan {
  start: number;
  end: number;
  text: string;
}

function annotatedSpans(html: string): AnnotatedSpan[] {
  const spans: AnnotatedSpan[] = [];
  const pattern =
    /<span data-md-start="(\d+)" data-md-end="(\d+)">([^<]*)<\/span>/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) !== null) {
    spans.push({
      start: Number(match[1]),
      end: Number(match[2]),
      text: match[3] ?? "",
    });
  }
  return spans;
}

describe("CardMarkdown source offsets", () => {
  it("leaves default rendering free of annotation spans", () => {
    const html = render("Hello **world**", false);
    expect(html).not.toContain("data-md-start");
    expect(html).toContain("<strong>world</strong>");
  });

  it("annotates source-faithful text nodes in editable mode", () => {
    const content = "Hello **world**\n\n- one\n- two";
    const html = render(content, true);
    const spans = annotatedSpans(html);
    expect(spans.length).toBeGreaterThan(0);
    for (const span of spans) {
      expect(content.slice(span.start, span.end)).toBe(span.text);
    }
    expect(
      spans.some((span) => span.text === "world" && span.start === 8),
    ).toBe(true);
  });

  it("keeps an annotation wrapper around text inside a table cell", () => {
    const content = "| A | B |\n| - | - |\n| 1 | 2 |";
    const html = render(content, true);
    const spans = annotatedSpans(html);
    expect(spans.some((span) => span.text === "1")).toBe(true);
  });

  it("does not annotate escaped or entity-decoded text", () => {
    expect(render("A &amp; B", true)).not.toContain("data-md-start");
    expect(render("a \\* b", true)).not.toContain("data-md-start");
  });

  it("renders all inline wrappers and the five highlight classes", () => {
    const html = render(
      '<b>bold</b> <i>it</i> <u>u</u> <s>s</s> ' +
        '<sup>2</sup> <sub>2</sub> ' +
        '<mark class="hl-red">r</mark> <mark class="hl-orange">o</mark> ' +
        '<mark class="hl-yellow">y</mark> <mark class="hl-green">g</mark> ' +
        '<mark class="hl-blue">b</mark>',
      false,
    );
    expect(html).toContain("<b>bold</b>");
    expect(html).toContain("<i>it</i>");
    expect(html).toContain("<u>u</u>");
    expect(html).toContain("<s>s</s>");
    expect(html).toContain("<sup>2</sup>");
    expect(html).toContain("<sub>2</sub>");
    expect(html).toContain('<mark class="hl-red">r</mark>');
    expect(html).toContain('<mark class="hl-orange">o</mark>');
    expect(html).toContain('<mark class="hl-yellow">y</mark>');
    expect(html).toContain('<mark class="hl-green">g</mark>');
    expect(html).toContain('<mark class="hl-blue">b</mark>');
  });

  it("strips unknown highlight classes and style attributes", () => {
    const html = render(
      '<mark class="hl-purple">x</mark>' +
        '<span class="hl-orange" style="color:red">y</span>',
      false,
    );
    expect(html).not.toContain("hl-purple");
    expect(html).not.toContain("style=");
    expect(html).toContain('<span class="hl-orange">y</span>');
  });
});

describe("normalized offset map", () => {
  it("maps offsets after collapsed double-backslash math", () => {
    const original = String.raw`pre \\[a\\] post`;
    const normalized = collapseDoubleBackslashMath(original);
    expect(normalized).toBe(String.raw`pre \[a\] post`);
    const map = buildNormalizedOffsetMap(original, normalized);
    expect(map[normalized.indexOf("post")]).toBe(original.indexOf("post"));
    expect(map[normalized.length]).toBe(original.length);
  });

  it("maps offsets after a lifted mid-line display formula", () => {
    const original = String.raw`Winter's formula\[x^2\] follows`;
    const normalized = normalizeCardMath(original);
    expect(normalized).toBe("Winter's formula\n\\[x^2\\]\n follows");
    const map = buildNormalizedOffsetMap(original, normalized);
    expect(map[normalized.indexOf("Winter")]).toBe(original.indexOf("Winter"));
    expect(map[normalized.indexOf("follows")]).toBe(
      original.indexOf("follows"),
    );
    expect(map[normalized.length]).toBe(original.length);
  });

  it("is the identity for unchanged text", () => {
    const source = "plain card text";
    const map = buildNormalizedOffsetMap(source, source);
    expect(map.length).toBe(source.length + 1);
    for (let index = 0; index < source.length; index += 1) {
      expect(map[index]).toBe(index);
    }
  });
});
