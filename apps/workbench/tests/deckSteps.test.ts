import { describe, expect, it } from "vitest";

import {
  formatSteps,
  parseStepField,
  parseSteps,
} from "../src/panels/deckOptions/steps";

describe("formatSteps", () => {
  it("renders each step with its largest whole unit", () => {
    expect(formatSteps([])).toBe("");
    expect(formatSteps([60])).toBe("1m");
    expect(formatSteps([600, 7200])).toBe("10m 2h");
    expect(formatSteps([86400])).toBe("1d");
    expect(formatSteps([45])).toBe("45s");
  });
});

describe("parseSteps", () => {
  it("accepts space-, comma-, and semicolon-separated steps", () => {
    expect(parseSteps("10m 2h")).toEqual([600, 7200]);
    expect(parseSteps("10m, 2h")).toEqual([600, 7200]);
    expect(parseSteps("10m;2h")).toEqual([600, 7200]);
    expect(parseSteps("1m,10m")).toEqual([60, 600]);
  });

  it("treats blank input as no steps", () => {
    expect(parseSteps("")).toEqual([]);
    expect(parseSteps("  ,  ")).toEqual([]);
  });

  it("round-trips the formatted form", () => {
    const steps = [60, 600, 7200, 86400];
    expect(parseSteps(formatSteps(steps))).toEqual(steps);
  });

  it("rejects unreadable tokens instead of dropping them", () => {
    expect(parseSteps("10m 2")).toBeNull();
    expect(parseSteps("ten minutes")).toBeNull();
    expect(parseSteps("0m")).toBeNull();
    expect(parseSteps("-1m")).toBeNull();
  });
});

describe("parseStepField", () => {
  it("returns parsed steps when the field is readable", () => {
    expect(parseStepField("learning", "10m, 2h")).toEqual({
      ok: true,
      steps: [600, 7200],
    });
  });

  it("names the offending field", () => {
    expect(parseStepField("learning", "2h, tomorrow")).toEqual({
      ok: false,
      error:
        "Learning steps must be durations such as 1m, 10m, 1h, or 1d, separated by spaces or commas.",
    });
    expect(parseStepField("relearning", "nope").ok).toBe(false);
    expect(parseStepField("relearning", "nope")).toHaveProperty(
      "error",
      expect.stringContaining("Relearning steps"),
    );
  });
});
