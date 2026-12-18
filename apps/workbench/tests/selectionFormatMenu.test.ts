import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  EMPTY_INLINE_FORMAT_STATE,
  highlightFormat,
  INLINE_SYMBOLS,
  type InlineFormatState,
} from "../src/noteTypes/inlineFormat";
import {
  isFormatPressed,
  SelectionFormatToolbar,
} from "../src/noteTypes/SelectionFormatMenu";

function renderToolbar(
  active: InlineFormatState,
  busy = false,
  onInsertSymbol?: (symbol: string) => void,
): string {
  return renderToStaticMarkup(
    createElement(SelectionFormatToolbar, {
      active,
      busy,
      onFormat: () => undefined,
      onDismiss: () => undefined,
      ...(onInsertSymbol === undefined ? {} : { onInsertSymbol }),
    }),
  );
}

describe("SelectionFormatMenu toolbar", () => {
  it("renders the six style buttons and five highlight swatches", () => {
    const html = renderToolbar(EMPTY_INLINE_FORMAT_STATE);
    for (const label of [
      "Bold",
      "Italic",
      "Underline",
      "Strikethrough",
      "Superscript",
      "Subscript",
    ]) {
      expect(html).toContain(`aria-label="${label}"`);
    }
    for (const color of ["red", "orange", "yellow", "green", "blue"]) {
      expect(html).toContain(`aria-label="Highlight ${color}"`);
      expect(html).toContain(`data-highlight="hl-${color}"`);
    }
    expect(html).not.toContain('data-testid="selection-symbol-controls"');
    expect(html).toContain('role="toolbar"');
    expect(html).toContain('data-testid="selection-format-controls"');
  });

  it("renders the study symbol grid below the highlight swatches when enabled", () => {
    const html = renderToolbar(
      EMPTY_INLINE_FORMAT_STATE,
      false,
      () => undefined,
    );
    expect(html).toContain('data-testid="selection-symbol-controls"');
    expect(html).toContain('aria-label="Insert symbol"');
    for (const entry of INLINE_SYMBOLS) {
      expect(html).toContain(`aria-label="${entry.label}"`);
      expect(html).toContain(`data-symbol="${entry.symbol}"`);
    }
    expect(html.indexOf("data-highlight=")).toBeLessThan(
      html.indexOf('data-testid="selection-symbol-controls"'),
    );
    expect(
      (html.match(/data-symbol="/g) ?? []).length,
    ).toBe(INLINE_SYMBOLS.length);
  });

  it("marks active formats as pressed", () => {
    const html = renderToolbar({
      ...EMPTY_INLINE_FORMAT_STATE,
      bold: true,
      underline: true,
      superscript: true,
      highlight: "orange",
    });
    expect(html).toMatch(
      /<button[^>]*aria-label="Bold"[^>]*aria-pressed="true"/,
    );
    expect(html).toMatch(
      /<button[^>]*aria-label="Italic"[^>]*aria-pressed="false"/,
    );
    expect(html).toMatch(
      /<button[^>]*aria-label="Underline"[^>]*aria-pressed="true"/,
    );
    expect(html).toMatch(
      /<button[^>]*aria-label="Superscript"[^>]*aria-pressed="true"/,
    );
    expect(html).toMatch(
      /<button[^>]*aria-label="Subscript"[^>]*aria-pressed="false"/,
    );
    expect(html).toMatch(
      /<button[^>]*aria-label="Highlight orange"[^>]*aria-pressed="true"/,
    );
    expect(html).toMatch(
      /<button[^>]*aria-label="Highlight blue"[^>]*aria-pressed="false"/,
    );
  });

  it("disables the buttons while a save is in flight", () => {
    const html = renderToolbar(
      EMPTY_INLINE_FORMAT_STATE,
      true,
      () => undefined,
    );
    expect(html).toContain("disabled");
    expect(
      (html.match(/<button[^>]*disabled[^>]*>/g) ?? []).length,
    ).toBe(6 + 5 + INLINE_SYMBOLS.length);
  });

  it("reports pressed formats from the active state", () => {
    const active: InlineFormatState = {
      ...EMPTY_INLINE_FORMAT_STATE,
      italic: true,
      strike: true,
      subscript: true,
      highlight: "green",
    };
    expect(isFormatPressed("italic", active)).toBe(true);
    expect(isFormatPressed("strike", active)).toBe(true);
    expect(isFormatPressed("subscript", active)).toBe(true);
    expect(isFormatPressed("bold", active)).toBe(false);
    expect(isFormatPressed("superscript", active)).toBe(false);
    expect(isFormatPressed(highlightFormat("green"), active)).toBe(true);
    expect(isFormatPressed(highlightFormat("red"), active)).toBe(false);
  });
});
