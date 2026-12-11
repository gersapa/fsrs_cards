import { describe, expect, it } from "vitest";

import {
  anchoredFloatingBox,
  clampFloatingBox,
  initialFloatingBox,
  maxFloatingSize,
  moveFloatingBox,
  readRememberedBox,
  readRememberedSize,
  resizeFloatingBox,
  saveRememberedBox,
  saveRememberedSize,
  type FloatingLimits,
} from "../src/shell/floatingWindowGeometry";

const limits: FloatingLimits = { minWidth: 420, minHeight: 320 };
const previewLimits: FloatingLimits = {
  ...limits,
  maxWidthFraction: 0.8,
  maxHeightFraction: 0.8,
};

describe("floating window geometry", () => {
  it("centers the preferred size in the viewport", () => {
    const box = initialFloatingBox(
      { width: 1400, height: 900 },
      { width: 820, height: 660 },
      limits,
    );
    expect(box).toEqual({ x: 290, y: 120, width: 820, height: 660 });
  });

  it("caps the preferred size on a small viewport", () => {
    const box = initialFloatingBox(
      { width: 700, height: 600 },
      { width: 820, height: 660 },
      limits,
    );
    expect(box.width).toBe(580);
    expect(box.height).toBe(460);
  });

  it("never shrinks below the minimum size", () => {
    const box = initialFloatingBox(
      { width: 480, height: 360 },
      { width: 820, height: 660 },
      limits,
    );
    expect(box.width).toBe(420);
    expect(box.height).toBe(320);
  });

  it("keeps a dragged window inside the margin on every edge", () => {
    const start = { x: 100, y: 100, width: 500, height: 400 };
    const viewport = { width: 1200, height: 800 };

    expect(moveFloatingBox(start, -500, -500, viewport, limits)).toMatchObject({
      x: 8,
      y: 8,
    });
    expect(moveFloatingBox(start, 2000, 2000, viewport, limits)).toMatchObject({
      x: 692,
      y: 392,
    });
  });

  it("clamps resize at both the minimum and the viewport edge", () => {
    const start = { x: 100, y: 100, width: 500, height: 400 };
    const viewport = { width: 1200, height: 800 };

    expect(resizeFloatingBox(start, -900, -900, viewport, limits)).toMatchObject(
      { width: 420, height: 320 },
    );
    expect(resizeFloatingBox(start, 5000, 5000, viewport, limits)).toMatchObject(
      { width: 1184, height: 784 },
    );
  });

  it("clamps a box that is already outside the viewport", () => {
    expect(
      clampFloatingBox(
        { x: -50, y: 900, width: 2000, height: 2000 },
        { width: 1200, height: 800 },
        limits,
      ),
    ).toEqual({ x: 8, y: 8, width: 1184, height: 784 });
  });
});

describe("bottom-anchored floating window", () => {
  const historyLimits: FloatingLimits = {
    minWidth: 480,
    minHeight: 360,
    maxWidthFraction: 0.95,
    maxHeightFraction: 0.85,
  };

  it("sits 20px above the anchor's bottom edge, centred on it", () => {
    const box = anchoredFloatingBox(
      { width: 1400, height: 900 },
      { width: 992, height: 680 },
      historyLimits,
      { left: 200, top: 40, width: 1000, height: 840, bottom: 880 },
    );
    expect(box).toEqual({ x: 204, y: 180, width: 992, height: 680 });
  });

  it("uses the viewport bottom when no anchor is supplied", () => {
    const box = anchoredFloatingBox(
      { width: 1200, height: 800 },
      { width: 992, height: 680 },
      historyLimits,
      null,
    );
    expect(box).toEqual({ x: 104, y: 100, width: 992, height: 680 });
  });

  it("clamps an anchor that runs past the viewport edge", () => {
    const box = anchoredFloatingBox(
      { width: 1200, height: 800 },
      { width: 992, height: 680 },
      historyLimits,
      { left: 900, top: 700, width: 600, height: 500, bottom: 1200 },
    );
    expect(box).toEqual({ x: 200, y: 112, width: 992, height: 680 });
  });
});

