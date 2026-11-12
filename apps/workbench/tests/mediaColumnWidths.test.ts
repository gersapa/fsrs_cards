import { describe, expect, it } from "vitest";

import {
  DEFAULT_COLUMN_WIDTHS,
  MAX_COLUMN_WIDTH,
  MEDIA_COLUMN_WIDTHS_KEY,
  clampColumnWidth,
  clampTagPaneWidth,
  columnWidth,
  fillNameWidth,
  loadColumnWidths,
  normalizeColumnWidths,
  resetColumnWidth,
  saveColumnWidths,
} from "../src/panels/media/mediaColumnWidths";

function fakeStorage() {
  const values = new Map<string, string>();
  return {
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    values,
  };
}

describe("media column widths", () => {
  it("clamps values to the per-column minimum and shared maximum", () => {
    expect(clampColumnWidth(10, 240, "name")).toBe(160);
    expect(clampColumnWidth(9999, 240, "name")).toBe(MAX_COLUMN_WIDTH);
    expect(clampColumnWidth("wide", 240, "name")).toBe(240);
    expect(columnWidth({}, "tags")).toBe(DEFAULT_COLUMN_WIDTHS.tags);
  });

  it("drops unknown keys and normalizes malformed values", () => {
    expect(
      normalizeColumnWidths({ name: 300, unknown: 100, size: "big" }),
    ).toEqual({ name: 300, size: DEFAULT_COLUMN_WIDTHS.size });
  });

  it("loads, saves, and resets", () => {
    const storage = fakeStorage();
    const widths = { name: 320, tags: 180 };
    saveColumnWidths(widths, storage as unknown as Storage);
    expect(
      JSON.parse(storage.values.get(MEDIA_COLUMN_WIDTHS_KEY) ?? ""),
    ).toEqual(widths);
    expect(loadColumnWidths(storage as unknown as Storage)).toEqual(widths);
    expect(resetColumnWidth(widths, "name")).toEqual({ tags: 180 });
  });

  it("fills the name column and clamps the tag pane", () => {
    expect(fillNameWidth(1000, 600, 160)).toBe(400);
    expect(fillNameWidth(0, 600, 160)).toBe(160);
    expect(clampTagPaneWidth(10)).toBe(160);
    expect(clampTagPaneWidth(999)).toBe(320);
    expect(clampTagPaneWidth(240)).toBe(240);
  });
});
