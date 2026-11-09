import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_SEARCH_SPLIT,
  MAX_SEARCH_SPLIT,
  MIN_SEARCH_SPLIT,
  SEARCH_SPLIT_STORAGE,
  clampSearchSplit,
  loadSearchSplit,
  normalizeSearchSplit,
  saveSearchSplit,
} from "../src/panels/browse/searchSplit";

function fakeStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    values,
  };
}

describe("Browse search field split", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to an even split and clamps to the usable range", () => {
    expect(clampSearchSplit(0.5)).toBe(0.5);
    expect(clampSearchSplit(0.1)).toBe(MIN_SEARCH_SPLIT);
    expect(clampSearchSplit(0.9)).toBe(MAX_SEARCH_SPLIT);
    expect(clampSearchSplit(Number.NaN)).toBe(DEFAULT_SEARCH_SPLIT);
    expect(normalizeSearchSplit(0.42)).toBe(0.42);
    expect(normalizeSearchSplit("0.4")).toBe(DEFAULT_SEARCH_SPLIT);
    expect(normalizeSearchSplit(null)).toBe(DEFAULT_SEARCH_SPLIT);
  });

  it("is even by default and round-trips through the profile key", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    expect(loadSearchSplit()).toBe(DEFAULT_SEARCH_SPLIT);
    expect(loadSearchSplit(null)).toBe(DEFAULT_SEARCH_SPLIT);

    saveSearchSplit(0.62);
    expect(storage.values.get(SEARCH_SPLIT_STORAGE)).toBe(
      JSON.stringify(0.62),
    );
    expect(loadSearchSplit()).toBe(0.62);
  });

  it("falls back to even for malformed data and unavailable storage", () => {
    const storage = fakeStorage({ [SEARCH_SPLIT_STORAGE]: "{not json" });
    expect(loadSearchSplit(storage as unknown as Storage)).toBe(
      DEFAULT_SEARCH_SPLIT,
    );
    expect(loadSearchSplit(null)).toBe(DEFAULT_SEARCH_SPLIT);

    vi.stubGlobal("localStorage", {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("blocked");
      },
    });
    expect(loadSearchSplit()).toBe(DEFAULT_SEARCH_SPLIT);
    expect(saveSearchSplit(0.58)).toBe(0.58);
  });
});
