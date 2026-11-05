import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getMatchCase,
  normalizeMatchCase,
  setMatchCase,
  subscribeMatchCase,
} from "../src/shell/matchCase";

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  } as unknown as Storage;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("match case preference", () => {
  it("defaults to off and stores only booleans", () => {
    const store = storage();
    expect(getMatchCase(store)).toBe(false);
    setMatchCase(true, store);
    expect(getMatchCase(store)).toBe(true);
    setMatchCase(false, store);
    expect(getMatchCase(store)).toBe(false);
    expect(normalizeMatchCase("yes")).toBe(false);
    expect(normalizeMatchCase(true)).toBe(true);
  });

  it("notifies subscribers", () => {
    const store = storage();
    const seen: boolean[] = [];
    const unsubscribe = subscribeMatchCase((value) => seen.push(value));
    setMatchCase(true, store);
    setMatchCase(false, store);
    unsubscribe();
    setMatchCase(true, store);
    expect(seen).toEqual([true, false]);
  });

  it("survives unavailable storage", () => {
    expect(getMatchCase(null)).toBe(false);
    expect(() => setMatchCase(true, null)).not.toThrow();
  });
});
