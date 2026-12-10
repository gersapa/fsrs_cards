/**
 * Pure helpers for opening an inline image in the shared floating viewer from
 * Review.
 *
 * The DOM selector intentionally keys off attributes that the renderers already
 * emit. Library images from `MediaEmbed` carry `data-media-kind="image"` and
 * `data-media-id`; remote pictures rendered from card links carry
 * `data-link-image-src`. Raw image-occlusion `MediaImage` elements carry only
 * `data-media-id`, and raw remote Markdown images carry neither, so both stay
 * excluded.
 */

export const INLINE_IMAGE_SELECTOR =
  'img[data-media-kind="image"][data-media-id], img[data-link-image-src]';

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
  /** The source of a picture rendered from a card link, if this is one. */
  linkImageSrc: string | null;
  alt: string;
  title: string;
  naturalWidth: number;
  naturalHeight: number;
  insideLink: boolean;
  insideBackSide: boolean;
  zoomable: boolean;
}

interface ImageViewerRequestBase {
  label: string;
  naturalWidth: number;
  naturalHeight: number;
}

/** A library image request, or a direct remote-URL request. */
export type ImageViewerOpenRequest =
  | (ImageViewerRequestBase & { kind: "library"; mediaId: string })
  | (ImageViewerRequestBase & { kind: "remote"; src: string });

export interface ImageViewerWindowSize {
  width: number;
  height: number;
}

/**
 * Defensive re-check of a remote picture URL. `AutoImageLink` already gates on
 * `isLikelyImageLink`/`isSafeImageUrl` before rendering the marker, but the
 * resolver must not accept an arbitrary `src` from the DOM.
 */
export function isSafeRemoteImageSrc(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === "") {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" || parsed.hostname === "") {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

/** A safe inline image that can open in the zoom viewer, or null. */
export function imageViewerRequestFromDescriptor(
  descriptor: ImageDescriptor,
): ImageViewerOpenRequest | null {
  if (descriptor.insideLink) {
    return null;
  }
  const label =
    descriptor.alt.trim() || descriptor.title.trim() || "Image";
  if (descriptor.mediaKind === "image") {
    const mediaId = descriptor.mediaId?.trim();
    if (!mediaId) {
      return null;
    }
    return {
      kind: "library",
      mediaId,
      label,
      naturalWidth: descriptor.naturalWidth,
      naturalHeight: descriptor.naturalHeight,
    };
  }
  if (descriptor.mediaKind === null) {
    const src =
      descriptor.linkImageSrc === null
        ? null
        : isSafeRemoteImageSrc(descriptor.linkImageSrc);
    if (src === null) {
      return null;
    }
    return {
      kind: "remote",
      src,
      label,
      naturalWidth: descriptor.naturalWidth,
      naturalHeight: descriptor.naturalHeight,
    };
  }
  return null;
}

/** The stable identity used as the floating window's remount key. */
export function imageViewerRequestKey(
  request: ImageViewerOpenRequest,
): string {
  return request.kind === "library"
    ? `library:${request.mediaId}`
    : `remote:${request.src}`;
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

export interface InlineImageOpenOptions {
  /** Only the revealed back side is an inline zoom target. */
  requireBackSide?: boolean;
  /** Only images wrapped by the Review zoom frame (they show the badge). */
  requireZoomable?: boolean;
}

/**
 * Resolve a click target inside one Review surface to an inline image.
 * The image must be a descendant of `container`, carry a renderer marker, and
 * not sit inside a link (the link opens its own viewer on the first click).
 * Callers can require the back side and the zoom frame so a single click only
 * opens where the hover affordance is shown.
 */
export function inlineImageOpenRequest(
  target: Element,
  container: Element,
  options: InlineImageOpenOptions = {},
): ImageViewerOpenRequest | null {
  if (!container.contains(target)) {
    return null;
  }
  const frame = target.closest<HTMLElement>('[data-zoomable="true"]');
  const image =
    frame?.querySelector<HTMLImageElement>(INLINE_IMAGE_SELECTOR) ??
    target.closest<HTMLImageElement>(INLINE_IMAGE_SELECTOR);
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
    linkImageSrc: image.dataset.linkImageSrc ?? null,
    alt: image.alt ?? "",
    title: image.title ?? "",
    naturalWidth: image.naturalWidth,
    naturalHeight: image.naturalHeight,
    insideLink: image.closest("a") !== null,
    insideBackSide,
    zoomable,
  });
}
