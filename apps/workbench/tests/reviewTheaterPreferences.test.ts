import { describe, expect, it } from "vitest";

import {
  DEFAULT_REVIEW_THEATER,
  REVIEW_THEATER_STORAGE_KEY,
  getReviewTheaterPreferences,
  loadReviewTheaterPreferences,
  normalizeReviewTheaterPreferences,
  resetReviewTheaterPreferences,
  saveReviewTheaterPreferences,
  subscribeReviewTheaterPreferences,
  theaterMaxWidthFraction,
  theaterScrimAlpha,
} from "../src/shell/reviewTheaterPreferences";

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => {
      values.delete(key);
    },
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

describe("review theater preferences", () => {
  it("defaults to 30% transparency and a 60% maximum width", () => {
    expect(loadReviewTheaterPreferences(memoryStorage())).toEqual(
      DEFAULT_REVIEW_THEATER,
    );
    expect(theaterScrimAlpha(30)).toBeCloseTo(0.7);
    expect(theaterMaxWidthFraction(60)).toBeCloseTo(0.6);
  });

  it("clamps both values to their ranges", () => {
    expect(
      normalizeReviewTheaterPreferences({
        backdropTransparency: -10,
        maxWidthPercent: 500,
      }),
    ).toEqual({ backdropTransparency: 0, maxWidthPercent: 95 });
    expect(
      normalizeReviewTheaterPreferences({
        backdropTransparency: 140,
        maxWidthPercent: 1,
      }),
    ).toEqual({ backdropTransparency: 100, maxWidthPercent: 30 });
  });

  it("saves, notifies, and resets", () => {
    const storage = memoryStorage();
    const seen: number[] = [];
    const off = subscribeReviewTheaterPreferences(() => seen.push(1));
    const saved = saveReviewTheaterPreferences(
      { backdropTransparency: 45, maxWidthPercent: 72 },
      storage,
    );
    expect(saved).toEqual({
      backdropTransparency: 45,
      maxWidthPercent: 72,
    });
    expect(JSON.parse(storage.getItem(REVIEW_THEATER_STORAGE_KEY)!)).toEqual(
      saved,
    );
    expect(seen).toHaveLength(1);
    expect(getReviewTheaterPreferences()).toEqual(saved);
    expect(resetReviewTheaterPreferences(storage)).toEqual(
      DEFAULT_REVIEW_THEATER,
    );
    off();
  });
});
