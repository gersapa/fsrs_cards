import { describe, expect, it } from "vitest";

import type { ImportReport } from "@fsrs-cards/api-client";

import {
  importedNoteCount,
  mergeImportReports,
  truncateText,
} from "../src/panels/transfer/fszcImport";

function report(overrides: Partial<ImportReport> = {}): ImportReport {
  return {
    format: "fszc",
    added: 0,
    updated: 0,
    unchanged: 0,
    ignored: 0,
    skipped: 0,
    total_rows: 0,
    cancelled: false,
    counts: {},
    errors: [],
    warnings: [],
    errors_total: 0,
    errors_truncated: false,
    rolled_back: false,
    ...overrides,
  };
}

describe("fszc import aggregation", () => {
  it("returns the first report unchanged", () => {
    const first = report({ added: 2, total_rows: 2 });
    expect(mergeImportReports(null, first)).toBe(first);
  });

  it("sums counts, records, and issues", () => {
    const merged = mergeImportReports(
      report({
        added: 1,
        total_rows: 1,
        counts: { media_imported: 1, records: 1 },
        errors: [{ code: "invalid_note", message: "one", row: 1 }],
        errors_total: 1,
      }),
      report({
        updated: 2,
        skipped: 1,
        total_rows: 3,
        counts: { media_reused: 2, records: 3 },
        warnings: [{ code: "container_warning", message: "unused" }],
      }),
    );

    expect(merged.added).toBe(1);
    expect(merged.updated).toBe(2);
    expect(merged.skipped).toBe(1);
    expect(merged.total_rows).toBe(4);
    expect(merged.counts).toEqual({
      media_imported: 1,
      media_reused: 2,
      records: 4,
    });
    expect(merged.errors).toHaveLength(1);
    expect(merged.errors_total).toBe(1);
    expect(merged.warnings).toHaveLength(1);
    expect(importedNoteCount(merged)).toBe(3);
  });

  it("keeps a cancellation from any part", () => {
    expect(
      mergeImportReports(report(), report({ cancelled: true })).cancelled,
    ).toBe(true);
    expect(
      mergeImportReports(report({ cancelled: true }), report()).cancelled,
    ).toBe(true);
  });

  it("caps accumulated issues at one hundred", () => {
    const errors = Array.from({ length: 60 }, (_, index) => ({
      code: "invalid_note",
      message: `error ${index}`,
      row: index + 1,
    }));
    const merged = mergeImportReports(
      report({ errors, errors_total: 60 }),
      report({ errors, errors_total: 60 }),
    );
    expect(merged.errors).toHaveLength(100);
    expect(merged.errors_total).toBe(120);
    expect(merged.errors_truncated).toBe(true);
  });

  it("truncates preview text", () => {
    expect(truncateText("short")).toBe("short");
    expect(truncateText("x".repeat(300))).toHaveLength(241);
  });
});
