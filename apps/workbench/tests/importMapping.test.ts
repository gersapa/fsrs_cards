import type { NoteTypeFieldOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  mappingIsReady,
  parseRetention,
  splitTags,
  suggestedMapping,
} from "../src/panels/transfer/importMapping";

const fields = [
  { name: "front" },
  { name: "back" },
] as NoteTypeFieldOut[];

const columns = [
  { index: 0, label: "Front", non_empty: 2, samples: ["Q"] },
  { index: 1, label: "Back", non_empty: 2, samples: ["A"] },
  { index: 2, label: "Tags", non_empty: 1, samples: ["tag"] },
  { index: 3, label: "Priority", non_empty: 1, samples: ["3"] },
];

describe("import mapping", () => {
  it("maps by label first and keeps metadata columns separate", () => {
    const mapping = suggestedMapping(columns, fields);
    expect(mapping.fieldColumns).toEqual([0, 1]);
    expect(mapping.tagsColumn).toBe(2);
    expect(mapping.priorityColumn).toBe(3);
    expect(mapping.guidColumn).toBeNull();
    expect(mapping.retentionColumn).toBeNull();
  });

  it("falls back to positional columns when labels do not match", () => {
    const unlabeled = columns.map((column) => ({ ...column, label: "" }));
    const mapping = suggestedMapping(unlabeled, fields);
    expect(mapping.fieldColumns).toEqual([0, 1]);
  });

  it("maps a GUID column and out-of-order fields by label", () => {
    const reordered = [
      { index: 0, label: "guid", non_empty: 1, samples: ["g1"] },
      { index: 1, label: "Back", non_empty: 1, samples: ["A"] },
      { index: 2, label: "Front", non_empty: 1, samples: ["Q"] },
    ];
    const mapping = suggestedMapping(reordered, fields);
    expect(mapping.guidColumn).toBe(0);
    expect(mapping.fieldColumns).toEqual([2, 1]);
  });

  it("requires the first field to be mapped", () => {
    const mapping = suggestedMapping(columns, fields);
    expect(mappingIsReady(mapping, columns.length)).toBe(true);
    expect(
      mappingIsReady({ ...mapping, fieldColumns: [null, 1] }, columns.length),
    ).toBe(false);
    expect(
      mappingIsReady({ ...mapping, fieldColumns: [0, 9] }, columns.length),
    ).toBe(false);
  });

  it("parses retention values and tag lists", () => {
    expect(parseRetention("")).toBeNull();
    expect(parseRetention("0.9")).toBe(0.9);
    expect(parseRetention("90")).toBe(0.9);
    expect(parseRetention("90%")).toBe(0.9);
    expect(splitTags("one; two,three")).toEqual(["one", "two", "three"]);
  });
});
