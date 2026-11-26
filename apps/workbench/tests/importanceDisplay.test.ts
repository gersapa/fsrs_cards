import { describe, expect, it } from "vitest";

import {
  DEFAULT_IMPORTANCE_DISPLAY,
  loadImportanceDisplay,
  normalizeImportanceDisplay,
  saveImportanceDisplay,
} from "../src/panels/browse/importanceDisplay";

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

describe("importance display preference", () => {
  it("defaults to labels", () => {
    expect(DEFAULT_IMPORTANCE_DISPLAY).toBe("labels");
    expect(normalizeImportanceDisplay(undefined)).toBe("labels");
    expect(normalizeImportanceDisplay("labels")).toBe("labels");
    expect(normalizeImportanceDisplay("values")).toBe("values");
    expect(normalizeImportanceDisplay("numbers")).toBe("values");
    expect(normalizeImportanceDisplay("value")).toBe("labels");
    expect(loadImportanceDisplay(memoryStorage())).toBe("labels");
  });

  it("persists the values mode and tolerates bad storage", () => {
    const storage = memoryStorage();
    saveImportanceDisplay("values", storage);
    expect(loadImportanceDisplay(storage)).toBe("values");
    storage.setItem("fsrs-cards.browse.importance-display.v1", "{not json");
    expect(loadImportanceDisplay(storage)).toBe("labels");
  });

  it("reads the legacy priority-display preference once", () => {
    const storage = memoryStorage();
    storage.setItem("fsrs-cards.browse.priority-display.v1", '"numbers"');
    expect(loadImportanceDisplay(storage)).toBe("values");
  });
});
