import { afterEach, describe, expect, it, vi } from "vitest";

import {
  loadLastFastAddDeck,
  loadLastFastAddType,
  saveLastFastAddDeck,
  saveLastFastAddType,
} from "../src/shell/fastAdd/fastAddPreferences";
import { setProfileStorageScope } from "../src/shell/profileStorage";

afterEach(() => {
  setProfileStorageScope(null, false);
  vi.unstubAllGlobals();
});

describe("Fast Add last-deck preference", () => {
  it("does not throw when storage is unavailable", () => {
    expect(loadLastFastAddDeck("user-a")).toBeNull();
    expect(() => saveLastFastAddDeck("user-a", "deck-1")).not.toThrow();
  });

  it("stores the deck under the active profile's key", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });

    setProfileStorageScope("user-a", true);
    saveLastFastAddDeck("user-a", "deck-1");
    expect(loadLastFastAddDeck("user-a")).toBe("deck-1");
    setProfileStorageScope("user-b", true);
    expect(loadLastFastAddDeck("user-b")).toBeNull();
    expect([...store.keys()][0]).toContain("user-a");
  });

  it("stores the last note type under the active profile's key", () => {
    setProfileStorageScope("user-a", true);
    expect(loadLastFastAddType("user-a")).toBeNull();
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });

    saveLastFastAddType("user-a", "type-1");
    expect(loadLastFastAddType("user-a")).toBe("type-1");
    setProfileStorageScope("user-b", true);
    expect(loadLastFastAddType("user-b")).toBeNull();
    expect([...store.keys()][0]).toContain("last-type");
  });
});
