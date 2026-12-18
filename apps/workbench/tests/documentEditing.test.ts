import { describe, expect, it } from "vitest";

import {
  indentLinesEdit,
  isDocumentEditShortcut,
  prefixLinesEdit,
  wrapLinesBlockEdit,
  wrapSelectionEdit,
} from "../src/panels/documents/documentEditing";

describe("documentEditing", () => {
  it("wraps a trimmed selection and keeps a trailing space", () => {
    expect(wrapSelectionEdit("one word next", 4, 9, "**", "**", "text")).toEqual(
      {
        from: 4,
        to: 8,
        insert: "**word**",
        selectionStart: 10,
        selectionEnd: 10,
      },
    );
  });

  it("inserts and selects the placeholder for an empty selection", () => {
    expect(wrapSelectionEdit("", 0, 0, "<u>", "</u>", "text")).toEqual({
      from: 0,
      to: 0,
      insert: "<u>text</u>",
      selectionStart: 3,
      selectionEnd: 7,
    });
  });

  it("prefixes and indents the lines touched by the selection", () => {
    expect(prefixLinesEdit("a\nb\nc", 1, 1, () => "- ")).toMatchObject({
      from: 0,
      to: 1,
      insert: "- a",
    });
    expect(prefixLinesEdit("a\nb", 0, 3, (index) => `${index + 1}. `)).toMatchObject(
      { from: 0, to: 3, insert: "1. a\n2. b" },
    );
    expect(indentLinesEdit("a\n  b", 0, 5, 1)).toMatchObject({
      insert: "  a\n    b",
    });
    expect(indentLinesEdit("  a\n    b", 0, 9, -1)).toMatchObject({
      insert: "a\n  b",
    });
  });

  it("wraps lines in an alignment block and starts at the document edge", () => {
    expect(
      wrapLinesBlockEdit("\nfirst", 0, 6, '<div class="align-center">', "</div>"),
    ).toEqual({
      from: 0,
      to: 6,
      insert:
        '\n<div class="align-center">\n\n\nfirst\n\n</div>\n',
      selectionStart:
        '\n<div class="align-center">\n\n\nfirst\n\n</div>\n'.length,
      selectionEnd:
        '\n<div class="align-center">\n\n\nfirst\n\n</div>\n'.length,
    });
  });

  it("switches a preview to edit on plain E only", () => {
    const base = {
      key: "e",
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
    };
    expect(isDocumentEditShortcut(base)).toBe(true);
    expect(isDocumentEditShortcut({ ...base, key: "E" })).toBe(true);
    expect(isDocumentEditShortcut({ ...base, key: "a" })).toBe(false);
    expect(isDocumentEditShortcut({ ...base, ctrlKey: true })).toBe(false);
    expect(isDocumentEditShortcut({ ...base, metaKey: true })).toBe(false);
    expect(isDocumentEditShortcut({ ...base, altKey: true })).toBe(false);
    expect(isDocumentEditShortcut({ ...base, shiftKey: true })).toBe(false);
    expect(isDocumentEditShortcut({ ...base, repeat: true })).toBe(false);
    expect(isDocumentEditShortcut({ ...base, isComposing: true })).toBe(false);
    expect(isDocumentEditShortcut({ ...base, defaultPrevented: true })).toBe(
      false,
    );
    expect(isDocumentEditShortcut({ ...base, editableTarget: true })).toBe(
      false,
    );
    expect(isDocumentEditShortcut({ ...base, overlayOpen: true })).toBe(false);
  });
});
