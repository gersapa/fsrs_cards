import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_REVIEW_NEXT_CARD,
  getReviewNextCard,
  loadReviewNextCard,
  normalizeReviewNextCard,
  resetReviewNextCardCache,
  REVIEW_NEXT_CARD_STORAGE,
  saveReviewNextCard,
  subscribeReviewNextCard,
} from "../src/shell/reviewPreferences";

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

describe("review next-card preference", () => {
  beforeEach(() => {
    resetReviewNextCardCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetReviewNextCardCache();
  });

  it("defaults to off", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(DEFAULT_REVIEW_NEXT_CARD).toBe(false);
    expect(loadReviewNextCard()).toBe(false);
    expect(getReviewNextCard()).toBe(false);
  });

  it("round-trips the flag under the versioned key", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);

    expect(saveReviewNextCard(true)).toBe(true);
    expect(storage.values.get(REVIEW_NEXT_CARD_STORAGE)).toBe("true");
    expect(loadReviewNextCard()).toBe(true);

    expect(saveReviewNextCard(false)).toBe(false);
    expect(storage.values.get(REVIEW_NEXT_CARD_STORAGE)).toBe("false");
    expect(loadReviewNextCard()).toBe(false);
  });

  it("accepts only a boolean true", () => {
    expect(normalizeReviewNextCard(true)).toBe(true);
    expect(normalizeReviewNextCard(false)).toBe(false);
    for (const value of ["true", 1, 0, null, undefined, {}, []]) {
      expect(normalizeReviewNextCard(value)).toBe(false);
    }
  });

  it("reads malformed or missing values as off", () => {
    vi.stubGlobal(
      "localStorage",
      fakeStorage({ [REVIEW_NEXT_CARD_STORAGE]: '{"enabled":true}' }),
    );
    expect(loadReviewNextCard()).toBe(false);

    vi.stubGlobal(
      "localStorage",
      fakeStorage({ [REVIEW_NEXT_CARD_STORAGE]: "not-json" }),
    );
    expect(loadReviewNextCard()).toBe(false);
  });

  it("notifies subscribers until they unsubscribe", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    const listener = vi.fn();
    const off = subscribeReviewNextCard(listener);

    saveReviewNextCard(true);
    expect(listener).toHaveBeenCalledTimes(1);

    off();
    saveReviewNextCard(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("keeps the choice for this mount when storage throws", () => {
    const storage = {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("blocked");
      },
    } as unknown as Storage;
    vi.stubGlobal("localStorage", storage);

    expect(loadReviewNextCard()).toBe(false);
    expect(() => saveReviewNextCard(true)).not.toThrow();
    expect(getReviewNextCard()).toBe(true);
  });
});
