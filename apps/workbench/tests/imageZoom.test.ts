import { describe, expect, it } from "vitest";

import {
  FIT_VIEW,
  MAX_CYCLE_ZOOM,
  MAX_FIT_MULTIPLIER,
  MIN_NATURAL_ZOOM,
  clampPan,
  clampView,
  clampZoom,
  cycleZoomAtPoint,
  fitScale,
  fitSize,
  fitView,
  normalizeWheelDelta,
  panBy,
  pinchTransform,
  renderedSize,
  stepZoom,
  wheelZoomFactor,
  zoomAtPoint,
  zoomBounds,
  type ImageView,
} from "../src/media/imageZoom";

const VIEWPORT = { width: 800, height: 600 };
const SMALL = { width: 400, height: 300 };
const LARGE = { width: 1600, height: 1200 };
const HUGE = { width: 10000, height: 10000 };

function view(zoom: number, panX = 0, panY = 0): ImageView {
  return { zoom, panX, panY };
}

describe("image zoom model", () => {
  it("fits to contain in both directions, upscaling small images", () => {
    expect(fitScale(SMALL, VIEWPORT)).toBe(2);
    expect(fitSize(SMALL, VIEWPORT)).toEqual({ width: 800, height: 600 });
    expect(fitView(SMALL, VIEWPORT)).toEqual(view(2));

    expect(fitScale(LARGE, VIEWPORT)).toBe(0.5);
    expect(fitSize(LARGE, VIEWPORT)).toEqual({ width: 800, height: 600 });

    expect(fitSize({ width: 1200, height: 1600 }, VIEWPORT)).toEqual({
      width: 450,
      height: 600,
    });

    expect(fitScale({ width: 0, height: 300 }, VIEWPORT)).toBe(0);
    expect(fitSize({ width: 0, height: 300 }, VIEWPORT)).toEqual({
      width: 0,
      height: 0,
    });
    expect(fitSize(LARGE, { width: 0, height: 0 })).toEqual({
      width: 0,
      height: 0,
    });
    expect(fitView(LARGE, { width: 0, height: 0 })).toEqual(FIT_VIEW);
  });

  it("computes zoom bounds from fit, with a 100% floor and 200% cycle reach", () => {
    expect(zoomBounds(SMALL, VIEWPORT)).toEqual({
      min: MIN_NATURAL_ZOOM,
      max: 2 * MAX_FIT_MULTIPLIER,
    });
    expect(zoomBounds(LARGE, VIEWPORT)).toEqual({
      min: 0.5,
      max: 0.5 * MAX_FIT_MULTIPLIER,
    });
    expect(zoomBounds(HUGE, VIEWPORT)).toEqual({
      min: 0.06,
      max: MAX_CYCLE_ZOOM,
    });
    expect(zoomBounds(SMALL, { width: 0, height: 0 })).toBeNull();
  });

  it("clamps zoom to the supported range", () => {
    expect(clampZoom(0, LARGE, VIEWPORT)).toBe(0.5);
    expect(clampZoom(999, LARGE, VIEWPORT)).toBe(0.5 * MAX_FIT_MULTIPLIER);
    expect(clampZoom(Number.NaN, LARGE, VIEWPORT)).toBe(0.5);
    expect(clampZoom(1.5, LARGE, VIEWPORT)).toBe(1.5);
    // A small image's fit is above 100%, but 100% remains reachable.
    expect(clampZoom(0.5, SMALL, VIEWPORT)).toBe(1);
  });

  it("clamps pan to the rendered image edges", () => {
    const rendered = renderedSize(SMALL, 4);
    expect(rendered).toEqual({ width: 1600, height: 1200 });
    expect(
      clampPan({ x: 1000, y: -1000 }, rendered, VIEWPORT),
    ).toEqual({ x: 400, y: -300 });
    expect(
      clampPan({ x: 50, y: 50 }, { width: 400, height: 300 }, VIEWPORT),
    ).toEqual({ x: 0, y: 0 });
    expect(
      clampPan({ x: 0, y: 50 }, { width: 1600, height: 300 }, VIEWPORT),
    ).toEqual({ x: 0, y: 0 });
  });

  it("keeps views that fit the viewport centered and clamps zoomed ones", () => {
    expect(clampView(view(2, 50, 50), SMALL, VIEWPORT)).toEqual(view(2));
    expect(clampView(view(4, 999, -999), SMALL, VIEWPORT)).toEqual(
      view(4, 400, -300),
    );
    expect(clampView(view(0, 0, 0), SMALL, VIEWPORT)).toEqual(view(1));
    expect(clampView(view(0.5, 50, 50), LARGE, VIEWPORT)).toEqual(view(0.5));
  });

  it("zooms about the pointer while keeping the point fixed", () => {
    const zoomed = zoomAtPoint(
      fitView(SMALL, VIEWPORT),
      4,
      { x: 450, y: 300 },
      VIEWPORT,
      SMALL,
    );
    expect(zoomed.zoom).toBe(4);
    expect(zoomed.panX).toBe(-50);
    expect(zoomed.panY).toBe(0);

    expect(
      zoomAtPoint(fitView(SMALL, VIEWPORT), 4, { x: 400, y: 300 }, VIEWPORT, SMALL),
    ).toEqual(view(4));

    expect(
      zoomAtPoint(view(4, -50, 0), 2, { x: 450, y: 300 }, VIEWPORT, SMALL),
    ).toEqual(view(2));

    // Real 100% is below an upscaled fit and still clamps to the center when
    // the natural image is smaller than the viewport.
    expect(
      zoomAtPoint(fitView(SMALL, VIEWPORT), 1, { x: 450, y: 300 }, VIEWPORT, SMALL),
    ).toEqual(view(1));
  });

  it("applies a pinch ratio and midpoint translation", () => {
    const fitted = fitView(SMALL, VIEWPORT);
    const doubled = pinchTransform(
      { view: fitted, center: { x: 400, y: 300 }, distance: 100 },
      { x: 400, y: 300 },
      200,
      VIEWPORT,
      SMALL,
    );
    expect(doubled).toEqual(view(4));

    const moved = pinchTransform(
      { view: fitted, center: { x: 400, y: 300 }, distance: 100 },
      { x: 420, y: 300 },
      400,
      VIEWPORT,
      SMALL,
    );
    expect(moved.zoom).toBe(8);
    expect(moved.panX).toBe(20);

    const capped = pinchTransform(
      { view: view(8), center: { x: 400, y: 300 }, distance: 100 },
      { x: 400, y: 300 },
      300,
      VIEWPORT,
      SMALL,
    );
    expect(capped.zoom).toBe(2 * MAX_FIT_MULTIPLIER);

    const unchanged = pinchTransform(
      { view: fitted, center: { x: 400, y: 300 }, distance: 0 },
      { x: 400, y: 300 },
      200,
      VIEWPORT,
      SMALL,
    );
    expect(unchanged).toEqual(fitted);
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
    expect(panBy(view(4), 50, -50, VIEWPORT, SMALL)).toEqual(
      view(4, 50, -50),
    );
    expect(panBy(view(4), 1000, -1000, VIEWPORT, SMALL)).toEqual(
      view(4, 400, -300),
    );
    expect(panBy(view(2), 50, 50, VIEWPORT, SMALL)).toEqual(view(2));
  });

  it("steps about the center, down to the lower bound", () => {
    const stepped = stepZoom(fitView(SMALL, VIEWPORT), 1, VIEWPORT, SMALL);
    expect(stepped.zoom).toBeCloseTo(2.5, 5);
    expect(stepped.panX).toBe(0);
    expect(stepped.panY).toBe(0);
    // Stepping out of an upscaled fit can reach 100%, but not below it.
    expect(stepZoom(fitView(SMALL, VIEWPORT), -1, VIEWPORT, SMALL).zoom).toBeCloseTo(
      1.6,
      5,
    );
    expect(stepZoom(view(1), -1, VIEWPORT, SMALL).zoom).toBe(1);
    // For a large image, fit itself is the floor.
    expect(stepZoom(fitView(LARGE, VIEWPORT), -1, VIEWPORT, LARGE)).toEqual(
      fitView(LARGE, VIEWPORT),
    );
    expect(stepZoom(view(7.5), 1, VIEWPORT, LARGE).zoom).toBe(
      0.5 * MAX_FIT_MULTIPLIER,
    );
  });

  it("cycles fit → 100% → 150% → 200% → fit at the pointer", () => {
    const fitted = fitView(LARGE, VIEWPORT);
    expect(fitted).toEqual(view(0.5));
    const first = cycleZoomAtPoint(
      fitted,
      { x: 450, y: 300 },
      VIEWPORT,
      LARGE,
    );
    expect(first).toEqual(view(1, -50, 0));
    const second = cycleZoomAtPoint(
      first,
      { x: 450, y: 300 },
      VIEWPORT,
      LARGE,
    );
    expect(second).toEqual(view(1.5, -100, 0));
    const third = cycleZoomAtPoint(
      second,
      { x: 450, y: 300 },
      VIEWPORT,
      LARGE,
    );
    expect(third).toEqual(view(2, -150, 0));
    expect(
      cycleZoomAtPoint(third, { x: 450, y: 300 }, VIEWPORT, LARGE),
    ).toEqual(fitted);
  });

  it("cycles through real 100/150/200% when fit upscales above 200%", () => {
    const tiny = { width: 300, height: 250 };
    const fitted = fitView(tiny, VIEWPORT);
    expect(fitted.zoom).toBeCloseTo(2.4, 5);
    const at100 = cycleZoomAtPoint(
      fitted,
      { x: 400, y: 300 },
      VIEWPORT,
      tiny,
    );
    expect(at100).toEqual(view(1));
    const at150 = cycleZoomAtPoint(
      at100,
      { x: 400, y: 300 },
      VIEWPORT,
      tiny,
    );
    expect(at150).toEqual(view(1.5));
    const at200 = cycleZoomAtPoint(
      at150,
      { x: 400, y: 300 },
      VIEWPORT,
      tiny,
    );
    expect(at200).toEqual(view(2));
    expect(
      cycleZoomAtPoint(at200, { x: 400, y: 300 }, VIEWPORT, tiny).zoom,
    ).toBeCloseTo(2.4, 5);
  });

  it("skips a natural-scale stop that duplicates the fit scale", () => {
    const exact = { width: 800, height: 600 };
    const fitted = fitView(exact, VIEWPORT);
    expect(fitted).toEqual(view(1));
    const at150 = cycleZoomAtPoint(
      fitted,
      { x: 400, y: 300 },
      VIEWPORT,
      exact,
    );
    expect(at150).toEqual(view(1.5));
    const at200 = cycleZoomAtPoint(
      at150,
      { x: 400, y: 300 },
      VIEWPORT,
      exact,
    );
    expect(at200).toEqual(view(2));
    expect(
      cycleZoomAtPoint(at200, { x: 400, y: 300 }, VIEWPORT, exact),
    ).toEqual(fitted);
  });

  it("moves from an arbitrary manual zoom to the next larger stop", () => {
    expect(
      cycleZoomAtPoint(view(1.2), { x: 400, y: 300 }, VIEWPORT, LARGE),
    ).toEqual(view(1.5));
    expect(
      cycleZoomAtPoint(view(3), { x: 400, y: 300 }, VIEWPORT, LARGE),
    ).toEqual(view(0.5));
  });
});
