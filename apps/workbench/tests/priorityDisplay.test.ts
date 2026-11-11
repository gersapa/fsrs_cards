import { describe, expect, it } from "vitest";

import {
  DEFAULT_PRIORITY_DISPLAY,
  loadPriorityDisplay,
  normalizePriorityDisplay,
  savePriorityDisplay,
} from "../src/panels/browse/priorityDisplay";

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

describe("priority display preference", () => {
  it("defaults to labels", () => {
    expect(DEFAULT_PRIORITY_DISPLAY).toBe("labels");
    expect(normalizePriorityDisplay(undefined)).toBe("labels");
    expect(normalizePriorityDisplay("labels")).toBe("labels");
    expect(normalizePriorityDisplay("numbers")).toBe("numbers");
    expect(normalizePriorityDisplay("value")).toBe("labels");
    expect(loadPriorityDisplay(memoryStorage())).toBe("labels");
  });

  it("persists the numeric mode and tolerates bad storage", () => {
    const storage = memoryStorage();
    savePriorityDisplay("numbers", storage);
    expect(loadPriorityDisplay(storage)).toBe("numbers");
    storage.setItem("fsrs-cards.browse.priority-display.v1", "{not json");
    expect(loadPriorityDisplay(storage)).toBe("labels");
  });
});
