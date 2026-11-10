import { describe, expect, it } from "vitest";

import { runWithConcurrency, thumbnailSize } from "../src/media/thumbnailMath";

describe("thumbnail math", () => {
  it("fits an image inside the box without enlarging it", () => {
    expect(thumbnailSize(640, 480, 192)).toEqual({ width: 192, height: 144 });
    expect(thumbnailSize(480, 640, 192)).toEqual({ width: 144, height: 192 });
    expect(thumbnailSize(10, 10, 192)).toEqual({ width: 10, height: 10 });
  });

  it("handles invalid dimensions", () => {
    expect(thumbnailSize(0, 0, 100)).toEqual({ width: 100, height: 100 });
    expect(thumbnailSize(-1, 4, 100)).toEqual({ width: 100, height: 100 });
  });

  it("limits concurrency and preserves result order", async () => {
    let active = 0;
    let peak = 0;
    const tasks = Array.from({ length: 8 }, (_, index) => async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      return index;
    });

    const results = await runWithConcurrency(tasks, 3);

    expect(results).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(peak).toBeLessThanOrEqual(3);
  });
});
