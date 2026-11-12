/**
 * Grid thumbnail sizing. The tile minimum is a CSS pixel value; the user can
 * zoom it with Ctrl+/- or the wheel and cap it with a Settings preference.
 */

export const DEFAULT_THUMBNAIL_SIZE = 168;
export const MIN_THUMBNAIL_SIZE = 96;
export const DEFAULT_THUMBNAIL_MAX = 320;
export const MIN_THUMBNAIL_MAX = 160;
export const MAX_THUMBNAIL_MAX = 480;
export const THUMBNAIL_STEP = 32;
export const THUMBNAIL_SLIDER_STEP = 16;

export function clampThumbnailMax(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_THUMBNAIL_MAX;
  }
  return Math.min(
    MAX_THUMBNAIL_MAX,
    Math.max(MIN_THUMBNAIL_MAX, Math.round(value)),
  );
}

export function clampThumbnailSize(value: unknown, max: number): number {
  const limit = clampThumbnailMax(max);
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return Math.min(DEFAULT_THUMBNAIL_SIZE, limit);
  }
  return Math.min(limit, Math.max(MIN_THUMBNAIL_SIZE, Math.round(value)));
}

export function stepThumbnailSize(
  size: number,
  max: number,
  direction: 1 | -1,
): number {
  return clampThumbnailSize(size + direction * THUMBNAIL_STEP, max);
}

export function resetThumbnailSize(max: number): number {
  return clampThumbnailSize(DEFAULT_THUMBNAIL_SIZE, max);
}