describe("fractional maximum size", () => {
  it("reports the smaller of the viewport and the fraction", () => {
    expect(maxFloatingSize({ width: 1200, height: 800 }, previewLimits)).toEqual(
      { width: 960, height: 640 },
    );
  });

  it("opens at 80% of a large viewport, centered", () => {
    expect(
      initialFloatingBox(
        { width: 1400, height: 900 },
        { width: 1120, height: 720 },
        previewLimits,
      ),
    ).toEqual({ x: 140, y: 90, width: 1120, height: 720 });
  });

  it("lets the 80% cap win over the minimum on a tiny viewport", () => {
    expect(
      initialFloatingBox(
        { width: 480, height: 360 },
        { width: 820, height: 660 },
        previewLimits,
      ),
    ).toEqual({ x: 48, y: 36, width: 384, height: 288 });
  });

  it("stops a resize at 80%", () => {
    expect(
      resizeFloatingBox(
        { x: 100, y: 100, width: 500, height: 400 },
        5000,
        5000,
        { width: 1200, height: 800 },
        previewLimits,
      ),
    ).toMatchObject({ width: 960, height: 640 });
  });

  it("clamps an oversized remembered box into the 80% bounds", () => {
    expect(
      clampFloatingBox(
        { x: -50, y: 900, width: 2000, height: 2000 },
        { width: 1200, height: 800 },
        previewLimits,
      ),
    ).toEqual({ x: 8, y: 152, width: 960, height: 640 });
  });

  it("keeps a moved window inside the fractional width", () => {
    expect(
      moveFloatingBox(
        { x: 100, y: 100, width: 960, height: 640 },
        5000,
        5000,
        { width: 1200, height: 800 },
        previewLimits,
      ),
    ).toMatchObject({ x: 232, y: 152 });
  });
});

describe("remembered floating window size", () => {
  class MemoryStorage implements Storage {
    private values = new Map<string, string>();
    get length() {
      return this.values.size;
    }
    clear() {
      this.values.clear();
    }
    getItem(key: string) {
      return this.values.get(key) ?? null;
    }
    key(index: number) {
      return [...this.values.keys()][index] ?? null;
    }
    removeItem(key: string) {
      this.values.delete(key);
    }
    setItem(key: string, value: string) {
      this.values.set(key, value);
    }
  }

  function rememberedWindow(storage: Storage) {
    return { localStorage: storage } as Pick<Window, "localStorage">;
  }

  it("round-trips a valid size", () => {
    const storage = new MemoryStorage();
    const win = rememberedWindow(storage);
    saveRememberedSize(win, "size", { width: 600.4, height: 500.6 });
    expect(readRememberedSize(win, "size")).toEqual({
      width: 600,
      height: 501,
    });
  });

  it("ignores missing or malformed values", () => {
    const storage = new MemoryStorage();
    const win = rememberedWindow(storage);
    expect(readRememberedSize(win, "size")).toBeNull();
    storage.setItem("size", "not json");
    expect(readRememberedSize(win, "size")).toBeNull();
    storage.setItem("size", JSON.stringify({ width: -1, height: 400 }));
    expect(readRememberedSize(win, "size")).toBeNull();
  });

  it("clamps a remembered size below the minimum", () => {
    const box = initialFloatingBox(
      { width: 1400, height: 900 },
      { width: 200, height: 100 },
      limits,
    );
    expect(box.width).toBe(420);
    expect(box.height).toBe(320);
  });
});

describe("remembered floating window box", () => {
  class MemoryStorage implements Storage {
    private values = new Map<string, string>();
    get length() {
      return this.values.size;
    }
    clear() {
      this.values.clear();
    }
    getItem(key: string) {
      return this.values.get(key) ?? null;
    }
    key(index: number) {
      return [...this.values.keys()][index] ?? null;
    }
    removeItem(key: string) {
      this.values.delete(key);
    }
    setItem(key: string, value: string) {
      this.values.set(key, value);
    }
  }

  it("round-trips position and size with integer rounding", () => {
    const storage = new MemoryStorage();
    saveRememberedBox(storage, "box", {
      x: 10.4,
      y: 20.6,
      width: 600.4,
      height: 500.6,
    });
    expect(readRememberedBox(storage, "box")).toEqual({
      x: 10,
      y: 21,
      width: 600,
      height: 501,
    });
  });

  it("ignores missing, malformed, and non-positive values", () => {
    const storage = new MemoryStorage();
    expect(readRememberedBox(storage, "box")).toBeNull();
    expect(readRememberedBox(null, "box")).toBeNull();
    storage.setItem("box", "not json");
    expect(readRememberedBox(storage, "box")).toBeNull();
    storage.setItem("box", JSON.stringify({ x: 1, y: 2, width: 0, height: 10 }));
    expect(readRememberedBox(storage, "box")).toBeNull();
    storage.setItem(
      "box",
      JSON.stringify({ x: Number.NaN, y: 2, width: 10, height: 10 }),
    );
    expect(readRememberedBox(storage, "box")).toBeNull();
  });

  it("keeps a saved box on-screen after a smaller viewport restore", () => {
    expect(
      clampFloatingBox(
        { x: 900, y: 700, width: 800, height: 600 },
        { width: 1000, height: 700 },
        previewLimits,
      ),
    ).toEqual({ x: 192, y: 132, width: 800, height: 560 });
  });
});
