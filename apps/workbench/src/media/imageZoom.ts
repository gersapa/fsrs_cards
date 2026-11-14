/**
 * Pure fit/zoom/pan model for the image viewer.
 *
 * The image is laid out at a centered "fit box" (never larger than the
 * viewport and never upscaled), then transformed by
 * `translate(panX, panY) scale(zoom)` around the box's center. Pan is in
 * viewport pixels; zoom is relative to fit, so 1 means fitted.
 */

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface ImageView {
  zoom: number;
  panX: number;
  panY: number;
}

export interface PinchStart {
  view: ImageView;
  /** Viewport-local midpoint in pixels. */
  center: Point;
  /** Distance between the two pointers in pixels. */
  distance: number;
}

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 8;
export const ZOOM_STEP = 1.25;
export const FIT_VIEW: ImageView = { zoom: 1, panX: 0, panY: 0 };

const WHEEL_SENSITIVITY = 0.0025;
const MAX_WHEEL_STEP = 240;

/** The image's fitted size: contain within the viewport, never upscaled. */
export function fitSize(natural: Size, viewport: Size): Size {
  if (
    !(natural.width > 0) ||
    !(natural.height > 0) ||
    !(viewport.width > 0) ||
    !(viewport.height > 0)
  ) {
    return { width: 0, height: 0 };
  }
  const scale = Math.min(
    1,
    viewport.width / natural.width,
    viewport.height / natural.height,
  );
  return { width: natural.width * scale, height: natural.height * scale };
}

export function clampZoom(zoom: number): number {
  return Number.isFinite(zoom)
    ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
    : MIN_ZOOM;
}

export function renderedSize(fit: Size, zoom: number): Size {
  return { width: fit.width * zoom, height: fit.height * zoom };
}

/**
 * Edge-to-edge clamp: once an axis overflows, its edges cannot leave the
 * viewport; an axis that still fits stays centered.
 */
export function clampPan(pan: Point, rendered: Size, viewport: Size): Point {
  const maxX = Math.max(0, (rendered.width - viewport.width) / 2);
  const maxY = Math.max(0, (rendered.height - viewport.height) / 2);
  return {
    x: Math.min(maxX, Math.max(-maxX, pan.x)),
    y: Math.min(maxY, Math.max(-maxY, pan.y)),
  };
}

export function clampView(view: ImageView, fit: Size, viewport: Size): ImageView {
  const zoom = clampZoom(view.zoom);
  if (zoom === 1 || fit.width <= 0 || fit.height <= 0) {
    return FIT_VIEW;
  }
  const pan = clampPan(
    { x: view.panX, y: view.panY },
    renderedSize(fit, zoom),
    viewport,
  );
  return { zoom, panX: pan.x, panY: pan.y };
}

/**
 * Zoom to `nextZoom`, keeping the image point under `pointer` fixed.
 * `pointer` is viewport-local; the image is centered, so the math works in
 * viewport-center-relative coordinates.
 */
export function zoomAtPoint(
  view: ImageView,
  nextZoom: number,
  pointer: Point,
  viewport: Size,
  fit: Size,
): ImageView {
  const current = clampZoom(view.zoom);
  const zoom = clampZoom(nextZoom);
  if (zoom === current) {
    return clampView(view, fit, viewport);
  }
  const px = pointer.x - viewport.width / 2;
  const py = pointer.y - viewport.height / 2;
  const t = zoom / current;
  const pan = {
    x: px - (px - view.panX) * t,
    y: py - (py - view.panY) * t,
  };
  const clamped = clampPan(pan, renderedSize(fit, zoom), viewport);
  return { zoom, panX: clamped.x, panY: clamped.y };
}

/**
 * Apply a two-pointer pinch. The zoom follows `distance / start.distance`,
 * anchored at the start midpoint, and the midpoint translation is included
 * so the image follows the fingers.
 */
export function pinchTransform(
  start: PinchStart,
  center: Point,
  distance: number,
  viewport: Size,
  fit: Size,
): ImageView {
  const current = clampZoom(start.view.zoom);
  const ratio =
    start.distance > 0 && distance > 0 ? distance / start.distance : 1;
  const zoom = clampZoom(current * ratio);
  const cx = viewport.width / 2;
  const cy = viewport.height / 2;
  const startX = start.center.x - cx;
  const startY = start.center.y - cy;
  const px = center.x - cx;
  const py = center.y - cy;
  const t = zoom / current;
  const pan = {
    x: px - (startX - start.view.panX) * t,
    y: py - (startY - start.view.panY) * t,
  };
  const clamped = clampPan(pan, renderedSize(fit, zoom), viewport);
  return { zoom, panX: clamped.x, panY: clamped.y };
}

/** Convert a wheel delta to CSS pixels for the zoom/pan math. */
export function normalizeWheelDelta(
  delta: number,
  deltaMode: number,
  viewportHeight: number,
): number {
  if (deltaMode === 1) {
    return delta * 16;
  }
  if (deltaMode === 2) {
    return delta * viewportHeight;
  }
  return delta;
}

/** A multiplicative zoom factor for one wheel event, capped to avoid jumps. */
export function wheelZoomFactor(
  deltaY: number,
  deltaMode: number,
  viewportHeight: number,
): number {
  const pixels = normalizeWheelDelta(deltaY, deltaMode, viewportHeight);
  const capped = Math.min(MAX_WHEEL_STEP, Math.max(-MAX_WHEEL_STEP, pixels));
  return Math.exp(-capped * WHEEL_SENSITIVITY);
}

/**
 * Pan by a pointer-like delta. The wheel handler passes the negated wheel
 * delta so scrolling down moves the image up, like scrolling content.
 */
export function panBy(
  view: ImageView,
  dx: number,
  dy: number,
  viewport: Size,
  fit: Size,
): ImageView {
  const zoom = clampZoom(view.zoom);
  if (zoom === 1 || fit.width <= 0 || fit.height <= 0) {
    return FIT_VIEW;
  }
  const pan = clampPan(
    { x: view.panX + dx, y: view.panY + dy },
    renderedSize(fit, zoom),
    viewport,
  );
  return { zoom, panX: pan.x, panY: pan.y };
}

/** Zoom in/out about the viewport center. */
export function stepZoom(
  view: ImageView,
  direction: 1 | -1,
  viewport: Size,
  fit: Size,
): ImageView {
  const target =
    direction > 0
      ? clampZoom(view.zoom) * ZOOM_STEP
      : clampZoom(view.zoom) / ZOOM_STEP;
  return zoomAtPoint(
    view,
    target,
    { x: viewport.width / 2, y: viewport.height / 2 },
    viewport,
    fit,
  );
}

/** Double-click behavior: fit when zoomed, 2x at the pointer when fitted. */
export function toggleZoomAtPoint(
  view: ImageView,
  pointer: Point,
  viewport: Size,
  fit: Size,
): ImageView {
  return view.zoom > 1.001 ? FIT_VIEW : zoomAtPoint(view, 2, pointer, viewport, fit);
}
