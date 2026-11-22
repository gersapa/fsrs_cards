import { describe, expect, it } from "vitest";

import {
  clampFilterRowLimit,
  DEFAULT_FILTER_ROW_LIMIT,
  FILTER_ROW_LIMIT_KEY,
  loadFilterRowLimit,
  MAX_FILTER_ROW_LIMIT,
  MIN_FILTER_ROW_LIMIT,
  saveFilterRowLimit,
} from "../src/shell/filterRowLimit";

function fakeStorage(): { storage: Storage; store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    storage: {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (key) => store.get(key) ?? null,
      key: (index) => [...store.keys()][index] ?? null,
      removeItem: (key) => {
        store.delete(key);
      },
      setItem: (key, value) => {
        store.set(key, value);
      },
    },
  };
}

describe("filter row limit", () => {
  it("clamps to 5–20 and falls back to 10", () => {
    expect(clampFilterRowLimit(1)).toBe(MIN_FILTER_ROW_LIMIT);
    expect(clampFilterRowLimit(40)).toBe(MAX_FILTER_ROW_LIMIT);
    expect(clampFilterRowLimit(Number.NaN)).toBe(DEFAULT_FILTER_ROW_LIMIT);
    expect(clampFilterRowLimit(12.6)).toBe(13);
  });

  it("loads the default when unset and round-trips a saved value", () => {
    const { storage, store } = fakeStorage();
    expect(loadFilterRowLimit(storage)).toBe(DEFAULT_FILTER_ROW_LIMIT);
    expect(saveFilterRowLimit(15, storage)).toBe(15);
    expect(store.get(FILTER_ROW_LIMIT_KEY)).toBe("15");
    expect(loadFilterRowLimit(storage)).toBe(15);
  });

  it("degrades safely when storage throws", () => {
    const storage: Storage = {
      get length(): number {
        throw new Error("blocked");
      },
      clear: () => {
        throw new Error("blocked");
      },
      getItem: () => {
        throw new Error("blocked");
      },
      key: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(loadFilterRowLimit(storage)).toBe(DEFAULT_FILTER_ROW_LIMIT);
    expect(saveFilterRowLimit(12, storage)).toBe(12);
  });
});
