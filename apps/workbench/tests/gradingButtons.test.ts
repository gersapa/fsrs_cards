import { describe, expect, it } from "vitest";

import {
  DEFAULT_GRADING_BUTTON_STYLE,
  GRADING_BUTTON_STYLE_STORAGE_KEY,
  getGradingButtonStyle,
  loadGradingButtonStyle,
  normalizeGradingButtonStyle,
  saveGradingButtonStyle,
  subscribeGradingButtonStyle,
} from "../src/theme/gradingButtons";

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => {
      values.delete(key);
    },
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

describe("grading button style preference", () => {
  it("defaults to soft wash and rejects unknown values", () => {
    expect(loadGradingButtonStyle(memoryStorage())).toBe(
      DEFAULT_GRADING_BUTTON_STYLE,
    );
    expect(normalizeGradingButtonStyle("unknown")).toBe("soft-wash");
    expect(normalizeGradingButtonStyle(null)).toBe("soft-wash");
    expect(normalizeGradingButtonStyle("tinted-outline")).toBe(
      "tinted-outline",
    );
  });

  it("persists the choice and notifies subscribers", () => {
    const storage = memoryStorage();
    let calls = 0;
    const off = subscribeGradingButtonStyle(() => {
      calls += 1;
    });
    expect(
      saveGradingButtonStyle("tinted-outline", storage),
    ).toBe("tinted-outline");
    expect(storage.getItem(GRADING_BUTTON_STYLE_STORAGE_KEY)).toBe(
      "tinted-outline",
    );
    expect(getGradingButtonStyle()).toBe("tinted-outline");
    expect(calls).toBe(1);
    off();
  });
});
