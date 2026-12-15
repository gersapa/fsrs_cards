/**
 * Pure fit/zoom/pan model for the image viewer.
 *
 * `zoom` is the true scale relative to the image's natural pixels: 1 means
 * 100% (one image pixel per screen pixel). Fit scales the image up or down to
 * contain it in the viewport, so the fit view's zoom can be above or below 1.
 * The image is rendered centered with `translate(panX, panY) scale(zoom)`;
 * pan is in viewport pixels.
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

/** 100%: one image pixel per screen pixel. */
export const MIN_NATURAL_ZOOM = 1;
/** 200%: the last stop in the double-click cycle. */
export const MAX_CYCLE_ZOOM = 2;
/** The most a user can zoom in past the fitted scale. */
export const MAX_FIT_MULTIPLIER = 8;
export const ZOOM_STEP = 1.25;
export const FIT_VIEW: ImageView = { zoom: MIN_NATURAL_ZOOM, panX: 0, panY: 0 };

/** Natural-pixel scales visited after Fit by repeated double-clicks. */
export const DOUBLE_CLICK_ZOOMS = [
  MIN_NATURAL_ZOOM,
  MIN_NATURAL_ZOOM * 1.5,
  MAX_CYCLE_ZOOM,
] as const;

const WHEEL_SENSITIVITY = 0.0025;
const MAX_WHEEL_STEP = 240;
const EPSILON = 0.001;

/**
 * The contain scale for the image within the viewport. Unlike a plain
 * "shrink to fit", this may exceed 1 so small images fill the limiting axis.
 */
export function fitScale(natural: Size, viewport: Size): number {
  if (
    !(natural.width > 0) ||
    !(natural.height > 0) ||
    !(viewport.width > 0) ||
    !(viewport.height > 0)
  ) {
    return 0;
  }
  return Math.min(
    viewport.width / natural.width,
    viewport.height / natural.height,
  );
}

/** The image's fitted size: contain within the viewport, upscaling if smaller. */
export function fitSize(natural: Size, viewport: Size): Size {
  const scale = fitScale(natural, viewport);
  return { width: natural.width * scale, height: natural.height * scale };
}

/** The fitted view: centered and scaled to contain in the viewport. */
export function fitView(natural: Size, viewport: Size): ImageView {
  const zoom = fitScale(natural, viewport);
  return zoom > 0 ? { zoom, panX: 0, panY: 0 } : FIT_VIEW;
}

/**
 * The allowed zoom range: never below the fitted scale, and never below 100%
 * (so a small image whose fit exceeds 100% can still be viewed at 100%). The
 * upper bound is 8× fit, but always at least 200% for the double-click cycle.
 */
export function zoomBounds(
  natural: Size,
  viewport: Size,
): { min: number; max: number } | null {
  const fitZoom = fitScale(natural, viewport);
  if (!(fitZoom > 0)) {
    return null;
  }
  return {
    min: Math.min(fitZoom, MIN_NATURAL_ZOOM),
    max: Math.max(fitZoom * MAX_FIT_MULTIPLIER, MAX_CYCLE_ZOOM),
  };
}

export function clampZoom(zoom: number, natural: Size, viewport: Size): number {
  const bounds = zoomBounds(natural, viewport);
  if (!bounds) {
    return FIT_VIEW.zoom;
  }
  if (!Number.isFinite(zoom)) {
    return bounds.min;
  }
  return Math.min(bounds.max, Math.max(bounds.min, zoom));
}

export function renderedSize(natural: Size, zoom: number): Size {
  return { width: natural.width * zoom, height: natural.height * zoom };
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

export function clampView(
  view: ImageView,
  natural: Size,
  viewport: Size,
): ImageView {
  if (!zoomBounds(natural, viewport)) {
    return FIT_VIEW;
  }
  const zoom = clampZoom(view.zoom, natural, viewport);
  const pan = clampPan(
    { x: view.panX, y: view.panY },
    renderedSize(natural, zoom),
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
  natural: Size,
): ImageView {
  if (!zoomBounds(natural, viewport)) {
    return FIT_VIEW;
  }
  const current = clampZoom(view.zoom, natural, viewport);
  const zoom = clampZoom(nextZoom, natural, viewport);
  if (zoom === current) {
    return clampView(view, natural, viewport);
  }
  const px = pointer.x - viewport.width / 2;
  const py = pointer.y - viewport.height / 2;
  const t = zoom / current;
  const pan = {
    x: px - (px - view.panX) * t,
    y: py - (py - view.panY) * t,
  };
  const clamped = clampPan(pan, renderedSize(natural, zoom), viewport);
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
  natural: Size,
): ImageView {
  if (!zoomBounds(natural, viewport)) {
    return FIT_VIEW;
  }
  const current = clampZoom(start.view.zoom, natural, viewport);
  const ratio =
    start.distance > 0 && distance > 0 ? distance / start.distance : 1;
  const zoom = clampZoom(current * ratio, natural, viewport);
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
  const clamped = clampPan(pan, renderedSize(natural, zoom), viewport);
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
  natural: Size,
): ImageView {
  if (!zoomBounds(natural, viewport)) {
    return FIT_VIEW;
  }
  const zoom = clampZoom(view.zoom, natural, viewport);
  const pan = clampPan(
    { x: view.panX + dx, y: view.panY + dy },
    renderedSize(natural, zoom),
    viewport,
  );
  return { zoom, panX: pan.x, panY: pan.y };
}

/** Zoom in/out about the viewport center. */
export function stepZoom(
  view: ImageView,
  direction: 1 | -1,
  viewport: Size,
  natural: Size,
): ImageView {
  const current = clampZoom(view.zoom, natural, viewport);
  const target =
    direction > 0 ? current * ZOOM_STEP : current / ZOOM_STEP;
  return zoomAtPoint(
    view,
    target,
    { x: viewport.width / 2, y: viewport.height / 2 },
    viewport,
    natural,
  );
}

/**
 * Double-click behavior: cycle Fit → 100% → 150% → 200% → Fit, keeping the
 * point under the pointer fixed. A natural-scale stop equal to the fit scale
 * is skipped so every double-click visibly changes the zoom. From an
 * arbitrary manual zoom, the next larger stop is used, wrapping to Fit.
 */
export function cycleZoomAtPoint(
  view: ImageView,
  pointer: Point,
  viewport: Size,
  natural: Size,
): ImageView {
  const fitZoom = fitScale(natural, viewport);
  if (!(fitZoom > 0)) {
    return FIT_VIEW;
  }
  const current = clampZoom(view.zoom, natural, viewport);
  const stops: Array<{ zoom: number; isFit: boolean }> = [
    { zoom: fitZoom, isFit: true },
  ];
  for (const zoom of DOUBLE_CLICK_ZOOMS) {
    if (Math.abs(zoom - fitZoom) > EPSILON) {
      stops.push({ zoom, isFit: false });
    }
  }
  const index = stops.findIndex(
    (stop) => Math.abs(current - stop.zoom) <= EPSILON,
  );
  let next = index >= 0 ? stops[(index + 1) % stops.length] : undefined;
  if (next === undefined) {
    const larger = stops
      .filter((stop) => stop.zoom > current + EPSILON)
      .sort((left, right) => left.zoom - right.zoom);
    next = larger.length > 0 ? larger[0] : stops[0];
  }
  if (next === undefined || next.isFit) {
    return fitView(natural, viewport);
  }
  return zoomAtPoint(view, next.zoom, pointer, viewport, natural);
}
