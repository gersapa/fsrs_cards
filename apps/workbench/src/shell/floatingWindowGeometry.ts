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

export function initialFloatingBox(
  viewport: FloatingViewport,
  preferred: FloatingSize,
  limits: FloatingLimits,
): FloatingBox {
  const margin = limits.margin ?? DEFAULT_FLOATING_MARGIN;
  const width = Math.min(
    Math.max(limits.minWidth, preferred.width),
    Math.max(limits.minWidth, viewport.width - VIEWPORT_WIDTH_INSET),
  );
  const height = Math.min(
    Math.max(limits.minHeight, preferred.height),
    Math.max(limits.minHeight, viewport.height - VIEWPORT_HEIGHT_INSET),
  );
  return {
    x: Math.max(margin, (viewport.width - width) / 2),
    y: Math.max(margin, (viewport.height - height) / 2),
    width,
    height,
  };
}

/** Remembered window size, device-level and best effort. */
export function readRememberedSize(
  win: Pick<Window, "localStorage">,
  key: string,
): FloatingSize | null {
  try {
    const raw = win.localStorage.getItem(key);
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

export function saveRememberedSize(
  win: Pick<Window, "localStorage">,
  key: string,
  size: FloatingSize,
): void {
  try {
    win.localStorage.setItem(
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

export function clampFloatingBox(
  box: FloatingBox,
  viewport: FloatingViewport,
  limits: FloatingLimits,
): FloatingBox {
  const margin = limits.margin ?? DEFAULT_FLOATING_MARGIN;
  const width = Math.min(
    Math.max(limits.minWidth, box.width),
    Math.max(limits.minWidth, viewport.width - margin * 2),
  );
  const height = Math.min(
    Math.max(limits.minHeight, box.height),
    Math.max(limits.minHeight, viewport.height - margin * 2),
  );
  return {
    width,
    height,
    x: Math.min(Math.max(margin, box.x), viewport.width - width - margin),
    y: Math.min(Math.max(margin, box.y), viewport.height - height - margin),
  };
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
