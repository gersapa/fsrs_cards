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
  insideBackSide: boolean;
  zoomable: boolean;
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
 * Preferred outer size for an image at natural CSS pixels. Used only when the
 * Review surface cannot be measured; the `FloatingWindow` owns the 320x240
 * floor and the 90% viewport cap. This helper only turns the image's intrinsic
 * size into a preferred box.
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
 * The Review surface box for the floating image viewer. The viewer matches the
 * current Standard/Focus/Theater surface exactly, so the outer window uses the
 * measured rectangle without the default viewport inset; only the 320x240 floor
 * still applies.
 */
export function reviewSurfaceImageViewerSize(
  size: { width: number; height: number } | null | undefined,
): ImageViewerWindowSize | null {
  if (
    size == null ||
    !Number.isFinite(size.width) ||
    !Number.isFinite(size.height) ||
    size.width <= 0 ||
    size.height <= 0
  ) {
    return null;
  }
  return {
    width: Math.max(IMAGE_VIEWER_MIN_WIDTH, Math.round(size.width)),
    height: Math.max(IMAGE_VIEWER_MIN_HEIGHT, Math.round(size.height)),
  };
}

export interface LibraryImageOpenOptions {
  /** Only the revealed back side is an inline zoom target. */
  requireBackSide?: boolean;
  /** Only images wrapped by the Review zoom frame (they show the badge). */
  requireZoomable?: boolean;
}

/**
 * Resolve a click target inside one Review surface to a library image.
 * The image must be a descendant of `container`, carry the `MediaEmbed`
 * attributes, and not sit inside a link (the link opens its own viewer on the
 * first click). Callers can require the back side and the zoom frame so a
 * single click only opens where the hover affordance is shown.
 */
export function libraryImageOpenRequest(
  target: Element,
  container: Element,
  options: LibraryImageOpenOptions = {},
): ImageViewerOpenRequest | null {
  if (!container.contains(target)) {
    return null;
  }
  const frame = target.closest<HTMLElement>('[data-zoomable="true"]');
  const image =
    frame?.querySelector<HTMLImageElement>(LIBRARY_IMAGE_SELECTOR) ??
    target.closest<HTMLImageElement>(LIBRARY_IMAGE_SELECTOR);
  if (image === null) {
    return null;
  }
  const insideBackSide = image.closest('[data-card-side="back"]') !== null;
  if (options.requireBackSide === true && !insideBackSide) {
    return null;
  }
  const zoomable = image.closest('[data-zoomable="true"]') !== null;
  if (options.requireZoomable === true && !zoomable) {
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
    insideBackSide,
    zoomable,
  });
}
