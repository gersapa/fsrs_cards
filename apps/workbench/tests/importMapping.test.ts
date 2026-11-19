import type {
  CsvInspectOut,
  NoteTypeFieldOut,
} from "@fsrs-cards/api-client";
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

  it("uses declared header columns before label guesses", () => {
    const hintedColumns = [
      { index: 0, label: "note_guid", non_empty: 1, samples: ["g1"] },
      { index: 1, label: "question", non_empty: 1, samples: ["Q"] },
      { index: 2, label: "tag", non_empty: 1, samples: ["t"] },
      { index: 3, label: "answer", non_empty: 1, samples: ["A"] },
      { index: 4, label: "importance", non_empty: 1, samples: ["4"] },
      { index: 5, label: "keep", non_empty: 1, samples: ["90%"] },
    ];
    const header = {
      guid_column: 0,
      tags_column: 2,
      priority_column: 4,
      retention_column: 5,
    } as CsvInspectOut["header"];
    const mapping = suggestedMapping(hintedColumns, fields, header);
    expect(mapping.guidColumn).toBe(0);
    expect(mapping.tagsColumn).toBe(2);
    expect(mapping.priorityColumn).toBe(4);
    expect(mapping.retentionColumn).toBe(5);
    expect(mapping.fieldColumns).toEqual([1, 3]);
  });

  it("keeps unsupported per-row type/deck columns out of field mapping", () => {
    const perRowColumns = [
      { index: 0, label: "Kind", non_empty: 1, samples: ["Basic"] },
      { index: 1, label: "Deck", non_empty: 1, samples: ["Deck"] },
      { index: 2, label: "Front", non_empty: 1, samples: ["Q"] },
      { index: 3, label: "Back", non_empty: 1, samples: ["A"] },
    ];
    const header = {
      notetype_column: 0,
      deck_column: 1,
    } as CsvInspectOut["header"];
    const mapping = suggestedMapping(perRowColumns, fields, header);
    expect(mapping.fieldColumns).toEqual([2, 3]);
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
