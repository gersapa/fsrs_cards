import { describe, expect, it } from "vitest";

import {
  DEFAULT_SKIP_COUNT,
  MAX_SKIP_COUNT,
  parseSkipCount,
} from "../src/panels/review/SkipCardDialog";

describe("skip card count", () => {
  it("accepts whole numbers from 1 to 1000", () => {
    expect(parseSkipCount("1")).toBe(1);
    expect(parseSkipCount("10")).toBe(10);
    expect(parseSkipCount(` ${MAX_SKIP_COUNT} `)).toBe(MAX_SKIP_COUNT);
    expect(DEFAULT_SKIP_COUNT).toBe(10);
  });

  it("rejects empty, fractional, zero, negative, and over-limit values", () => {
    for (const value of ["", " ", "0", "-1", "1.5", "abc", "1001", "1e3"]) {
      expect(parseSkipCount(value)).toBeNull();
    }
  });
});
