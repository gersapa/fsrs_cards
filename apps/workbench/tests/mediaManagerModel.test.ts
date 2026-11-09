import { describe, expect, it } from "vitest";

import {
  deletableMediaIds,
  formatMediaBytes,
  mediaUsageLabel,
} from "../src/panels/media/mediaManagerModel";

const ITEM = {
  original_name: "pixel.png",
  mime_type: "image/png" as const,
  byte_size: 100,
  width: 1,
  height: 1,
  created_at: "2026-11-09T10:00:00Z",
};

describe("mediaManagerModel", () => {
  it("formats byte sizes", () => {
    expect(formatMediaBytes(512)).toBe("512 B");
    expect(formatMediaBytes(1536)).toBe("1.5 KB");
    expect(formatMediaBytes(2 * 1024 * 1024)).toBe("2.0 MB");
  });

  it("labels usage and selects only unused images", () => {
    expect(mediaUsageLabel(0)).toBe("Unused");
    expect(mediaUsageLabel(1)).toBe("1 note");
    expect(mediaUsageLabel(3)).toBe("3 notes");

    const items = [
      { ...ITEM, media_id: "a", usage_count: 0 },
      { ...ITEM, media_id: "b", usage_count: 2 },
      { ...ITEM, media_id: "c", usage_count: 0 },
    ];
    expect(deletableMediaIds(items)).toEqual(["a", "c"]);
  });
});
