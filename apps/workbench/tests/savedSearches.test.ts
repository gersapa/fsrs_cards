import { describe, expect, it } from "vitest";

import {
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
});
