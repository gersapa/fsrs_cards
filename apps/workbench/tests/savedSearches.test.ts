import { describe, expect, it } from "vitest";

import {
  addSavedSearch,
  normalizeSavedSearches,
  renameSavedSearch,
  type SavedSearch,
} from "../src/shell/savedSearches";

const BASE: SavedSearch[] = [
  { name: "Anatomy", query: "(deck:Anatomy)" },
  { name: "Boards", query: "(tag:boards)", semantic: "cardiac valve" },
];

describe("saved searches", () => {
  it("normalizes names, queries, and duplicate names", () => {
    expect(
      normalizeSavedSearches([
        { name: "  Anatomy  ", query: " (deck:Anatomy) " },
        { name: "Anatomy", query: "(deck:Other)" },
        { name: "", query: "(deck:Bad)" },
        { name: "Boards", query: "(tag:boards)", semantic: "  heart  " },
      ]),
    ).toEqual([
      { name: "Anatomy", query: "(deck:Anatomy)" },
      { name: "Boards", query: "(tag:boards)", semantic: "heart" },
    ]);
  });

  it("renames an entry without changing its query", () => {
    expect(renameSavedSearch(BASE, "Anatomy", "  Neuro  ")).toEqual([
      { name: "Neuro", query: "(deck:Anatomy)" },
      BASE[1],
    ]);
  });

  it("rejects empty or duplicate names", () => {
    expect(renameSavedSearch(BASE, "Anatomy", "   ")).toBe(BASE);
    expect(renameSavedSearch(BASE, "Anatomy", "boards")).toBe(BASE);
    expect(renameSavedSearch(BASE, "Missing", "Neuro")).toBe(BASE);
  });

  it("preserves a valid RSD condition and drops an invalid one", () => {
    const normalized = normalizeSavedSearches([
      {
        name: "Planned",
        query: "(tag:boards)",
        rsd: { targetDate: "2026-12-01", min: 0.4, max: null, mode: "include" },
      },
      {
        name: "Broken",
        query: "",
        rsd: { targetDate: "not-a-date", min: 0.4, max: null, mode: "include" },
      },
    ]);
    expect(normalized[0]?.rsd).toEqual({
      targetDate: "2026-12-01",
      min: 0.4,
      max: null,
      mode: "include",
    });
    expect(normalized[1]?.rsd).toBeUndefined();
  });

  it("stores an RSD condition with a new saved search", () => {
    const next = addSavedSearch([], "Planned", "(tag:boards)", "", {
      targetDate: "2026-12-01",
      min: 0.5,
      max: 0.9,
      mode: "exclude",
    });
    expect(next[0]?.rsd).toEqual({
      targetDate: "2026-12-01",
      min: 0.5,
      max: 0.9,
      mode: "exclude",
    });
    expect(renameSavedSearch(next, "Planned", "Target")[0]?.rsd).toEqual(
      next[0]?.rsd,
    );
  });
});
