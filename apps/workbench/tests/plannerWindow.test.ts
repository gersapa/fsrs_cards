import { describe, expect, it } from "vitest";

import {
  blackoutMax,
  buildWindowSelector,
  parseDays,
  validateBlackout,
} from "../src/panels/planner/window";

describe("parseDays", () => {
  it("parses whole numbers within range", () => {
    expect(parseDays("0")).toBe(0);
    expect(parseDays("10")).toBe(10);
    expect(parseDays(" 30 ")).toBe(30);
  });

  it("rejects empty, fractional, negative, and out-of-range values", () => {
    expect(parseDays("")).toBeNull();
    expect(parseDays("  ")).toBeNull();
    expect(parseDays("1.5")).toBeNull();
    expect(parseDays("-1")).toBeNull();
    expect(parseDays("abc")).toBeNull();
    expect(parseDays("3661")).toBeNull();
  });
});

describe("blackoutMax", () => {
  it("is one fewer than days available", () => {
    expect(blackoutMax(10)).toBe(9);
    expect(blackoutMax(1)).toBe(0);
    expect(blackoutMax(0)).toBe(0);
    expect(blackoutMax(null)).toBeNull();
  });
});

describe("validateBlackout", () => {
  it("allows zero when the window is empty", () => {
    expect(validateBlackout(0, 0)).toBeNull();
    expect(validateBlackout(1, 0)).not.toBeNull();
  });

  it("allows values fewer than days available", () => {
    expect(validateBlackout(0, 10)).toBeNull();
    expect(validateBlackout(9, 10)).toBeNull();
  });

  it("rejects the window length and beyond", () => {
    expect(validateBlackout(10, 10)).toBe("Blackout days must be fewer than days available.");
    expect(validateBlackout(11, 10)).toBe("Blackout days must be fewer than days available.");
    expect(validateBlackout(1, 1)).toBe("Blackout days must be fewer than days available.");
  });

  it("rejects negative, fractional, and out-of-range values", () => {
    expect(validateBlackout(-1, 10)).not.toBeNull();
    expect(validateBlackout(1.5, 10)).not.toBeNull();
    expect(validateBlackout(3661, 3661)).not.toBeNull();
  });

  it("asks for a start date or days available when days are unknown", () => {
    expect(validateBlackout(0, null)).toBe("Set a start date or days available first.");
  });
});

describe("buildWindowSelector", () => {
  it("sends the last-edited start date", () => {
    expect(buildWindowSelector("start", "2026-11-10", 10)).toEqual({
      start_day: "2026-11-10",
      available_days: null,
    });
  });

  it("sends the last-edited days count", () => {
    expect(buildWindowSelector("days", "2026-11-10", 10)).toEqual({
      start_day: null,
      available_days: 10,
    });
  });

  it("falls back to the valid selector", () => {
    expect(buildWindowSelector("start", "", 10)).toEqual({
      start_day: null,
      available_days: 10,
    });
    expect(buildWindowSelector("days", "2026-11-10", null)).toEqual({
      start_day: "2026-11-10",
      available_days: null,
    });
  });

  it("returns neither when nothing is set", () => {
    expect(buildWindowSelector("start", "", null)).toEqual({
      start_day: null,
      available_days: null,
    });
  });
});
