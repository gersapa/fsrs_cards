import { describe, expect, it } from "vitest";

import {
  DEFAULT_THUMBNAIL_MAX,
  DEFAULT_THUMBNAIL_SIZE,
  MAX_THUMBNAIL_MAX,
  MIN_THUMBNAIL_MAX,
  MIN_THUMBNAIL_SIZE,
  clampThumbnailMax,
  clampThumbnailSize,
  resetThumbnailSize,
  stepThumbnailSize,
} from "../src/panels/media/mediaThumbnailSize";

describe("media thumbnail size", () => {
  it("clamps the maximum into the allowed range", () => {
    expect(clampThumbnailMax(undefined)).toBe(DEFAULT_THUMBNAIL_MAX);
    expect(clampThumbnailMax(999)).toBe(MAX_THUMBNAIL_MAX);
    expect(clampThumbnailMax(40)).toBe(MIN_THUMBNAIL_MAX);
    expect(clampThumbnailMax(280.6)).toBe(281);
  });

  it("clamps the current size to the minimum and the maximum", () => {
    expect(clampThumbnailSize(undefined, 320)).toBe(DEFAULT_THUMBNAIL_SIZE);
    expect(clampThumbnailSize(20, 320)).toBe(MIN_THUMBNAIL_SIZE);
    expect(clampThumbnailSize(999, 320)).toBe(320);
    expect(clampThumbnailSize(200, 160)).toBe(160);
  });

  it("steps and resets within the cap", () => {
    expect(stepThumbnailSize(168, 320, 1)).toBe(200);
    expect(stepThumbnailSize(300, 320, 1)).toBe(320);
    expect(stepThumbnailSize(100, 320, -1)).toBe(96);
    expect(resetThumbnailSize(160)).toBe(160);
    expect(resetThumbnailSize(320)).toBe(168);
  });
});
