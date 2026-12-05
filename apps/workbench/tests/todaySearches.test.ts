import { describe, expect, it } from "vitest";

import {
  TODAY_COUNT_WINDOW_HINT,
  TODAY_SEARCHES,
} from "../src/shell/todaySearches";

const ACTIVE_DUE = "-is:new -is:suspended -is:buried";

describe("TODAY_SEARCHES", () => {
  it("lists the due buckets first, in partition order", () => {
    expect(TODAY_SEARCHES.map((entry) => entry.label)).toEqual([
      "All due",
      "Due today",
      "Overdue",
      "Added",
      "Edited",
      "Studied",
    ]);
  });

  it("partitions active cards by due study day", () => {
    expect(TODAY_SEARCHES.slice(0, 3).map((entry) => entry.query)).toEqual([
      `prop:due<=0 ${ACTIVE_DUE}`,
      `prop:due=0 ${ACTIVE_DUE}`,
      `prop:due<0 ${ACTIVE_DUE}`,
    ]);
    expect(TODAY_SEARCHES.slice(0, 3).map((entry) => entry.countKey)).toEqual([
      "all_due",
      "due_today",
      "overdue",
    ]);
  });

  it("keeps the two-study-day windows on added, edited, and studied", () => {
    expect(TODAY_SEARCHES.slice(3)).toEqual([
      { label: "Added", query: "added:2", countKey: "added", countWindow: true },
      {
        label: "Edited",
        query: "edited:2",
        countKey: "edited",
        countWindow: true,
      },
      {
        label: "Studied",
        query: "rated:2",
        countKey: "studied",
        countWindow: true,
      },
    ]);
    expect(TODAY_COUNT_WINDOW_HINT).toBe(
      "Added, Edited, and Studied cover today and the previous study day.",
    );
  });

  it("explains only All due", () => {
    expect(TODAY_SEARCHES.filter((entry) => entry.hint !== undefined)).toEqual([
      expect.objectContaining({
        label: "All due",
        hint: "Due today + overdue",
      }),
    ]);
  });
});
