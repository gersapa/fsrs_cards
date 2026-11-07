import { describe, expect, it } from "vitest";

import {
  countCsvRows,
  noteGuidsFromList,
  safeFileBase,
} from "../src/panels/transfer/exportScopes";
import {
  getBrowseSelection,
  setBrowseSelection,
} from "../src/shell/browseSelection";
import {
  setPendingExportIntent,
  takePendingExportIntent,
} from "../src/shell/transferExport";

describe("export scope helpers", () => {
  it("splits and deduplicates a pasted note list", () => {
    expect(noteGuidsFromList("a\nb, a; c  ")).toEqual(["a", "b", "c"]);
    expect(noteGuidsFromList("  ")).toEqual([]);
  });

  it("builds a safe download base", () => {
    expect(safeFileBase("a/b:c")).toBe("a-b-c");
    expect(safeFileBase("   ")).toBe("export");
  });

  it("counts CSV data rows without the header", () => {
    expect(countCsvRows("front,back\nQ,A\n")).toBe(1);
    expect(countCsvRows("front,back\n")).toBe(0);
    expect(countCsvRows("")).toBe(0);
  });
});

describe("shared export handoff", () => {
  it("deduplicates the Browser selection", () => {
    setBrowseSelection(["note-a", "note-b", "note-a"]);
    expect(getBrowseSelection()).toEqual(["note-a", "note-b"]);
  });

  it("takes a pending transfer export intent once", () => {
    setPendingExportIntent({
      format: "json",
      scopeKind: "deck",
      deckId: "deck-a",
    });
    expect(takePendingExportIntent()).toEqual({
      format: "json",
      scopeKind: "deck",
      deckId: "deck-a",
    });
    expect(takePendingExportIntent()).toBeNull();
  });
});
