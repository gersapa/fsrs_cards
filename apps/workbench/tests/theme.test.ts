import { afterEach, describe, expect, it, vi } from "vitest";

import {
  applyTheme,
  DEFAULT_THEME,
  isThemeChoice,
  loadThemeChoice,
  normalizeThemeChoice,
  registerThemeRoot,
  resolveTheme,
  saveThemeChoice,
  systemTheme,
  THEME_OPTIONS,
  THEME_STORAGE_KEY,
  type ThemeRoot,
} from "../src/theme/theme";

function fakeStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    get length() {
      return values.size;
    },
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    removeItem(key: string) {
      values.delete(key);
    },
    clear() {
      values.clear();
    },
    key(index: number) {
      return [...values.keys()][index] ?? null;
    },
    values,
  };
}

function fakeRoot(): ThemeRoot & { dataset: Record<string, string> } {
  return { dataset: {} };
}

describe("theme choice", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to the dark theme when nothing is stored", () => {
    expect(loadThemeChoice(fakeStorage())).toBe(DEFAULT_THEME);
    expect(DEFAULT_THEME).toBe("dark");
  });

  it("round-trips every offered theme", () => {
    const storage = fakeStorage();
    for (const option of THEME_OPTIONS) {
      expect(saveThemeChoice(option.id, storage)).toBe(option.id);
      expect(storage.values.get(THEME_STORAGE_KEY)).toBe(option.id);
      expect(loadThemeChoice(storage)).toBe(option.id);
    }
  });

  it("falls back for unknown and malformed values", () => {
    expect(normalizeThemeChoice("solarized-neon")).toBe(DEFAULT_THEME);
    expect(normalizeThemeChoice(42)).toBe(DEFAULT_THEME);
    expect(isThemeChoice("catppuccin-mocha")).toBe(true);
    expect(isThemeChoice("not-a-theme")).toBe(false);
    expect(
      loadThemeChoice(fakeStorage({ [THEME_STORAGE_KEY]: "neon" })),
    ).toBe(DEFAULT_THEME);
  });

  it("offers unique ids grouped into the five picker sections", () => {
    const ids = THEME_OPTIONS.map((option) => option.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(THEME_OPTIONS.filter((option) => option.group === "Essentials")).toHaveLength(3);
    expect(
      THEME_OPTIONS.filter((option) => option.group === "Popular dark").length,
    ).toBeGreaterThanOrEqual(5);
    expect(
      THEME_OPTIONS.filter((option) => option.group === "More dark").length,
    ).toBeGreaterThanOrEqual(10);
    expect(
      THEME_OPTIONS.filter((option) => option.group === "Popular light").length,
    ).toBeGreaterThanOrEqual(3);
    expect(
      THEME_OPTIONS.filter((option) => option.group === "More light").length,
    ).toBeGreaterThanOrEqual(10);
  });
});

describe("theme resolution", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("resolves system from the operating-system preference", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    expect(systemTheme()).toBe("light");
    expect(resolveTheme("system")).toBe("light");

    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    expect(systemTheme()).toBe("dark");
    expect(resolveTheme("system")).toBe("dark");
  });

  it("defaults system to dark when matchMedia is unavailable", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(systemTheme()).toBe("dark");
    expect(resolveTheme("system")).toBe("dark");
  });

  it("applies a concrete theme and its choice to a root", () => {
    const root = fakeRoot();
    expect(applyTheme("dracula", root)).toBe("dracula");
    expect(root.dataset.theme).toBe("dracula");
    expect(root.dataset.themeChoice).toBe("dracula");

    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    expect(applyTheme("system", root)).toBe("dark");
    expect(root.dataset.theme).toBe("dark");
    expect(root.dataset.themeChoice).toBe("system");
  });

  it("keeps registered detached windows in step until unregistered", () => {
    const main = fakeRoot();
    const detached = fakeRoot();
    applyTheme("nord", main);
    const unregister = registerThemeRoot(detached);
    expect(detached.dataset.theme).toBe("nord");

    applyTheme("light", main);
    expect(detached.dataset.theme).toBe("light");
    expect(detached.dataset.themeChoice).toBe("light");

    unregister();
    applyTheme("tokyo-night", main);
    expect(detached.dataset.theme).toBe("light");
  });
});
