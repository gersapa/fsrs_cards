import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  DEFAULT_CARD_FONT_SCALE,
  MAX_CARD_FONT_SCALE,
  MIN_CARD_FONT_SCALE,
  applyCardFontScale,
  clampCardFontScale,
  installCardFontScaleShortcuts,
  loadCardFontScale,
  registerCardFontRoot,
  saveCardFontScale,
  stepCardFontScale,
} from "../src/theme/cardFontScale";
import { setProfileStorageScope } from "../src/shell/profileStorage";

class MemoryStorage implements Storage {
  private values = new Map<string, string>();

  get length() {
    return this.values.size;
  }

  clear() {
    this.values.clear();
  }

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  key(index: number) {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string) {
    this.values.delete(key);
  }

  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

beforeEach(() => {
  Object.defineProperty(globalThis, "localStorage", {
    value: new MemoryStorage(),
    configurable: true,
  });
  setProfileStorageScope("user-font", true);
});

afterEach(() => {
  setProfileStorageScope(null, false);
  delete (globalThis as { localStorage?: Storage }).localStorage;
});

describe("card font scale", () => {
  it("clamps to 25%–400% and defaults malformed values", () => {
    expect(clampCardFontScale(0.1)).toBe(MIN_CARD_FONT_SCALE);
    expect(clampCardFontScale(5)).toBe(MAX_CARD_FONT_SCALE);
    expect(clampCardFontScale(Number.NaN)).toBe(DEFAULT_CARD_FONT_SCALE);
    expect(clampCardFontScale(1.5)).toBe(1.5);
  });

  it("round-trips through the active profile", () => {
    expect(loadCardFontScale()).toBe(DEFAULT_CARD_FONT_SCALE);
    expect(saveCardFontScale(2.5)).toBe(2.5);
    expect(loadCardFontScale()).toBe(2.5);
    expect(saveCardFontScale(0.1)).toBe(MIN_CARD_FONT_SCALE);
    expect(loadCardFontScale()).toBe(MIN_CARD_FONT_SCALE);
  });

  it("applies the scale to a registered detached root", () => {
    const root = {
      value: "",
      style: {
        setProperty(_name: string, value: string) {
          root.value = value;
        },
      },
    };
    const unregister = registerCardFontRoot(root);
    saveCardFontScale(1.75);
    expect(root.value).toBe("1.75");
    unregister();
    applyCardFontScale(1);
  });

  it("steps by 5% within the range", () => {
    expect(stepCardFontScale(1, 1)).toBe(1.05);
    expect(stepCardFontScale(1, -1)).toBe(0.95);
    expect(stepCardFontScale(MIN_CARD_FONT_SCALE, -1)).toBe(
      MIN_CARD_FONT_SCALE,
    );
    expect(stepCardFontScale(MAX_CARD_FONT_SCALE, 1)).toBe(
      MAX_CARD_FONT_SCALE,
    );
  });

  it("adjusts with Ctrl +/- and resets with Ctrl 0", () => {
    type Listener = (event: KeyboardEvent) => void;
    const listeners = new Map<string, Listener[]>();
    const fakeWindow = {
      addEventListener(type: string, listener: Listener) {
        listeners.set(type, [...(listeners.get(type) ?? []), listener]);
      },
      removeEventListener(type: string, listener: Listener) {
        listeners.set(
          type,
          (listeners.get(type) ?? []).filter((entry) => entry !== listener),
        );
      },
    } as unknown as Window;
    const uninstall = installCardFontScaleShortcuts(fakeWindow);
    const press = (key: string) => {
      const event = {
        key,
        code: "",
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        isComposing: false,
        defaultPrevented: false,
        target: null,
        preventDefault() {
          (this as unknown as { defaultPrevented: boolean }).defaultPrevented =
            true;
        },
      } as unknown as KeyboardEvent;
      for (const listener of listeners.get("keydown") ?? []) {
        listener(event);
      }
    };
    try {
      saveCardFontScale(1);
      press("=");
      expect(loadCardFontScale()).toBe(1.05);
      press("-");
      expect(loadCardFontScale()).toBe(1);
      press("0");
      expect(loadCardFontScale()).toBe(DEFAULT_CARD_FONT_SCALE);
    } finally {
      uninstall();
    }
  });
});
