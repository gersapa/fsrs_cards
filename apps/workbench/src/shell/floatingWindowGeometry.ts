/**
 * Pure geometry for in-app floating windows.
 *
 * The Browse card editor and the Review Deck Options window share the same
 * drag/resize rules: a preferred size capped by the viewport, a minimum size,
 * an 8px margin, and clamping at every edge. Keeping the math here means the
 * rules are unit tested instead of duplicated in each window component.
 */

export interface FloatingViewport {
  width: number;
  height: number;
}

export interface FloatingSize {
  width: number;
  height: number;
}

export interface FloatingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FloatingLimits {
  minWidth: number;
  minHeight: number;
  margin?: number;
  maxWidth?: number;
  maxHeight?: number;
  maxWidthFraction?: number;
  maxHeightFraction?: number;
}

export const DEFAULT_FLOATING_MARGIN = 8;

const VIEWPORT_WIDTH_INSET = 120;
const VIEWPORT_HEIGHT_INSET = 140;

export function viewportOfWindow(win: Window): FloatingViewport {
  return {
    width: win.innerWidth || 1280,
    height: win.innerHeight || 800,
  };
}

/**
 * The largest box a window may take. A fraction or pixel maximum can be
 * stricter than the viewport-minus-margin bound; a maximum intentionally wins
 * over the minimum size so a small viewport still never exceeds it.
 */
export function maxFloatingSize(
  viewport: FloatingViewport,
  limits: FloatingLimits,
): FloatingSize {
  const margin = limits.margin ?? DEFAULT_FLOATING_MARGIN;
  const width = Math.min(
    Math.max(1, viewport.width - margin * 2),
    limits.maxWidth ?? Number.POSITIVE_INFINITY,
    limits.maxWidthFraction === undefined
      ? Number.POSITIVE_INFINITY
      : viewport.width * limits.maxWidthFraction,
  );
  const height = Math.min(
    Math.max(1, viewport.height - margin * 2),
    limits.maxHeight ?? Number.POSITIVE_INFINITY,
    limits.maxHeightFraction === undefined
      ? Number.POSITIVE_INFINITY
      : viewport.height * limits.maxHeightFraction,
  );
  return { width: Math.max(1, width), height: Math.max(1, height) };
}

function hasMaxWidth(limits: FloatingLimits): boolean {
  return (
    limits.maxWidth !== undefined || limits.maxWidthFraction !== undefined
  );
}

function hasMaxHeight(limits: FloatingLimits): boolean {
  return (
    limits.maxHeight !== undefined || limits.maxHeightFraction !== undefined
  );
}

/** The parts of a measured element rect a window anchor needs. */
export interface FloatingAnchorRect {
  left: number;
  top: number;
  width: number;
  height: number;
  bottom: number;
}

export function initialFloatingBox(
  viewport: FloatingViewport,
  preferred: FloatingSize,
  limits: FloatingLimits,
): FloatingBox {
  const margin = limits.margin ?? DEFAULT_FLOATING_MARGIN;
  const max = maxFloatingSize(viewport, limits);
  const widthCap = hasMaxWidth(limits)
    ? max.width
    : Math.max(limits.minWidth, viewport.width - VIEWPORT_WIDTH_INSET);
  const heightCap = hasMaxHeight(limits)
    ? max.height
    : Math.max(limits.minHeight, viewport.height - VIEWPORT_HEIGHT_INSET);
  const width = Math.min(Math.max(limits.minWidth, preferred.width), widthCap);
  const height = Math.min(
    Math.max(limits.minHeight, preferred.height),
    heightCap,
  );
  return {
    x: Math.max(margin, (viewport.width - width) / 2),
    y: Math.max(margin, (viewport.height - height) / 2),
    width,
    height,
  };
}

/**
 * A box whose bottom edge sits `bottomGap` above the anchor's bottom edge and
 * whose horizontal centre follows the anchor. A null anchor means the owning
 * viewport, so a window opened outside Review still keeps the same bottom gap.
 */
export function anchoredFloatingBox(
  viewport: FloatingViewport,
  preferred: FloatingSize,
  limits: FloatingLimits,
  anchor: FloatingAnchorRect | null,
  bottomGap = 20,
): FloatingBox {
  const box = initialFloatingBox(viewport, preferred, limits);
  const anchorLeft = anchor?.left ?? 0;
  const anchorWidth = anchor?.width ?? viewport.width;
  const anchorBottom = anchor?.bottom ?? viewport.height;
  return clampFloatingBox(
    {
      ...box,
      x: anchorLeft + (anchorWidth - box.width) / 2,
      y: anchorBottom - box.height - bottomGap,
    },
    viewport,
    limits,
  );
}

