import { describe, expect, it } from "vitest";

import {
  clampFloatingBox,
  initialFloatingBox,
  moveFloatingBox,
  readRememberedSize,
  resizeFloatingBox,
  saveRememberedSize,
  type FloatingLimits,
} from "../src/shell/floatingWindowGeometry";

const limits: FloatingLimits = { minWidth: 420, minHeight: 320 };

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
