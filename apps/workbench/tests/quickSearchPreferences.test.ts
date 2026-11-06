import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_QUICK_SEARCH_PREFS,
  QUICK_SEARCH_PREFERENCES_STORAGE,
  loadQuickSearchPrefs,
  normalizeQuickSearchPrefs,
  saveQuickSearchPrefs,
  subscribeQuickSearchPrefs,
} from "../src/shell/quickSearchPreferences";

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

describe("quick search preferences", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to ten rows, a 500 ms preview, and 300 px", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(loadQuickSearchPrefs()).toEqual(DEFAULT_QUICK_SEARCH_PREFS);
    expect(DEFAULT_QUICK_SEARCH_PREFS).toEqual({
      rowsShown: 10,
      hoverDelayMs: 500,
      thumbnailWidth: 300,
      semantic: false,
    });
  });

  it("round-trips and normalizes saved values", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);

    const saved = saveQuickSearchPrefs({
      rowsShown: 4,
      hoverDelayMs: 100,
      thumbnailWidth: 320,
      semantic: true,
    });

    expect(saved).toEqual({
      rowsShown: 4,
      hoverDelayMs: 100,
      thumbnailWidth: 320,
      semantic: true,
    });
    expect(
      JSON.parse(storage.values.get(QUICK_SEARCH_PREFERENCES_STORAGE) ?? ""),
    ).toEqual(saved);
    expect(loadQuickSearchPrefs()).toEqual(saved);
  });

  it("clamps and rounds malformed values", () => {
    expect(
      normalizeQuickSearchPrefs({
        rowsShown: 9,
        hoverDelayMs: -40,
        thumbnailWidth: 999,
        semantic: "yes",
      }),
    ).toEqual({
      rowsShown: 9,
      hoverDelayMs: 0,
      thumbnailWidth: 400,
      semantic: false,
    });
    expect(normalizeQuickSearchPrefs({ rowsShown: 11 }).rowsShown).toBe(11);
    expect(normalizeQuickSearchPrefs({ rowsShown: 25 }).rowsShown).toBe(20);
    expect(
      normalizeQuickSearchPrefs({
        rowsShown: 2.7,
        hoverDelayMs: 125.4,
        thumbnailWidth: 280.6,
      }),
    ).toEqual({ rowsShown: 3, hoverDelayMs: 125, thumbnailWidth: 281, semantic: false });
    expect(normalizeQuickSearchPrefs({ rowsShown: Number.NaN })).toEqual(
      DEFAULT_QUICK_SEARCH_PREFS,
    );
  });

  it("notifies subscribers on save", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    let calls = 0;
    const off = subscribeQuickSearchPrefs(() => {
      calls += 1;
    });
    saveQuickSearchPrefs({ ...DEFAULT_QUICK_SEARCH_PREFS, rowsShown: 3 });
    expect(calls).toBe(1);
    off();
    saveQuickSearchPrefs(DEFAULT_QUICK_SEARCH_PREFS);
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
    expect(loadQuickSearchPrefs()).toEqual(DEFAULT_QUICK_SEARCH_PREFS);
    expect(
      saveQuickSearchPrefs({ ...DEFAULT_QUICK_SEARCH_PREFS, rowsShown: 10 }),
    ).toEqual(DEFAULT_QUICK_SEARCH_PREFS);
  });
});
