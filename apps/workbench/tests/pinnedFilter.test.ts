import { afterEach, describe, expect, it, vi } from "vitest";

import {
  PINNED_FILTER_STORAGE,
  loadPinnedFilter,
  normalizePinnedFilter,
  savePinnedFilter,
  subscribePinnedFilter,
} from "../src/panels/browse/pinnedFilter";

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

describe("pinned browse filter", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("normalizes to trimmed text with a length cap", () => {
    expect(normalizePinnedFilter("  deck:Cardiology  ")).toBe(
      "deck:Cardiology",
    );
    expect(normalizePinnedFilter(42)).toBe("");
    expect(normalizePinnedFilter(null)).toBe("");
    expect(normalizePinnedFilter("x".repeat(1_001))).toHaveLength(1_000);
  });

  it("is empty by default and round-trips through the profile key", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    expect(loadPinnedFilter()).toBe("");
    expect(loadPinnedFilter(null)).toBe("");

    savePinnedFilter("  deck:Cardiology  ");
    expect(storage.values.get(PINNED_FILTER_STORAGE)).toBe(
      JSON.stringify("deck:Cardiology"),
    );
    expect(loadPinnedFilter()).toBe("deck:Cardiology");
  });

  it("falls back to empty for malformed data and unavailable storage", () => {
    const storage = fakeStorage({ [PINNED_FILTER_STORAGE]: "{not json" });
    expect(loadPinnedFilter(storage as unknown as Storage)).toBe("");
    expect(loadPinnedFilter(null)).toBe("");

    vi.stubGlobal("localStorage", {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("blocked");
      },
    });
    expect(loadPinnedFilter()).toBe("");
    expect(savePinnedFilter("deck:X")).toBe("deck:X");
  });

  it("notifies subscribers on save", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    let calls = 0;
    const off = subscribePinnedFilter(() => {
      calls += 1;
    });
    savePinnedFilter("deck:X");
    expect(calls).toBe(1);
    off();
    savePinnedFilter("deck:Y");
    expect(calls).toBe(1);
  });
});
