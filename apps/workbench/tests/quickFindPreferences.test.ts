import { afterEach, describe, expect, it } from "vitest";

import {
  DEFAULT_QUICK_FIND_SPLIT,
  MAX_QUICK_FIND_SPLIT,
  MIN_QUICK_FIND_SPLIT,
  QUICK_FIND_SPLIT_KEY,
  QUICK_FIND_WINDOW_SIZE_KEY,
  clampQuickFindSplit,
  loadQuickFindSplit,
  normalizeQuickFindSplit,
  readQuickFindWindowSize,
  saveQuickFindSplit,
  saveQuickFindWindowSize,
} from "../src/shell/quickFind/quickFindPreferences";
import { setProfileStorageScope } from "../src/shell/profileStorage";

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

afterEach(() => {
  setProfileStorageScope(null, false);
});

describe("Quick Find profile preferences", () => {
  it("defaults the split and clamps it to the usable range", () => {
    expect(clampQuickFindSplit(0.5)).toBe(0.5);
    expect(clampQuickFindSplit(0.05)).toBe(MIN_QUICK_FIND_SPLIT);
    expect(clampQuickFindSplit(0.95)).toBe(MAX_QUICK_FIND_SPLIT);
    expect(clampQuickFindSplit(Number.NaN)).toBe(DEFAULT_QUICK_FIND_SPLIT);
    expect(normalizeQuickFindSplit(0.46)).toBe(0.46);
    expect(normalizeQuickFindSplit("0.4")).toBe(DEFAULT_QUICK_FIND_SPLIT);
    expect(normalizeQuickFindSplit(null)).toBe(DEFAULT_QUICK_FIND_SPLIT);
  });

  it("round-trips the split and window size per profile", () => {
    const storage = new MemoryStorage();
    setProfileStorageScope("user-1", true);
    saveQuickFindSplit(0.52, storage);
    saveQuickFindWindowSize({ width: 900.4, height: 620.6 }, storage);

    expect(
      storage.getItem(`fsrs-cards.profile.user-1.${QUICK_FIND_SPLIT_KEY}`),
    ).toBe(JSON.stringify(0.52));
    expect(
      storage.getItem(
        `fsrs-cards.profile.user-1.${QUICK_FIND_WINDOW_SIZE_KEY}`,
      ),
    ).not.toBeNull();
    expect(loadQuickFindSplit(storage)).toBe(0.52);
    expect(readQuickFindWindowSize(storage)).toEqual({
      width: 900,
      height: 621,
    });
  });

  it("isolates profiles from each other", () => {
    const storage = new MemoryStorage();
    setProfileStorageScope("user-1", true);
    saveQuickFindSplit(0.6, storage);
    saveQuickFindWindowSize({ width: 700, height: 500 }, storage);

    setProfileStorageScope("user-2", true);
    expect(loadQuickFindSplit(storage)).toBe(DEFAULT_QUICK_FIND_SPLIT);
    expect(readQuickFindWindowSize(storage)).toBeNull();

    setProfileStorageScope("user-1", true);
    expect(loadQuickFindSplit(storage)).toBe(0.6);
    expect(readQuickFindWindowSize(storage)).toEqual({
      width: 700,
      height: 500,
    });
  });

  it("uses raw storage when no profile scope is active", () => {
    const storage = new MemoryStorage();
    saveQuickFindSplit(0.44, storage);
    saveQuickFindWindowSize({ width: 640, height: 480 }, storage);

    expect(storage.getItem(QUICK_FIND_SPLIT_KEY)).toBe(
      JSON.stringify(0.44),
    );
    expect(loadQuickFindSplit(storage)).toBe(0.44);
    expect(readQuickFindWindowSize(storage)).toEqual({
      width: 640,
      height: 480,
    });
  });

  it("falls back to defaults for malformed or unavailable storage", () => {
    const storage = new MemoryStorage();
    storage.setItem(QUICK_FIND_SPLIT_KEY, "{not json");
    storage.setItem(
      QUICK_FIND_WINDOW_SIZE_KEY,
      JSON.stringify({ width: -1, height: 400 }),
    );
    expect(loadQuickFindSplit(storage)).toBe(DEFAULT_QUICK_FIND_SPLIT);
    expect(readQuickFindWindowSize(storage)).toBeNull();

    expect(loadQuickFindSplit(null)).toBe(DEFAULT_QUICK_FIND_SPLIT);
    expect(readQuickFindWindowSize(null)).toBeNull();
    expect(saveQuickFindSplit(0.5, null)).toBe(0.5);
    saveQuickFindWindowSize({ width: 800, height: 600 }, null);
  });
});
