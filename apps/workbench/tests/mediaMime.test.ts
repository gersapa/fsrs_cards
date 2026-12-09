import { describe, expect, it } from "vitest";

import { isSvgMimeType, normalizeMediaMime } from "../src/media/mediaMime";

describe("normalizeMediaMime", () => {
  it("returns the essence of a MIME type", () => {
    expect(normalizeMediaMime("image/svg+xml")).toBe("image/svg+xml");
    expect(normalizeMediaMime("image/png")).toBe("image/png");
  });

  it("strips parameters and normalizes case and whitespace", () => {
    expect(normalizeMediaMime(" Image/SVG+XML ; charset=utf-8")).toBe(
      "image/svg+xml",
    );
    expect(normalizeMediaMime("IMAGE/PNG;charset=binary")).toBe("image/png");
  });

  it("treats missing, blank, and parameter-only values as unknown", () => {
    expect(normalizeMediaMime(null)).toBeNull();
    expect(normalizeMediaMime(undefined)).toBeNull();
    expect(normalizeMediaMime("")).toBeNull();
    expect(normalizeMediaMime("   ")).toBeNull();
    expect(normalizeMediaMime("; charset=utf-8")).toBeNull();
  });
});

describe("isSvgMimeType", () => {
  it("accepts only the canonical SVG type", () => {
    expect(isSvgMimeType("image/svg+xml")).toBe(true);
    expect(isSvgMimeType("IMAGE/SVG+XML; charset=utf-8")).toBe(true);
    expect(isSvgMimeType("image/png")).toBe(false);
    expect(isSvgMimeType("image/svg")).toBe(false);
    expect(isSvgMimeType("text/svg+xml")).toBe(false);
    expect(isSvgMimeType(null)).toBe(false);
    expect(isSvgMimeType(undefined)).toBe(false);
    expect(isSvgMimeType("")).toBe(false);
  });
});
