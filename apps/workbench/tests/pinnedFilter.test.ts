import { afterEach, describe, expect, it, vi } from "vitest";

import {
  LEGACY_PINNED_FILTER_STORAGE,
  LEGACY_PINNED_SEARCH_STORAGE,
  PINNED_SEARCH_STORAGE,
  loadPinnedSearch,
  normalizePinnedSearch,
  savePinnedSearch,
  subscribePinnedSearch,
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

const EMPTY = { grammar: "", meaning: "", rsd: null };

describe("pinned browse search", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("normalizes grammar and meaning with a length cap", () => {
    expect(normalizePinnedSearch("  deck:Cardiology  ")).toEqual({
      grammar: "deck:Cardiology",
      meaning: "",
      rsd: null,
    });
    expect(
      normalizePinnedSearch({
        grammar: "  deck:Cardiology ",
        meaning: "  cardiac valve  ",
      }),
    ).toEqual({
      grammar: "deck:Cardiology",
      meaning: "cardiac valve",
      rsd: null,
    });
    expect(normalizePinnedSearch(42)).toEqual(EMPTY);
    expect(normalizePinnedSearch(null)).toEqual(EMPTY);
    expect(normalizePinnedSearch("x".repeat(1_001)).grammar).toHaveLength(
      1_000,
    );
  });

  it("is empty by default and round-trips through the profile key", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    expect(loadPinnedSearch()).toEqual(EMPTY);
    expect(loadPinnedSearch(null)).toEqual(EMPTY);

    savePinnedSearch({ grammar: "deck:Cardiology", meaning: "valve" });
    expect(storage.values.get(PINNED_SEARCH_STORAGE)).toBe(
      JSON.stringify({
        grammar: "deck:Cardiology",
        meaning: "valve",
        rsd: null,
      }),
    );
    expect(loadPinnedSearch()).toEqual({
      grammar: "deck:Cardiology",
      meaning: "valve",
      rsd: null,
    });
  });

  it("migrates the pre-v2 grammar-only pin", () => {
    const storage = fakeStorage({
      [LEGACY_PINNED_FILTER_STORAGE]: JSON.stringify("tag:geo"),
    });
    expect(loadPinnedSearch(storage as unknown as Storage)).toEqual({
      grammar: "tag:geo",
      meaning: "",
      rsd: null,
    });
  });

  it("migrates a pre-v3 pin with no RSD", () => {
    const storage = fakeStorage({
      [LEGACY_PINNED_SEARCH_STORAGE]: JSON.stringify({
        grammar: "tag:geo",
        meaning: "heart",
      }),
    });
    expect(loadPinnedSearch(storage as unknown as Storage)).toEqual({
      grammar: "tag:geo",
      meaning: "heart",
      rsd: null,
    });
  });

  it("round-trips an RSD condition", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    const saved = savePinnedSearch({
      grammar: "tag:geo",
      meaning: "",
      rsd: {
        targetDate: "2026-12-01",
        min: 0.4,
        max: 0.9,
        mode: "exclude",
      },
    });
    expect(saved.rsd).toEqual({
      targetDate: "2026-12-01",
      min: 0.4,
      max: 0.9,
      mode: "exclude",
    });
    expect(loadPinnedSearch()?.rsd).toEqual(saved.rsd);
  });

  it("falls back to empty for malformed data and unavailable storage", () => {
    const storage = fakeStorage({ [PINNED_SEARCH_STORAGE]: "{not json" });
    expect(loadPinnedSearch(storage as unknown as Storage)).toEqual(EMPTY);
    expect(loadPinnedSearch(null)).toEqual(EMPTY);

    vi.stubGlobal("localStorage", {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("blocked");
      },
    });
    expect(loadPinnedSearch()).toEqual(EMPTY);
    expect(savePinnedSearch({ grammar: "deck:X", meaning: "" })).toEqual({
      grammar: "deck:X",
      meaning: "",
      rsd: null,
    });
  });

  it("notifies subscribers on save", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    let calls = 0;
    const off = subscribePinnedSearch(() => {
      calls += 1;
    });
    savePinnedSearch({ grammar: "deck:X", meaning: "" });
    expect(calls).toBe(1);
    off();
    savePinnedSearch({ grammar: "deck:Y", meaning: "" });
    expect(calls).toBe(1);
  });
});
