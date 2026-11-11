import { describe, expect, it } from "vitest";

import {
  DEFAULT_DUE_DISPLAY,
  loadDueDisplay,
  normalizeDueDisplay,
  saveDueDisplay,
} from "../src/panels/browse/dueDisplay";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe("due display preference", () => {
  it("defaults to the date mode", () => {
    expect(DEFAULT_DUE_DISPLAY).toBe("date");
    expect(normalizeDueDisplay(undefined)).toBe("date");
    expect(normalizeDueDisplay("date")).toBe("date");
    expect(normalizeDueDisplay("days")).toBe("days");
    expect(normalizeDueDisplay("weeks")).toBe("date");
    expect(loadDueDisplay(memoryStorage())).toBe("date");
  });

  it("persists the days mode and tolerates bad storage", () => {
    const storage = memoryStorage();
    saveDueDisplay("days", storage);
    expect(loadDueDisplay(storage)).toBe("days");
    storage.setItem("fsrs-cards.browse.due-display.v1", "{not json");
    expect(loadDueDisplay(storage)).toBe("date");
  });
});