/** Remembered window size from a Storage-compatible object, best effort. */
export function readRememberedSizeFrom(
  storage: FloatingGeometryStorage | null,
  key: string,
): FloatingSize | null {
  if (storage === null) {
    return null;
  }
  try {
    const raw = storage.getItem(key);
    if (!raw) {
      return null;
    }
    const value = JSON.parse(raw) as Partial<FloatingSize>;
    if (
      typeof value.width !== "number" ||
      typeof value.height !== "number" ||
      !Number.isFinite(value.width) ||
      !Number.isFinite(value.height) ||
      value.width <= 0 ||
      value.height <= 0
    ) {
      return null;
    }
    return { width: value.width, height: value.height };
  } catch {
    return null;
  }
}

export function saveRememberedSizeTo(
  storage: FloatingGeometryStorage | null,
  key: string,
  size: FloatingSize,
): void {
  if (storage === null) {
    return;
  }
  try {
    storage.setItem(
      key,
      JSON.stringify({
        width: Math.round(size.width),
        height: Math.round(size.height),
      }),
    );
  } catch {
    // Blocked storage simply means the next window uses its preferred size.
  }
}

/** Remembered window size, device-level and best effort. */
export function readRememberedSize(
  win: Pick<Window, "localStorage">,
  key: string,
): FloatingSize | null {
  try {
    return readRememberedSizeFrom(win.localStorage, key);
  } catch {
    return null;
  }
}

export function saveRememberedSize(
  win: Pick<Window, "localStorage">,
  key: string,
  size: FloatingSize,
): void {
  try {
    saveRememberedSizeTo(win.localStorage, key, size);
  } catch {
    // Blocked storage simply means the next window uses its preferred size.
  }
}

export function clampFloatingBox(
  box: FloatingBox,
  viewport: FloatingViewport,
  limits: FloatingLimits,
): FloatingBox {
  const margin = limits.margin ?? DEFAULT_FLOATING_MARGIN;
  const max = maxFloatingSize(viewport, limits);
  const widthCap = hasMaxWidth(limits)
    ? max.width
    : Math.max(limits.minWidth, viewport.width - margin * 2);
  const heightCap = hasMaxHeight(limits)
    ? max.height
    : Math.max(limits.minHeight, viewport.height - margin * 2);
  const width = Math.min(Math.max(limits.minWidth, box.width), widthCap);
  const height = Math.min(Math.max(limits.minHeight, box.height), heightCap);
  return {
    width,
    height,
    x: Math.min(
      Math.max(margin, box.x),
      Math.max(margin, viewport.width - width - margin),
    ),
    y: Math.min(
      Math.max(margin, box.y),
      Math.max(margin, viewport.height - height - margin),
    ),
  };
}

/** A profile-scoped preference store is any Storage-compatible object. */
export interface FloatingGeometryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Remembered position and size, profile-scoped and best effort. */
export function readRememberedBox(
  storage: FloatingGeometryStorage | null,
  key: string,
): FloatingBox | null {
  if (storage === null) {
    return null;
  }
  try {
    const raw = storage.getItem(key);
    if (!raw) {
      return null;
    }
    const value = JSON.parse(raw) as Partial<FloatingBox>;
    if (
      typeof value.x !== "number" ||
      typeof value.y !== "number" ||
      typeof value.width !== "number" ||
      typeof value.height !== "number" ||
      ![value.x, value.y, value.width, value.height].every(Number.isFinite) ||
      value.width <= 0 ||
      value.height <= 0
    ) {
      return null;
    }
    return {
      x: value.x,
      y: value.y,
      width: value.width,
      height: value.height,
    };
  } catch {
    return null;
  }
}

export function saveRememberedBox(
  storage: FloatingGeometryStorage | null,
  key: string,
  box: FloatingBox,
): void {
  if (storage === null) {
    return;
  }
  try {
    storage.setItem(
      key,
      JSON.stringify({
        x: Math.round(box.x),
        y: Math.round(box.y),
        width: Math.round(box.width),
        height: Math.round(box.height),
      }),
    );
  } catch {
    // Blocked storage simply means the next window uses its preferred box.
  }
}

export function moveFloatingBox(
  box: FloatingBox,
  deltaX: number,
  deltaY: number,
  viewport: FloatingViewport,
  limits: FloatingLimits,
): FloatingBox {
  return clampFloatingBox(
    { ...box, x: box.x + deltaX, y: box.y + deltaY },
    viewport,
    limits,
  );
}

export function resizeFloatingBox(
  box: FloatingBox,
  deltaX: number,
  deltaY: number,
  viewport: FloatingViewport,
  limits: FloatingLimits,
): FloatingBox {
  return clampFloatingBox(
    { ...box, width: box.width + deltaX, height: box.height + deltaY },
    viewport,
    limits,
  );
}
