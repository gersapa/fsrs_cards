import { afterEach, describe, expect, it, vi } from "vitest";

import {
  loadLastFastAddDeck,
  saveLastFastAddDeck,
} from "../src/shell/fastAdd/fastAddPreferences";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Fast Add last-deck preference", () => {
  it("does not throw when storage is unavailable", () => {
    expect(loadLastFastAddDeck("user-a")).toBeNull();
    expect(() => saveLastFastAddDeck("user-a", "deck-1")).not.toThrow();
  });

  it("stores the deck under the profile's own key", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });

    saveLastFastAddDeck("user-a", "deck-1");
    expect(loadLastFastAddDeck("user-a")).toBe("deck-1");
    expect(loadLastFastAddDeck("user-b")).toBeNull();
    expect([...store.keys()][0]).toContain("user-a");
  });
});
