import { describe, expect, it } from "vitest";

import {
  IMAGE_VIEWER_FALLBACK_HEIGHT,
  IMAGE_VIEWER_FALLBACK_WIDTH,
  IMAGE_VIEWER_MAX_FRACTION,
  IMAGE_VIEWER_MIN_HEIGHT,
  IMAGE_VIEWER_MIN_WIDTH,
  imageViewerRequestFromDescriptor,
  naturalImageViewerWindowSize,
  reviewSurfaceImageViewerSize,
  type ImageDescriptor,
} from "../src/media/imageViewer";

function descriptor(
  overrides: Partial<ImageDescriptor> = {},
): ImageDescriptor {
  return {
    mediaKind: "image",
    mediaId: "media-1",
    alt: "diagram",
    title: "title",
    naturalWidth: 640,
    naturalHeight: 480,
    insideLink: false,
    insideBackSide: false,
    zoomable: false,
    ...overrides,
  };
}

describe("naturalImageViewerWindowSize", () => {
  it("adds the window chrome to the natural pixels", () => {
    expect(naturalImageViewerWindowSize(640, 480)).toEqual({
      width: 658,
      height: 533,
    });
    expect(naturalImageViewerWindowSize(1, 1)).toEqual({
      width: 19,
      height: 54,
    });
  });

  it("falls back when either dimension is unusable", () => {
    const fallback = {
      width: IMAGE_VIEWER_FALLBACK_WIDTH,
      height: IMAGE_VIEWER_FALLBACK_HEIGHT,
    };
    expect(naturalImageViewerWindowSize(0, 480)).toEqual(fallback);
    expect(naturalImageViewerWindowSize(640, 0)).toEqual(fallback);
    expect(naturalImageViewerWindowSize(-1, 480)).toEqual(fallback);
    expect(naturalImageViewerWindowSize(Number.NaN, 480)).toEqual(fallback);
    expect(naturalImageViewerWindowSize(640, Number.POSITIVE_INFINITY)).toEqual(
      fallback,
    );
  });

  it("keeps the floor and cap contract used by the viewer", () => {
    expect(IMAGE_VIEWER_MIN_WIDTH).toBe(320);
    expect(IMAGE_VIEWER_MIN_HEIGHT).toBe(240);
    expect(IMAGE_VIEWER_MAX_FRACTION).toBe(0.9);
  });
});

describe("reviewSurfaceImageViewerSize", () => {
  it("rounds the measured Review surface", () => {
    expect(
      reviewSurfaceImageViewerSize({ width: 1024.4, height: 640.6 }),
    ).toEqual({ width: 1024, height: 641 });
  });

  it("clamps each axis up to the viewer floor", () => {
    expect(reviewSurfaceImageViewerSize({ width: 120, height: 90 })).toEqual({
      width: IMAGE_VIEWER_MIN_WIDTH,
      height: IMAGE_VIEWER_MIN_HEIGHT,
    });
    expect(reviewSurfaceImageViewerSize({ width: 120, height: 900 })).toEqual({
      width: IMAGE_VIEWER_MIN_WIDTH,
      height: 900,
    });
  });

  it("returns null when the surface cannot be measured", () => {
    expect(reviewSurfaceImageViewerSize(null)).toBeNull();
    expect(reviewSurfaceImageViewerSize(undefined)).toBeNull();
    expect(reviewSurfaceImageViewerSize({ width: 0, height: 640 })).toBeNull();
    expect(reviewSurfaceImageViewerSize({ width: 1024, height: 0 })).toBeNull();
    expect(reviewSurfaceImageViewerSize({ width: -1, height: 640 })).toBeNull();
    expect(
      reviewSurfaceImageViewerSize({ width: Number.NaN, height: 640 }),
    ).toBeNull();
    expect(
      reviewSurfaceImageViewerSize({
        width: 1024,
        height: Number.POSITIVE_INFINITY,
      }),
    ).toBeNull();
  });
});

describe("imageViewerRequestFromDescriptor", () => {
  it("accepts a library image and prefers alt text", () => {
    expect(imageViewerRequestFromDescriptor(descriptor())).toEqual({
      mediaId: "media-1",
      label: "diagram",
      naturalWidth: 640,
      naturalHeight: 480,
    });
  });

  it("falls back to title and then Image", () => {
    expect(
      imageViewerRequestFromDescriptor(descriptor({ alt: "  " }))?.label,
    ).toBe("title");
    expect(
      imageViewerRequestFromDescriptor(descriptor({ alt: "", title: "  " }))
        ?.label,
    ).toBe("Image");
  });

  it("rejects links, non-image media, and missing ids", () => {
    expect(
      imageViewerRequestFromDescriptor(descriptor({ insideLink: true })),
    ).toBeNull();
    expect(
      imageViewerRequestFromDescriptor(descriptor({ mediaKind: "video" })),
    ).toBeNull();
    expect(
      imageViewerRequestFromDescriptor(descriptor({ mediaKind: null })),
    ).toBeNull();
    expect(
      imageViewerRequestFromDescriptor(descriptor({ mediaId: "  " })),
    ).toBeNull();
    expect(
      imageViewerRequestFromDescriptor(descriptor({ mediaId: null })),
    ).toBeNull();
  });

  it("passes zero natural dimensions through for the sizing fallback", () => {
    expect(
      imageViewerRequestFromDescriptor(
        descriptor({ naturalWidth: 0, naturalHeight: 0 }),
      ),
    ).toEqual({
      mediaId: "media-1",
      label: "diagram",
      naturalWidth: 0,
      naturalHeight: 0,
    });
  });
});
