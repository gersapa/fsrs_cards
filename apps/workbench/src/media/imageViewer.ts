/**
 * Pure helpers for opening an inline library image in the shared floating
 * viewer from Review.
 *
 * The DOM selector intentionally keys off attributes that `MediaEmbed` already
 * emits. Raw image-occlusion `MediaImage` elements carry only `data-media-id`,
 * and remote HTTPS images carry neither attribute, so both stay excluded.
 */

export const LIBRARY_IMAGE_SELECTOR =
  'img[data-media-kind="image"][data-media-id]';

/**
 * Outer-window chrome before the `ZoomableImage` viewport. Derived from
 * `FloatingWindow.module.css` (1px border, 35px title bar) and
 * `MediaLinkViewer.module.css` (8px body padding on each side). The e2e
 * natural-size and cap assertions are the drift guard if that CSS changes.
 */
export const IMAGE_VIEWER_CHROME_WIDTH = 18;
export const IMAGE_VIEWER_CHROME_HEIGHT = 53;

export const IMAGE_VIEWER_MIN_WIDTH = 320;
export const IMAGE_VIEWER_MIN_HEIGHT = 240;
export const IMAGE_VIEWER_MAX_FRACTION = 0.9;
export const IMAGE_VIEWER_FALLBACK_WIDTH = 860;
export const IMAGE_VIEWER_FALLBACK_HEIGHT = 640;

export interface ImageDescriptor {
  mediaKind: string | null;
  mediaId: string | null;
  alt: string;
  title: string;
  naturalWidth: number;
  naturalHeight: number;
  insideLink: boolean;
}

export interface ImageViewerOpenRequest {
  mediaId: string;
  label: string;
  naturalWidth: number;
  naturalHeight: number;
}

export interface ImageViewerWindowSize {
  width: number;
  height: number;
}

/** A library image that is safe to open in the zoom viewer, or null. */
export function imageViewerRequestFromDescriptor(
  descriptor: ImageDescriptor,
): ImageViewerOpenRequest | null {
  if (descriptor.insideLink || descriptor.mediaKind !== "image") {
    return null;
  }
  const mediaId = descriptor.mediaId?.trim();
  if (!mediaId) {
    return null;
  }
  return {
    mediaId,
    label: descriptor.alt.trim() || descriptor.title.trim() || "Image",
    naturalWidth: descriptor.naturalWidth,
    naturalHeight: descriptor.naturalHeight,
  };
}

/**
 * Preferred outer window size for an image at natural CSS pixels. The
 * `FloatingWindow` owns the 320x240 floor and the 90% viewport cap; this
 * helper only turns the image's intrinsic size into a preferred box.
 */
export function naturalImageViewerWindowSize(
  naturalWidth: number,
  naturalHeight: number,
): ImageViewerWindowSize {
  if (
    !Number.isFinite(naturalWidth) ||
    !Number.isFinite(naturalHeight) ||
    naturalWidth <= 0 ||
    naturalHeight <= 0
  ) {
    return {
      width: IMAGE_VIEWER_FALLBACK_WIDTH,
      height: IMAGE_VIEWER_FALLBACK_HEIGHT,
    };
  }
  return {
    width: naturalWidth + IMAGE_VIEWER_CHROME_WIDTH,
    height: naturalHeight + IMAGE_VIEWER_CHROME_HEIGHT,
  };
}

/**
 * Resolve a double-click target inside one Review surface to a library image.
 * The image must be a descendant of `container`, carry the `MediaEmbed`
 * attributes, and not sit inside a link (the link opens its own viewer on the
 * first click).
 */
export function libraryImageOpenRequest(
  target: Element,
  container: Element,
): ImageViewerOpenRequest | null {
  if (!container.contains(target)) {
    return null;
  }
  const image = target.closest<HTMLImageElement>(LIBRARY_IMAGE_SELECTOR);
  if (image === null) {
    return null;
  }
  return imageViewerRequestFromDescriptor({
    mediaKind: image.dataset.mediaKind ?? null,
    mediaId: image.dataset.mediaId ?? null,
    alt: image.alt ?? "",
    title: image.title ?? "",
    naturalWidth: image.naturalWidth,
    naturalHeight: image.naturalHeight,
    insideLink: image.closest("a") !== null,
  });
}
