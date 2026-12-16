import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  EMPTY_INLINE_FORMAT_STATE,
  highlightFormat,
  type InlineFormatState,
} from "../src/noteTypes/inlineFormat";
import {
  isFormatPressed,
  SelectionFormatToolbar,
} from "../src/noteTypes/SelectionFormatMenu";

function renderToolbar(active: InlineFormatState, busy = false): string {
  return renderToStaticMarkup(
    createElement(SelectionFormatToolbar, {
      active,
      busy,
      onFormat: () => undefined,
      onDismiss: () => undefined,
    }),
  );
}

describe("SelectionFormatMenu toolbar", () => {
  it("renders the four style buttons and five highlight swatches", () => {
    const html = renderToolbar(EMPTY_INLINE_FORMAT_STATE);
    for (const label of [
      "Bold",
      "Italic",
      "Underline",
      "Strikethrough",
    ]) {
      expect(html).toContain(`aria-label="${label}"`);
    }
    for (const color of ["red", "orange", "yellow", "green", "blue"]) {
      expect(html).toContain(`aria-label="Highlight ${color}"`);
      expect(html).toContain(`data-highlight="hl-${color}"`);
    }
    expect(html).toContain('role="toolbar"');
    expect(html).toContain('data-testid="selection-format-controls"');
  });

  it("marks active formats as pressed", () => {
    const html = renderToolbar({
      ...EMPTY_INLINE_FORMAT_STATE,
      bold: true,
      underline: true,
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
      /<button[^>]*aria-label="Highlight orange"[^>]*aria-pressed="true"/,
    );
    expect(html).toMatch(
      /<button[^>]*aria-label="Highlight blue"[^>]*aria-pressed="false"/,
    );
  });

  it("disables the buttons while a save is in flight", () => {
    const html = renderToolbar(EMPTY_INLINE_FORMAT_STATE, true);
    expect(html).toContain("disabled");
  });

  it("reports pressed formats from the active state", () => {
    const active: InlineFormatState = {
      ...EMPTY_INLINE_FORMAT_STATE,
      italic: true,
      strike: true,
      highlight: "green",
    };
    expect(isFormatPressed("italic", active)).toBe(true);
    expect(isFormatPressed("strike", active)).toBe(true);
    expect(isFormatPressed("bold", active)).toBe(false);
    expect(isFormatPressed(highlightFormat("green"), active)).toBe(true);
    expect(isFormatPressed(highlightFormat("red"), active)).toBe(false);
  });
});
