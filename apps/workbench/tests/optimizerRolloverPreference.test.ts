import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_OPTIMIZER_AUTO_ROLLOVER,
  getOptimizerAutoRollover,
  loadOptimizerAutoRollover,
  normalizeOptimizerAutoRollover,
  OPTIMIZER_AUTO_ROLLOVER_STORAGE,
  resetOptimizerAutoRolloverCache,
  saveOptimizerAutoRollover,
  subscribeOptimizerAutoRollover,
} from "../src/shell/optimizerRolloverPreference";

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

describe("optimizer auto-rollover preference", () => {
  beforeEach(() => {
    resetOptimizerAutoRolloverCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetOptimizerAutoRolloverCache();
  });

  it("defaults to off", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(DEFAULT_OPTIMIZER_AUTO_ROLLOVER).toBe(false);
    expect(loadOptimizerAutoRollover()).toBe(false);
    expect(getOptimizerAutoRollover()).toBe(false);
  });

  it("round-trips the flag under the versioned key", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);

    expect(saveOptimizerAutoRollover(true)).toBe(true);
    expect(storage.values.get(OPTIMIZER_AUTO_ROLLOVER_STORAGE)).toBe("true");
    expect(loadOptimizerAutoRollover()).toBe(true);

    expect(saveOptimizerAutoRollover(false)).toBe(false);
    expect(storage.values.get(OPTIMIZER_AUTO_ROLLOVER_STORAGE)).toBe("false");
    expect(loadOptimizerAutoRollover()).toBe(false);
  });

  it("accepts only a boolean true", () => {
    expect(normalizeOptimizerAutoRollover(true)).toBe(true);
    expect(normalizeOptimizerAutoRollover(false)).toBe(false);
    for (const value of ["true", 1, 0, null, undefined, {}, []]) {
      expect(normalizeOptimizerAutoRollover(value)).toBe(false);
    }
  });

  it("reads malformed or missing values as off", () => {
    vi.stubGlobal(
      "localStorage",
      fakeStorage({ [OPTIMIZER_AUTO_ROLLOVER_STORAGE]: '{"enabled":true}' }),
    );
    expect(loadOptimizerAutoRollover()).toBe(false);

    vi.stubGlobal(
      "localStorage",
      fakeStorage({ [OPTIMIZER_AUTO_ROLLOVER_STORAGE]: "not-json" }),
    );
    expect(loadOptimizerAutoRollover()).toBe(false);
  });

  it("notifies subscribers until they unsubscribe", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    const listener = vi.fn();
    const unsubscribe = subscribeOptimizerAutoRollover(listener);

    saveOptimizerAutoRollover(true);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    saveOptimizerAutoRollover(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
