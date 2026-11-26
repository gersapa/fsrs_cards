import { describe, expect, it } from "vitest";

import {
  DEFAULT_OVERVIEW_TIME_RANGE,
  defaultOverviewTimeRange,
  overviewAllTimeParam,
  overviewTimeRangeLabel,
  overviewTotalLabel,
  toggleOverviewTimeRange,
} from "../src/panels/overview/overviewRange";

describe("overview history range", () => {
  it("defaults to the bounded recent window", () => {
    expect(DEFAULT_OVERVIEW_TIME_RANGE).toBe("recent");
    expect(defaultOverviewTimeRange()).toBe("recent");
    expect(overviewAllTimeParam("recent")).toBe(false);
  });

  it("only asks for all time after the user opts in", () => {
    expect(overviewAllTimeParam("all")).toBe(true);
    expect(toggleOverviewTimeRange("recent")).toBe("all");
    expect(toggleOverviewTimeRange("all")).toBe("recent");
  });

  it("labels the action, its loading state, and the total window", () => {
    expect(overviewTimeRangeLabel("recent", false)).toBe("Load all time");
    expect(overviewTimeRangeLabel("all", false)).toBe("Show last 12 months");
    expect(overviewTimeRangeLabel("all", true)).toBe("Loading…");
    expect(overviewTotalLabel("recent")).toBe("Total (12 mo)");
    expect(overviewTotalLabel("all")).toBe("Total (all time)");
  });
});
