import { describe, expect, it } from "vitest";

import {
  defaultRsdDate,
  describeRsd,
  isIsoDate,
  normalizeRsd,
  rsdEquals,
  rsdToClient,
  rsdToScope,
} from "../src/shell/rsd";

const CONDITION = {
  targetDate: "2026-12-01",
  min: 0.4,
  max: 0.8,
  mode: "include" as const,
};

describe("RSD condition", () => {
  it("validates calendar dates", () => {
    expect(isIsoDate("2026-12-01")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("12/01/2026")).toBe(false);
  });

  it("normalizes valid conditions and rejects broken ones", () => {
    expect(normalizeRsd(CONDITION)).toEqual(CONDITION);
    expect(
      normalizeRsd({ target_date: "2026-12-01", min: 0.5, mode: "exclude" }),
    ).toEqual({
      targetDate: "2026-12-01",
      min: 0.5,
      max: null,
      mode: "exclude",
    });
    expect(normalizeRsd({ ...CONDITION, targetDate: "nope" })).toBeNull();
    expect(normalizeRsd({ ...CONDITION, min: null, max: null })).toBeNull();
    expect(normalizeRsd({ ...CONDITION, min: 0.9, max: 0.2 })).toBeNull();
    expect(normalizeRsd({ ...CONDITION, min: 1.5 })).toBeNull();
    expect(normalizeRsd(null)).toBeNull();
  });

  it("compares conditions", () => {
    expect(rsdEquals(CONDITION, { ...CONDITION })).toBe(true);
    expect(rsdEquals(CONDITION, { ...CONDITION, mode: "exclude" })).toBe(false);
    expect(rsdEquals(null, null)).toBe(true);
    expect(rsdEquals(CONDITION, null)).toBe(false);
  });

  it("describes ranges and exclusions", () => {
    expect(describeRsd(CONDITION)).toBe("RSD 2026-12-01: 40%–80%");
    expect(describeRsd({ ...CONDITION, max: 0.4 })).toBe(
      "RSD 2026-12-01: 40%",
    );
    expect(describeRsd({ ...CONDITION, min: null })).toBe(
      "RSD 2026-12-01: ≤ 80%",
    );
    expect(
      describeRsd({ ...CONDITION, min: 0.4567, max: null }),
    ).toBe("RSD 2026-12-01: ≥ 45.67%");
    expect(describeRsd({ ...CONDITION, mode: "exclude" })).toBe(
      "Not RSD 2026-12-01: 40%–80%",
    );
  });

  it("converts to the client and export scope shapes", () => {
    expect(rsdToClient(CONDITION)).toEqual({
      date: "2026-12-01",
      min: 0.4,
      max: 0.8,
      mode: "include",
    });
    expect(rsdToClient({ ...CONDITION, max: null })).toEqual({
      date: "2026-12-01",
      min: 0.4,
      mode: "include",
    });
    expect(rsdToScope(CONDITION)).toEqual({
      target_date: "2026-12-01",
      min: 0.4,
      max: 0.8,
      mode: "include",
    });
  });

  it("defaults to the plan date, else today + 30", () => {
    const now = new Date(2026, 10, 21, 9, 0, 0);
    expect(defaultRsdDate(null, now)).toBe("2026-12-21");
    expect(defaultRsdDate("not-a-date", now)).toBe("2026-12-21");
    expect(defaultRsdDate("2027-03-05T09:00:00Z", now)).toMatch(
      /^2027-03-0[45]$/,
    );
  });
});
