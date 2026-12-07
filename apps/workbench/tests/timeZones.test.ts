import { describe, expect, it } from "vitest";

import {
  DEFAULT_TIME_ZONE,
  timeZoneGroups,
} from "../src/panels/settings/timeZones";

function optionValues(groups: ReturnType<typeof timeZoneGroups>): string[] {
  return groups.flatMap((group) => group.options.map((option) => option.value));
}

describe("study calendar time zones", () => {
  it("offers UTC and common zones across regions", () => {
    const groups = timeZoneGroups(DEFAULT_TIME_ZONE);
    const values = optionValues(groups);

    expect(values[0]).toBe("UTC");
    expect(values).toContain("America/New_York");
    expect(values).toContain("Europe/London");
    expect(values).toContain("Asia/Tokyo");
    expect(values).toContain("Australia/Sydney");
    expect(groups.some((group) => group.options.length > 1)).toBe(true);
  });

  it("lists every stored value exactly once", () => {
    const values = optionValues(timeZoneGroups("Europe/Berlin"));

    expect(values.filter((value) => value === "Europe/Berlin")).toHaveLength(1);
    expect(new Set(values).size).toBe(values.length);
  });

  it("keeps a saved zone that is not in the common list", () => {
    const [savedGroup, ...rest] = timeZoneGroups("Pacific/Chatham");

    expect(savedGroup?.label).toBe("Saved in this profile");
    expect(savedGroup?.options).toEqual([
      { value: "Pacific/Chatham", label: "Pacific/Chatham (saved)" },
    ]);
    expect(rest.length).toBeGreaterThan(0);
    expect(optionValues([savedGroup!, ...rest])).toContain("Pacific/Chatham");
  });

  it("falls back to UTC for a blank saved value", () => {
    const values = optionValues(timeZoneGroups("  "));

    expect(values[0]).toBe("UTC");
    expect(values).not.toContain("  ");
  });
});
