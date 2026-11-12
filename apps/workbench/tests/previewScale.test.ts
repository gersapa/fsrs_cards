import { describe, expect, it } from "vitest";

import { fitPreviewScale } from "../src/noteEditor/previewScale";

describe("fitPreviewScale", () => {
  it("keeps the natural size when the content fits", () => {
    expect(fitPreviewScale(600, 400, 500, 300)).toBe(1);
  });

  it("scales down when the height is the limit", () => {
    expect(fitPreviewScale(600, 400, 500, 800)).toBe(0.5);
  });

  it("scales down when the width is the limit", () => {
    expect(fitPreviewScale(400, 600, 800, 500)).toBe(0.5);
  });

  it("uses the smaller ratio when both dimensions overflow", () => {
    expect(fitPreviewScale(400, 300, 800, 900)).toBe(1 / 3);
  });

  it("never upscales and tolerates empty measurements", () => {
    expect(fitPreviewScale(1200, 900, 300, 200)).toBe(1);
    expect(fitPreviewScale(0, 400, 500, 300)).toBe(1);
    expect(fitPreviewScale(600, 400, 0, 300)).toBe(1);
  });
});
