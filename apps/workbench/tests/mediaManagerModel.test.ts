import { describe, expect, it } from "vitest";

import type { MediaListItemOut } from "@fsrs-cards/api-client";

import {
  clampOffset,
  deletableMediaIds,
  formatMediaBytes,
  formatMediaDate,
  formatMediaDimensions,
  formatMediaDuration,
  gridTarget,
  mediaKindLabel,
  mediaUsageLabel,
  nextSortDirection,
  pageBounds,
  selectionSummary,
  sortDefaultDirection,
} from "../src/panels/media/mediaManagerModel";

const ITEM = {
  original_name: "pixel.png",
  description: null as string | null,
  mime_type: "image/png" as const,
  kind: "image" as const,
  byte_size: 100,
  width: 1,
  height: 1,
  duration_ms: null as number | null,
  tags: [] as string[],
  deleted_at: null as string | null,
  created_at: "2026-11-09T10:00:00Z",
};

function item(
  id: string,
  usage: number,
  overrides: Partial<MediaListItemOut> = {},
): MediaListItemOut {
  return {
    ...ITEM,
    media_id: id,
    usage_count: usage,
    ...overrides,
  };
}

describe("mediaManagerModel", () => {
  it("formats bytes dimensions and durations", () => {
    expect(formatMediaBytes(512)).toBe("512 B");
    expect(formatMediaBytes(1536)).toBe("1.5 KB");
    expect(formatMediaBytes(2 * 1024 * 1024)).toBe("2.0 MB");
    expect(formatMediaDimensions(640, 480)).toBe("640 × 480");
    expect(formatMediaDimensions(null, null)).toBe("");
    expect(formatMediaDimensions(null, 480)).toBe("");
    expect(formatMediaDuration(0)).toBe("00:00");
    expect(formatMediaDuration(95_000)).toBe("01:35");
    expect(formatMediaDuration(3_725_000)).toBe("1:02:05");
    expect(formatMediaDuration(null)).toBe("");
  });

  it("formats created dates and kind labels", () => {
    expect(formatMediaDate("2026-11-09T23:30:00Z")).toBe("2026-11-09");
    expect(formatMediaDate("not a date")).toBe("");
    expect(mediaKindLabel("image")).toBe("Image");
    expect(mediaKindLabel("audio")).toBe("Audio");
    expect(mediaKindLabel("video")).toBe("Video");
    expect(mediaKindLabel("other")).toBe("Other");
  });

  it("labels usage and selects only unused images", () => {
    expect(mediaUsageLabel(0)).toBe("Unused");
    expect(mediaUsageLabel(1)).toBe("1 note");
    expect(mediaUsageLabel(3)).toBe("3 notes");
    expect(deletableMediaIds([item("a", 0), item("b", 2), item("c", 0)])).toEqual(
      ["a", "c"],
    );
  });

  it("chooses and toggles sort directions", () => {
    expect(sortDefaultDirection("created")).toBe("desc");
    expect(sortDefaultDirection("size")).toBe("desc");
    expect(sortDefaultDirection("name")).toBe("asc");
    expect(sortDefaultDirection("kind")).toBe("asc");
    expect(nextSortDirection("created", "desc", "name")).toEqual({
      sort: "name",
      direction: "asc",
    });
    expect(nextSortDirection("name", "asc", "name")).toEqual({
      sort: "name",
      direction: "desc",
    });
  });

  it("computes page bounds and clamps the offset", () => {
    expect(pageBounds(0, 0, 50)).toEqual({ start: 0, end: 0 });
    expect(pageBounds(123, 50, 50)).toEqual({ start: 51, end: 100 });
    expect(pageBounds(123, 100, 50)).toEqual({ start: 101, end: 123 });
    expect(clampOffset(150, 123, 50)).toBe(100);
    expect(clampOffset(-10, 123, 50)).toBe(0);
    expect(clampOffset(0, 0, 50)).toBe(0);
  });

  it("summarizes a mixed selection for deletion", () => {
    const summary = selectionSummary(
      [item("a", 0, { byte_size: 10 }), item("b", 2, { byte_size: 20 })],
      ["a", "b", "missing"],
    );
    expect(summary.selected).toBe(2);
    expect(summary.deletable.map((entry) => entry.media_id)).toEqual(["a"]);
    expect(summary.blocked.map((entry) => entry.media_id)).toEqual(["b"]);
    expect(summary.bytes).toBe(30);
  });

  it("navigates a grid by columns", () => {
    const base = {
      count: 10,
      columns: 3,
      pageRows: 2,
      shiftKey: false,
      controlKey: false,
    };
    expect(gridTarget({ ...base, key: "ArrowRight", index: 1 })?.index).toBe(2);
    expect(gridTarget({ ...base, key: "ArrowDown", index: 1 })?.index).toBe(4);
    expect(gridTarget({ ...base, key: "ArrowUp", index: 4 })?.index).toBe(1);
    expect(gridTarget({ ...base, key: "End", index: 0 })?.index).toBe(9);
    expect(gridTarget({ ...base, key: "PageDown", index: 0 })?.index).toBe(6);
    expect(gridTarget({ ...base, key: "ArrowLeft", index: 0 })?.index).toBe(0);
    expect(gridTarget({ ...base, key: "Enter", index: 0 })).toBeNull();
  });
});
