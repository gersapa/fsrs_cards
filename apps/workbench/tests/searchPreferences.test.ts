import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_SEARCH_PREFS,
  SEARCH_PREFERENCES_STORAGE,
  loadSearchPrefs,
  normalizeSearchPrefs,
  saveSearchPrefs,
  subscribeSearchPrefs,
} from "../src/shell/searchPreferences";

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

describe("search preferences", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to 40 notes, no threshold, 100 cards, 100 per batch, and auto indexing on", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(loadSearchPrefs()).toEqual(DEFAULT_SEARCH_PREFS);
    expect(DEFAULT_SEARCH_PREFS).toEqual({
      semanticLimit: 40,
      minSimilarity: 0,
      pageSize: 100,
      indexBatchSize: 100,
      autoIndexEnabled: true,
    });
  });

  it("round-trips and normalizes saved values", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);

    const saved = saveSearchPrefs({
      semanticLimit: 75,
      minSimilarity: 40,
      pageSize: 200,
      indexBatchSize: 150,
      autoIndexEnabled: false,
    });

    expect(saved).toEqual({
      semanticLimit: 75,
      minSimilarity: 40,
      pageSize: 200,
      indexBatchSize: 150,
      autoIndexEnabled: false,
    });
    expect(JSON.parse(storage.values.get(SEARCH_PREFERENCES_STORAGE) ?? ""))
      .toEqual(saved);
    expect(loadSearchPrefs()).toEqual(saved);
  });

  it("clamps and rounds malformed values", () => {
    expect(
      normalizeSearchPrefs({
        semanticLimit: 0,
        minSimilarity: -5,
        pageSize: 75,
        indexBatchSize: 10,
      }),
    ).toEqual({
      semanticLimit: 1,
      minSimilarity: 0,
      pageSize: 100,
      indexBatchSize: 25,
      autoIndexEnabled: true,
    });
    expect(
      normalizeSearchPrefs({
        semanticLimit: 101,
        minSimilarity: 95,
        pageSize: 200,
        indexBatchSize: 999,
      }),
    ).toEqual({
      semanticLimit: 100,
      minSimilarity: 90,
      pageSize: 200,
      indexBatchSize: 200,
      autoIndexEnabled: true,
    });
    expect(normalizeSearchPrefs({ semanticLimit: 30.6 })).toEqual({
      ...DEFAULT_SEARCH_PREFS,
      semanticLimit: 31,
    });
    expect(normalizeSearchPrefs(null)).toEqual(DEFAULT_SEARCH_PREFS);
  });

  it("keeps an explicit auto-index off and defaults anything else on", () => {
    expect(
      normalizeSearchPrefs({ autoIndexEnabled: false }).autoIndexEnabled,
    ).toBe(false);
    expect(
      normalizeSearchPrefs({ autoIndexEnabled: true }).autoIndexEnabled,
    ).toBe(true);
    expect(
      normalizeSearchPrefs({ autoIndexEnabled: "no" }).autoIndexEnabled,
    ).toBe(true);
  });

  it("notifies subscribers on save", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    let calls = 0;
    const off = subscribeSearchPrefs(() => {
      calls += 1;
    });
    saveSearchPrefs({ ...DEFAULT_SEARCH_PREFS, semanticLimit: 50 });
    expect(calls).toBe(1);
    off();
    saveSearchPrefs(DEFAULT_SEARCH_PREFS);
    expect(calls).toBe(1);
  });

  it("survives unavailable storage", () => {
    vi.stubGlobal("localStorage", {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("blocked");
      },
    });
    expect(loadSearchPrefs()).toEqual(DEFAULT_SEARCH_PREFS);
    expect(saveSearchPrefs(DEFAULT_SEARCH_PREFS)).toEqual(DEFAULT_SEARCH_PREFS);
  });
});
