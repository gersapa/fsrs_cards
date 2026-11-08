import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_FILTER_WIDTH,
  MAX_FILTER_WIDTH,
  MIN_FILTER_WIDTH,
  clampFilterWidth,
  loadFilterWidth,
  saveFilterWidth,
} from "../src/panels/browse/filterPane";

function fakeStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    get length() {
      return values.size;
    },
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    removeItem(key: string) {
      values.delete(key);
    },
    clear() {
      values.clear();
    },
    key(index: number) {
      return [...values.keys()][index] ?? null;
    },
    values,
  };
}

describe("browse filter pane width", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses the original pane width when nothing is stored", () => {
    expect(loadFilterWidth(fakeStorage())).toBe(DEFAULT_FILTER_WIDTH);
    expect(DEFAULT_FILTER_WIDTH).toBe(230);
  });

  it("round-trips a chosen width", () => {
    const storage = fakeStorage();
    expect(saveFilterWidth(312.4, storage)).toBe(312);
    expect(storage.values.get("fsrs-cards.browse.filter-width.v1")).toBe("312");
    expect(loadFilterWidth(storage)).toBe(312);
  });

  it("clamps to the pane range", () => {
    expect(clampFilterWidth(10)).toBe(MIN_FILTER_WIDTH);
    expect(clampFilterWidth(9000)).toBe(MAX_FILTER_WIDTH);
    expect(clampFilterWidth(Number.NaN)).toBe(DEFAULT_FILTER_WIDTH);
    expect(clampFilterWidth(300, 280)).toBe(280);
    expect(clampFilterWidth(300, 50)).toBe(MIN_FILTER_WIDTH);
  });

  it("falls back for missing or malformed storage", () => {
    expect(
      loadFilterWidth(
        fakeStorage({ "fsrs-cards.browse.filter-width.v1": "" }),
      ),
    ).toBe(DEFAULT_FILTER_WIDTH);
    expect(
      loadFilterWidth(
        fakeStorage({ "fsrs-cards.browse.filter-width.v1": "wide" }),
      ),
    ).toBe(DEFAULT_FILTER_WIDTH);
    expect(
      loadFilterWidth(
        fakeStorage({ "fsrs-cards.browse.filter-width.v1": "9999" }),
      ),
    ).toBe(MAX_FILTER_WIDTH);
  });

  it("keeps the choice when storage is unavailable", () => {
    vi.stubGlobal("localStorage", {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("blocked");
      },
    });
    expect(loadFilterWidth()).toBe(DEFAULT_FILTER_WIDTH);
    expect(saveFilterWidth(320)).toBe(320);
  });
});
