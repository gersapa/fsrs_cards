import { afterEach, describe, expect, it } from "vitest";

import {
  claimHoverPreviewOwner,
  createHoverPreviewOwner,
  isHoverPreviewOwner,
  releaseHoverPreviewOwner,
  subscribeHoverPreviewOwner,
  type HoverPreviewOwner,
} from "../src/shell/hoverPreviewOwner";

const created: HoverPreviewOwner[] = [];

function owner(): HoverPreviewOwner {
  const value = createHoverPreviewOwner();
  created.push(value);
  return value;
}

afterEach(() => {
  for (const value of created.splice(0)) {
    releaseHoverPreviewOwner(value);
  }
});

describe("hoverPreviewOwner", () => {
  it("notifies every listener when a new owner claims the preview", () => {
    const a = owner();
    const b = owner();
    const seen: Array<HoverPreviewOwner | null> = [];
    const unsubscribe = subscribeHoverPreviewOwner((value) => seen.push(value));

    claimHoverPreviewOwner(a);
    claimHoverPreviewOwner(b);

    expect(seen).toEqual([a, b]);
    unsubscribe();
  });

  it("ignores a stale release from a previous owner", () => {
    const a = owner();
    const b = owner();
    const seen: Array<HoverPreviewOwner | null> = [];
    const unsubscribe = subscribeHoverPreviewOwner((value) => seen.push(value));

    claimHoverPreviewOwner(a);
    claimHoverPreviewOwner(b);
    releaseHoverPreviewOwner(a);

    expect(seen).toEqual([a, b]);
    // b still holds the slot, so releasing b is the one that notifies.
    releaseHoverPreviewOwner(b);
    expect(seen).toEqual([a, b, null]);
    unsubscribe();
  });

  it("releases the current owner and allows a new claim", () => {
    const a = owner();
    const seen: Array<HoverPreviewOwner | null> = [];
    const unsubscribe = subscribeHoverPreviewOwner((value) => seen.push(value));

    claimHoverPreviewOwner(a);
    releaseHoverPreviewOwner(a);
    claimHoverPreviewOwner(a);

    expect(seen).toEqual([a, null, a]);
    unsubscribe();
  });

  it("does not notify after unsubscribing", () => {
    const a = owner();
    const seen: Array<HoverPreviewOwner | null> = [];
    const unsubscribe = subscribeHoverPreviewOwner((value) => seen.push(value));

    unsubscribe();
    claimHoverPreviewOwner(a);
    releaseHoverPreviewOwner(a);

    expect(seen).toEqual([]);
  });

  it("reports whether an owner currently holds the slot", () => {
    const a = owner();
    const b = owner();

    expect(isHoverPreviewOwner(a)).toBe(false);
    claimHoverPreviewOwner(a);
    expect(isHoverPreviewOwner(a)).toBe(true);
    expect(isHoverPreviewOwner(b)).toBe(false);

    claimHoverPreviewOwner(b);
    expect(isHoverPreviewOwner(a)).toBe(false);
    expect(isHoverPreviewOwner(b)).toBe(true);

    releaseHoverPreviewOwner(b);
    expect(isHoverPreviewOwner(b)).toBe(false);
  });
});
