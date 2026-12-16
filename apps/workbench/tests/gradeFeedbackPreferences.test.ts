import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_GRADE_FEEDBACK_DELAY_MS,
  GRADE_FEEDBACK_DELAY_STORAGE,
  getGradeFeedbackDelay,
  loadGradeFeedbackDelay,
  MAX_GRADE_FEEDBACK_DELAY_MS,
  normalizeGradeFeedbackDelay,
  resetGradeFeedbackDelayCache,
  saveGradeFeedbackDelay,
  subscribeGradeFeedbackDelay,
} from "../src/shell/gradeFeedbackPreferences";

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

describe("grade feedback delay preference", () => {
  beforeEach(() => {
    resetGradeFeedbackDelayCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetGradeFeedbackDelayCache();
  });

  it("defaults to 300 ms", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(DEFAULT_GRADE_FEEDBACK_DELAY_MS).toBe(300);
    expect(loadGradeFeedbackDelay()).toBe(300);
    expect(getGradeFeedbackDelay()).toBe(300);
  });

  it("round-trips the delay under the versioned key", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);

    expect(saveGradeFeedbackDelay(350)).toBe(350);
    expect(storage.values.get(GRADE_FEEDBACK_DELAY_STORAGE)).toBe("350");
    expect(loadGradeFeedbackDelay()).toBe(350);

    expect(saveGradeFeedbackDelay(0)).toBe(0);
    expect(storage.values.get(GRADE_FEEDBACK_DELAY_STORAGE)).toBe("0");
    expect(loadGradeFeedbackDelay()).toBe(0);
  });

  it("clamps to 0..2000 and rounds to whole milliseconds", () => {
    expect(normalizeGradeFeedbackDelay(0)).toBe(0);
    expect(normalizeGradeFeedbackDelay(-50)).toBe(0);
    expect(normalizeGradeFeedbackDelay(199.6)).toBe(200);
    expect(normalizeGradeFeedbackDelay(2000)).toBe(2000);
    expect(normalizeGradeFeedbackDelay(5000)).toBe(
      MAX_GRADE_FEEDBACK_DELAY_MS,
    );
  });

  it("falls back to the default for malformed values", () => {
    for (const value of [
      "300",
      null,
      undefined,
      {},
      [],
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      expect(normalizeGradeFeedbackDelay(value)).toBe(300);
    }
  });

  it("reads malformed or missing storage as the default", () => {
    expect(
      loadGradeFeedbackDelay(
        fakeStorage({ [GRADE_FEEDBACK_DELAY_STORAGE]: '{"ms":300}' }),
      ),
    ).toBe(300);
    expect(
      loadGradeFeedbackDelay(
        fakeStorage({ [GRADE_FEEDBACK_DELAY_STORAGE]: "not json" }),
      ),
    ).toBe(300);
    expect(
      loadGradeFeedbackDelay(
        fakeStorage({ [GRADE_FEEDBACK_DELAY_STORAGE]: "9999" }),
      ),
    ).toBe(2000);
  });

  it("notifies subscribers on save and stops after unsubscribe", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    const listener = vi.fn();
    const unsubscribe = subscribeGradeFeedbackDelay(listener);

    saveGradeFeedbackDelay(450);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getGradeFeedbackDelay()).toBe(450);

    unsubscribe();
    saveGradeFeedbackDelay(600);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getGradeFeedbackDelay()).toBe(600);
  });

  it("keeps the session choice when storage is unavailable", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(getGradeFeedbackDelay()).toBe(300);
    expect(saveGradeFeedbackDelay(500)).toBe(500);
    expect(getGradeFeedbackDelay()).toBe(500);
  });
});
