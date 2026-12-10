import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_FLAG_COLOR,
  FLAG_CYCLE,
  FLAG_LABELS,
  FLAG_LAST_USED_KEY,
  FLAG_OPTIONS,
  flagColor,
  flagLabel,
  nextFlagChoice,
  normalizeLastFlag,
  readLastFlag,
  rememberLastFlag,
  toggleFlag,
} from "../src/shell/flags";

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
  } as unknown as Storage & { values: Map<string, string> };
}

describe("card flags", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defines the six palette colors and the no-flag label", () => {
    expect(FLAG_OPTIONS.map((option) => option.value)).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
    expect(FLAG_OPTIONS.map((option) => option.name)).toEqual([
      "Red",
      "Orange",
      "Green",
      "Blue",
      "Yellow",
      "White",
    ]);
    expect(FLAG_LABELS).toEqual([
      "No flag",
      "Red",
      "Orange",
      "Green",
      "Blue",
      "Yellow",
      "White",
    ]);
  });

  it("labels stored values, including the legacy 7", () => {
    expect(flagLabel(0)).toBe("No flag");
    expect(flagLabel(3)).toBe("Green");
    expect(flagLabel(7)).toBe("Flag 7");
    expect(flagLabel(9)).toBe("Flag 9");
  });

  it("maps only the selectable colors to tokens", () => {
    expect(flagColor(1)).toBe("var(--flag-1)");
    expect(flagColor(6)).toBe("var(--flag-6)");
    expect(flagColor(0)).toBeUndefined();
    expect(flagColor(7)).toBeUndefined();
    expect(flagColor(9)).toBeUndefined();
  });

  it("normalizes invalid last-used values to red", () => {
    expect(DEFAULT_FLAG_COLOR).toBe(1);
    expect(normalizeLastFlag("3")).toBe(3);
    expect(normalizeLastFlag(3)).toBe(3);
    expect(normalizeLastFlag(0)).toBe(1);
    expect(normalizeLastFlag(7)).toBe(1);
    expect(normalizeLastFlag("nope")).toBe(1);
    expect(normalizeLastFlag(null)).toBe(1);
    expect(normalizeLastFlag(3.5)).toBe(1);
  });

  it("toggles off any flag and on with the last color", () => {
    expect(toggleFlag(0, 4)).toBe(4);
    expect(toggleFlag(2, 4)).toBe(0);
    expect(toggleFlag(7, 4)).toBe(0);
    expect(toggleFlag(0, 0)).toBe(1);
    expect(toggleFlag(0, 9)).toBe(1);
  });

  it("cycles through the palette colors and No flag", () => {
    expect(FLAG_CYCLE).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(nextFlagChoice(0)).toBe(1);
    expect(nextFlagChoice(1)).toBe(2);
    expect(nextFlagChoice(2)).toBe(3);
    expect(nextFlagChoice(3)).toBe(4);
    expect(nextFlagChoice(4)).toBe(5);
    expect(nextFlagChoice(5)).toBe(6);
    expect(nextFlagChoice(6)).toBe(0);
    expect(nextFlagChoice(7)).toBe(1);
    expect(nextFlagChoice(9)).toBe(1);
  });

  it("reads and writes the last-used color", () => {
    const storage = fakeStorage();
    expect(readLastFlag(storage)).toBe(1);

    rememberLastFlag(3, storage);
    expect(storage.values.get(FLAG_LAST_USED_KEY)).toBe("3");
    expect(readLastFlag(storage)).toBe(3);

    rememberLastFlag(0, storage);
    rememberLastFlag(7, storage);
    expect(readLastFlag(storage)).toBe(3);
  });

  it("falls back to red for malformed stored values", () => {
    expect(readLastFlag(fakeStorage({ [FLAG_LAST_USED_KEY]: "nope" }))).toBe(1);
    expect(readLastFlag(fakeStorage({ [FLAG_LAST_USED_KEY]: "0" }))).toBe(1);
    expect(readLastFlag(fakeStorage({ [FLAG_LAST_USED_KEY]: "7" }))).toBe(1);
  });

  it("survives blocked storage", () => {
    const blocked = {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("blocked");
      },
    } as unknown as Storage;

    expect(readLastFlag(blocked)).toBe(1);
    expect(() => rememberLastFlag(2, blocked)).not.toThrow();
  });

  it("uses the browser's localStorage by default", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    rememberLastFlag(5);
    expect(readLastFlag()).toBe(5);
  });
});
