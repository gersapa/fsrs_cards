import { describe, expect, it } from "vitest";

import {
  FIT_VIEW,
  MAX_ZOOM,
  MIN_ZOOM,
  clampPan,
  clampView,
  clampZoom,
  fitSize,
  normalizeWheelDelta,
  panBy,
  pinchTransform,
  renderedSize,
  stepZoom,
  toggleZoomAtPoint,
  wheelZoomFactor,
  zoomAtPoint,
  type ImageView,
} from "../src/media/imageZoom";

const VIEWPORT = { width: 800, height: 600 };
const FIT = { width: 400, height: 300 };

function view(zoom: number, panX = 0, panY = 0): ImageView {
  return { zoom, panX, panY };
}

describe("image zoom model", () => {
  it("fits without upscaling and preserves aspect", () => {
    expect(fitSize({ width: 400, height: 300 }, VIEWPORT)).toEqual(FIT);
    expect(fitSize({ width: 1600, height: 1200 }, VIEWPORT)).toEqual({
      width: 800,
      height: 600,
    });
    expect(fitSize({ width: 1200, height: 1600 }, { width: 800, height: 600 })).toEqual(
      { width: 450, height: 600 },
    );
    expect(fitSize({ width: 0, height: 300 }, VIEWPORT)).toEqual({
      width: 0,
      height: 0,
    });
    expect(fitSize(FIT, { width: 0, height: 0 })).toEqual({
      width: 0,
      height: 0,
    });
  });

  it("clamps zoom to the supported range", () => {
    expect(clampZoom(0)).toBe(MIN_ZOOM);
    expect(clampZoom(9)).toBe(MAX_ZOOM);
    expect(clampZoom(Number.NaN)).toBe(MIN_ZOOM);
    expect(clampZoom(2.5)).toBe(2.5);
  });

  it("clamps pan to the rendered image edges", () => {
    const rendered = renderedSize(FIT, 4);
    expect(rendered).toEqual({ width: 1600, height: 1200 });
    expect(
      clampPan({ x: 1000, y: -1000 }, rendered, VIEWPORT),
    ).toEqual({ x: 400, y: -300 });
    expect(
      clampPan({ x: 50, y: 50 }, { width: 400, height: 300 }, VIEWPORT),
    ).toEqual({ x: 0, y: 0 });
    expect(
      clampPan(
        { x: 0, y: 50 },
        { width: 1600, height: 300 },
        VIEWPORT,
      ),
    ).toEqual({ x: 0, y: 0 });
  });

  it("keeps fit views centered and clamps zoomed views", () => {
    expect(clampView(view(1, 50, 50), FIT, VIEWPORT)).toEqual(FIT_VIEW);
    expect(clampView(view(4, 999, -999), FIT, VIEWPORT)).toEqual(view(4, 400, -300));
    expect(clampView(view(0, 0, 0), FIT, VIEWPORT)).toEqual(FIT_VIEW);
  });

  it("zooms about the pointer while keeping the point fixed", () => {
    const zoomed = zoomAtPoint(FIT_VIEW, 4, { x: 450, y: 300 }, VIEWPORT, FIT);
    expect(zoomed.zoom).toBe(4);
    expect(zoomed.panX).toBe(-150);
    expect(zoomed.panY).toBe(0);

    expect(
      zoomAtPoint(FIT_VIEW, 2, { x: 400, y: 300 }, VIEWPORT, FIT),
    ).toEqual(view(2));

    expect(
      zoomAtPoint(view(4, -150, 0), 1, { x: 450, y: 300 }, VIEWPORT, FIT),
    ).toEqual(FIT_VIEW);
  });

  it("applies a pinch ratio and midpoint translation", () => {
    const doubled = pinchTransform(
      { view: FIT_VIEW, center: { x: 400, y: 300 }, distance: 100 },
      { x: 400, y: 300 },
      200,
      VIEWPORT,
      FIT,
    );
    expect(doubled).toEqual(view(2));

    const moved = pinchTransform(
      { view: FIT_VIEW, center: { x: 400, y: 300 }, distance: 100 },
      { x: 420, y: 300 },
      400,
      VIEWPORT,
      FIT,
    );
    expect(moved.zoom).toBe(4);
    expect(moved.panX).toBe(20);

    const capped = pinchTransform(
      { view: view(4), center: { x: 400, y: 300 }, distance: 100 },
      { x: 400, y: 300 },
      300,
      VIEWPORT,
      FIT,
    );
    expect(capped.zoom).toBe(MAX_ZOOM);

    const unchanged = pinchTransform(
      { view: FIT_VIEW, center: { x: 400, y: 300 }, distance: 0 },
      { x: 400, y: 300 },
      200,
      VIEWPORT,
      FIT,
    );
    expect(unchanged).toEqual(FIT_VIEW);
  });

  it("normalizes wheel deltas by mode", () => {
    expect(normalizeWheelDelta(10, 0, 600)).toBe(10);
    expect(normalizeWheelDelta(10, 1, 600)).toBe(160);
    expect(normalizeWheelDelta(2, 2, 600)).toBe(1200);
  });

  it("builds a capped multiplicative wheel factor", () => {
    expect(wheelZoomFactor(-200, 0, 600)).toBeCloseTo(Math.exp(0.5), 5);
    expect(wheelZoomFactor(200, 0, 600)).toBeCloseTo(Math.exp(-0.5), 5);
    expect(wheelZoomFactor(-1000, 0, 600)).toBeCloseTo(Math.exp(0.6), 5);
    expect(wheelZoomFactor(-100, 0, 600)).toBeGreaterThan(1);
    expect(wheelZoomFactor(100, 0, 600)).toBeLessThan(1);
  });

  it("pans by a pointer-like delta and clamps", () => {
    expect(panBy(view(4), 50, -50, VIEWPORT, FIT)).toEqual(view(4, 50, -50));
    expect(panBy(view(4), 1000, -1000, VIEWPORT, FIT)).toEqual(
      view(4, 400, -300),
    );
    expect(panBy(FIT_VIEW, 50, 50, VIEWPORT, FIT)).toEqual(FIT_VIEW);
  });

  it("steps about the center and resets at fit", () => {
    const stepped = stepZoom(FIT_VIEW, 1, VIEWPORT, FIT);
    expect(stepped.zoom).toBeCloseTo(1.25, 5);
    expect(stepped.panX).toBe(0);
    expect(stepped.panY).toBe(0);
    expect(stepZoom(FIT_VIEW, -1, VIEWPORT, FIT)).toEqual(FIT_VIEW);
    expect(stepZoom(view(7.5), 1, VIEWPORT, FIT).zoom).toBe(MAX_ZOOM);
  });

  it("toggles between fit and 2x at the pointer", () => {
    const doubled = toggleZoomAtPoint(FIT_VIEW, { x: 450, y: 300 }, VIEWPORT, FIT);
    expect(doubled.zoom).toBe(2);
    expect(toggleZoomAtPoint(view(4, 100, 50), { x: 450, y: 300 }, VIEWPORT, FIT)).toEqual(
      FIT_VIEW,
    );
  });
});
