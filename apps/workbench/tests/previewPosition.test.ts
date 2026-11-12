import { describe, expect, it } from "vitest";

import {
  MEDIA_PREVIEW_META_HEIGHT,
  PREVIEW_ASPECT_RATIO,
  mediaPreviewSize,
  placePreview,
  previewFrameHeight,
  previewWidthFor,
} from "../src/shell/previewPosition";

const viewport = { width: 1200, height: 800 };
const size = { width: 450, height: 200 };

describe("previewWidthFor", () => {
  it("caps at 450 and leaves the viewport margin", () => {
    expect(previewWidthFor(1200)).toBe(450);
    expect(previewWidthFor(400)).toBe(384);
    expect(previewWidthFor(10)).toBe(1);
  });
});

describe("previewFrameHeight", () => {
  it("shrinks to content and caps at the 4:3 ratio", () => {
    expect(previewFrameHeight(100, 450)).toBe(100);
    expect(previewFrameHeight(500, 450)).toBe(
      Math.round(450 * PREVIEW_ASPECT_RATIO),
    );
  });
});

describe("placePreview", () => {
  it("prefers the right of the pointer and top-aligns", () => {
    expect(placePreview({ x: 100, y: 200 }, size, viewport)).toEqual({
      placement: "right",
      left: 120,
      top: 200,
    });
  });

  it("clamps the side placement vertically", () => {
    expect(placePreview({ x: 100, y: 780 }, size, viewport)).toEqual({
      placement: "right",
      left: 120,
      top: 592,
    });
    expect(placePreview({ x: 100, y: 2 }, size, viewport)).toEqual({
      placement: "right",
      left: 120,
      top: 8,
    });
  });

  it("drops below the pointer when the right side does not fit", () => {
    expect(placePreview({ x: 1000, y: 200 }, size, viewport)).toEqual({
      placement: "below",
      left: 742,
      top: 220,
    });
  });

  it("moves left when neither right nor below fits", () => {
    expect(placePreview({ x: 1000, y: 700 }, size, viewport)).toEqual({
      placement: "left",
      left: 530,
      top: 592,
    });
  });

  it("never produces an above placement", () => {
    const sides = new Set(["right", "below", "left"]);
    const tall = { width: 450, height: 337 };
    for (let x = 0; x <= 1200; x += 100) {
      for (let y = 0; y <= 800; y += 100) {
        const result = placePreview({ x, y }, tall, viewport);
        expect(sides.has(result.placement)).toBe(true);
        expect(result.left).toBeGreaterThanOrEqual(8);
        expect(result.top).toBeGreaterThanOrEqual(8);
      }
    }
  });

  it("falls back to the least-displaced candidate when nothing fits", () => {
    const small = { width: 300, height: 200 };
    const oversized = { width: 284, height: 213 };
    const result = placePreview({ x: 200, y: 150 }, oversized, small);
    expect(result).toEqual({ placement: "left", left: 8, top: 8 });
  });

  it("keeps the right → below → left tie-break", () => {
    const result = placePreview(
      { x: 100, y: 28 },
      { width: 284, height: 184 },
      { width: 300, height: 200 },
    );
    expect(result.placement).toBe("right");
  });
});


const LARGE_MEDIA = { width: 1920, height: 1080 };

describe("media preview size", () => {
  it("uses the 420 px base and preserves a large landscape aspect", () => {
    expect(mediaPreviewSize(1600, 900, LARGE_MEDIA)).toEqual({
      width: 420,
      height: 236,
    });
  });

  it("never upscales a small image", () => {
    expect(mediaPreviewSize(100, 50, LARGE_MEDIA)).toEqual({
      width: 100,
      height: 50,
    });
  });

  it("caps a tall image by the window height", () => {
    const frame = mediaPreviewSize(1000, 3000, LARGE_MEDIA);
    expect(frame.height).toBe(
      Math.floor(LARGE_MEDIA.height * 0.55) - MEDIA_PREVIEW_META_HEIGHT,
    );
    expect(frame.width).toBeLessThan(200);
  });

  it("uses the narrower window ratio on a small viewport", () => {
    expect(mediaPreviewSize(1000, 1000, { width: 800, height: 600 })).toEqual({
      width: 284,
      height: 284,
    });
  });

  it("falls back to a square when dimensions are missing", () => {
    expect(mediaPreviewSize(0, 0, { width: 800, height: 600 })).toEqual({
      width: 284,
      height: 284,
    });
  });
});
