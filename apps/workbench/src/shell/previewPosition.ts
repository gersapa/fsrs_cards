/**
 * Cursor placement for the Browser hover thumbnail.
 *
 * The preview prefers to sit to the right of the pointer, then below it, then
 * to its left. It never opens above the pointer; the only upward movement is
 * the viewport clamp applied to a side placement. The math is pure so it can
 * be unit tested like `clampMenuPosition`.
 */

export interface PreviewPoint {
  x: number;
  y: number;
}

export interface PreviewSize {
  width: number;
  height: number;
}

export interface PreviewViewport {
  width: number;
  height: number;
}

export type PreviewPlacement = "right" | "below" | "left";

export interface PreviewPlacementResult {
  left: number;
  top: number;
  placement: PreviewPlacement;
}

export const PREVIEW_MAX_WIDTH = 450;
export const PREVIEW_ASPECT_RATIO = 3 / 4;
export const PREVIEW_VIEWPORT_MARGIN = 8;
export const PREVIEW_CURSOR_GAP = 20;
export const MEDIA_PREVIEW_MAX_EDGE = 360;

/** Media preview frame: preserve the image aspect ratio inside a square cap. */
export function mediaPreviewSize(
  width: number,
  height: number,
  viewportWidth: number,
): PreviewSize {
  const available = Math.max(
    1,
    Math.min(
      MEDIA_PREVIEW_MAX_EDGE,
      viewportWidth - 2 * PREVIEW_VIEWPORT_MARGIN,
    ),
  );
  const ratio = width > 0 && height > 0 ? height / width : 1;
  const frameWidth = available;
  const frameHeight = Math.min(
    MEDIA_PREVIEW_MAX_EDGE,
    Math.max(1, Math.round(frameWidth * ratio)),
  );
  return { width: frameWidth, height: frameHeight };
}

/** The widest frame that still leaves the viewport margin on both sides. */
export function previewWidthFor(viewportWidth: number): number {
  return Math.max(
    1,
    Math.min(
      PREVIEW_MAX_WIDTH,
      viewportWidth - 2 * PREVIEW_VIEWPORT_MARGIN,
    ),
  );
}

/** Shrink to the content, never taller than the 4:3 cap. */
export function previewFrameHeight(
  naturalHeight: number,
  width: number,
): number {
  return Math.min(
    Math.ceil(naturalHeight),
    Math.round(width * PREVIEW_ASPECT_RATIO),
  );
}

export function placePreview(
  pointer: PreviewPoint,
  size: PreviewSize,
  viewport: PreviewViewport,
  options: { margin?: number; gap?: number } = {},
): PreviewPlacementResult {
  const margin = options.margin ?? PREVIEW_VIEWPORT_MARGIN;
  const gap = options.gap ?? PREVIEW_CURSOR_GAP;
  const maxLeft = Math.max(margin, viewport.width - size.width - margin);
  const maxTop = Math.max(margin, viewport.height - size.height - margin);
  const clampLeft = (value: number) =>
    Math.min(Math.max(margin, value), maxLeft);
  const clampTop = (value: number) =>
    Math.min(Math.max(margin, value), maxTop);

  // Only these three sides exist. No candidate is ever built from
  // `pointer.y - gap - height`, so "above" cannot be selected. Keep the
  // unclamped preferred position so the fallback score is not biased by a
  // component that a candidate already clamps for its own axis.
  const desired: Array<{
    placement: PreviewPlacement;
    left: number;
    top: number;
  }> = [
    { placement: "right", left: pointer.x + gap, top: pointer.y },
    { placement: "below", left: pointer.x, top: pointer.y + gap },
    {
      placement: "left",
      left: pointer.x - gap - size.width,
      top: pointer.y,
    },
  ];
  const candidates = desired.map((candidate) => ({
    placement: candidate.placement,
    left: clampLeft(candidate.left),
    top: clampTop(candidate.top),
  }));

  const fits = (
    candidate: PreviewPlacementResult,
    preferred: { left: number; top: number },
  ): boolean => {
    const withinViewport =
      candidate.top >= margin &&
      candidate.top + size.height <= viewport.height - margin &&
      candidate.left >= margin &&
      candidate.left + size.width <= viewport.width - margin;
    if (!withinViewport) {
      return false;
    }
    if (candidate.placement === "right") {
      return preferred.left + size.width <= viewport.width - margin;
    }
    if (candidate.placement === "below") {
      return preferred.top + size.height <= viewport.height - margin;
    }
    return preferred.left >= margin;
  };

  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index]!;
    if (fits(candidate, desired[index]!)) {
      return candidate;
    }
  }

  // Nothing fits cleanly. Keep the candidate that had to move the least; a
  // strict comparison preserves the right → below → left tie-break.
  let best: PreviewPlacementResult | null = null;
  let bestShift = Number.POSITIVE_INFINITY;
  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index]!;
    const preferred = desired[index]!;
    const shift =
      Math.abs(candidate.left - preferred.left) +
      Math.abs(candidate.top - preferred.top);
    if (shift < bestShift) {
      best = candidate;
      bestShift = shift;
    }
  }
  return best ?? candidates[0]!;
}
