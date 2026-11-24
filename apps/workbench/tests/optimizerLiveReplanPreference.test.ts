import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_OPTIMIZER_LIVE_REPLAN,
  getOptimizerLiveReplan,
  loadOptimizerLiveReplan,
  normalizeOptimizerLiveReplan,
  normalizeOptimizerLiveReplanInterval,
  OPTIMIZER_LIVE_REPLAN_STORAGE,
  resetOptimizerLiveReplanCache,
  saveOptimizerLiveReplan,
  subscribeOptimizerLiveReplan,
} from "../src/shell/optimizerLiveReplanPreference";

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

describe("optimizer live replan preference", () => {
  beforeEach(() => {
    resetOptimizerLiveReplanCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetOptimizerLiveReplanCache();
  });

  it("defaults to off every ten attempts", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(DEFAULT_OPTIMIZER_LIVE_REPLAN).toEqual({
      enabled: false,
      attemptInterval: 10,
    });
    expect(loadOptimizerLiveReplan()).toEqual(DEFAULT_OPTIMIZER_LIVE_REPLAN);
    expect(getOptimizerLiveReplan()).toEqual(DEFAULT_OPTIMIZER_LIVE_REPLAN);
  });

  it("round-trips the preference under the versioned key", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);

    expect(saveOptimizerLiveReplan({ enabled: true, attemptInterval: 25 })).toEqual(
      { enabled: true, attemptInterval: 25 },
    );
    expect(storage.values.get(OPTIMIZER_LIVE_REPLAN_STORAGE)).toBe(
      '{"enabled":true,"attemptInterval":25}',
    );
    expect(loadOptimizerLiveReplan()).toEqual({
      enabled: true,
      attemptInterval: 25,
    });
  });

  it("clamps the interval and rejects malformed values", () => {
    expect(normalizeOptimizerLiveReplanInterval(0)).toBe(1);
    expect(normalizeOptimizerLiveReplanInterval(999)).toBe(50);
    expect(normalizeOptimizerLiveReplanInterval("nope")).toBe(10);
    expect(normalizeOptimizerLiveReplan(null)).toEqual(
      DEFAULT_OPTIMIZER_LIVE_REPLAN,
    );
    expect(normalizeOptimizerLiveReplan({ enabled: 1 })).toEqual({
      enabled: false,
      attemptInterval: 10,
    });
  });

  it("notifies subscribers and survives storage failure", () => {
    const listener = vi.fn();
    const off = subscribeOptimizerLiveReplan(listener);
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    expect(loadOptimizerLiveReplan()).toEqual(DEFAULT_OPTIMIZER_LIVE_REPLAN);
    saveOptimizerLiveReplan({ enabled: true, attemptInterval: 5 });
    expect(listener).toHaveBeenCalledTimes(1);
    off();
  });
});
