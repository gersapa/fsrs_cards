import { describe, expect, it } from "vitest";

import { buildBulkTagPrompt } from "../src/shell/assistant";
import {
  BULK_BATCH_DEFAULT,
  BULK_BATCH_MAX,
  BULK_BATCH_MIN,
  BULK_SELECTION_MAX,
  bulkJobProgress,
  clampBulkBatchSize,
  createBulkJob,
  estimateBulkBatches,
  nextBulkSlice,
  normalizeBulkJob,
  type BulkJob,
} from "../src/shell/bulkJob";

function job(overrides: Partial<BulkJob> = {}): BulkJob {
  return {
    id: "job-1",
    instruction: "tag them",
    scope: { noteIds: [], query: "tag:biology" },
    noteIds: ["n1", "n2", "n3", "n4", "n5", "n6", "n7"],
    batchSize: 5,
    cursor: 0,
    status: "paused",
    batches: [],
    error: null,
    createdAt: "2026-11-04T00:00:00Z",
    updatedAt: "2026-11-04T00:00:00Z",
    ...overrides,
  };
}

describe("bulk job sizing", () => {
  it("clamps batch sizes to the supported range", () => {
    expect(clampBulkBatchSize(1)).toBe(BULK_BATCH_MIN);
    expect(clampBulkBatchSize(999)).toBe(BULK_BATCH_MAX);
    expect(clampBulkBatchSize(Number.NaN)).toBe(BULK_BATCH_DEFAULT);
    expect(clampBulkBatchSize(20.9)).toBe(20);
  });

  it("estimates provider calls", () => {
    expect(estimateBulkBatches(0, 25)).toBe(0);
    expect(estimateBulkBatches(2_000, 50)).toBe(40);
    expect(estimateBulkBatches(51, 25)).toBe(3);
  });
});

describe("bulk job cursor", () => {
  it("walks the resolved notes in slices", () => {
    const first = nextBulkSlice(job());
    expect(first).toEqual({ start: 0, ids: ["n1", "n2", "n3", "n4", "n5"] });
    const last = nextBulkSlice(job({ cursor: 5 }));
    expect(last).toEqual({ start: 5, ids: ["n6", "n7"] });
    expect(nextBulkSlice(job({ cursor: 7 }))).toBeNull();
  });

  it("reports progress", () => {
    expect(bulkJobProgress(job({ cursor: 5 }))).toEqual({
      done: 5,
      total: 7,
      percent: 71,
    });
    expect(bulkJobProgress(job({ noteIds: [], cursor: 0 })).percent).toBe(0);
  });
});

describe("bulk job creation and storage", () => {
  it("dedupes, caps, and starts paused", () => {
    const created = createBulkJob({
      scope: { noteIds: ["a", "a", "b"], query: "" },
      instruction: "  tag them  ",
      batchSize: 500,
      noteIds: Array.from({ length: BULK_SELECTION_MAX + 10 }, (_, i) =>
        String(i),
      ),
    });
    expect(created.status).toBe("paused");
    expect(created.instruction).toBe("tag them");
    expect(created.batchSize).toBe(BULK_BATCH_MAX);
    expect(created.noteIds).toHaveLength(BULK_SELECTION_MAX);
  });

  it("normalizes a stored running job to paused", () => {
    const normalized = normalizeBulkJob({
      ...job(),
      status: "running",
      cursor: 99,
    });
    expect(normalized?.status).toBe("paused");
    expect(normalized?.cursor).toBe(7);
  });

  it("rejects malformed stored jobs", () => {
    expect(normalizeBulkJob(null)).toBeNull();
    expect(normalizeBulkJob({})).toBeNull();
    expect(normalizeBulkJob({ ...job(), noteIds: [] })).toBeNull();
    expect(normalizeBulkJob({ ...job(), instruction: " " })).toBeNull();
  });
});

describe("bulk tag prompt", () => {
  it("names only the batch's notes", () => {
    const prompt = buildBulkTagPrompt("add tag biology", [
      { noteId: "n1", preview: "Mitosis", tags: ["old"] },
      { noteId: "n2", preview: "Meiosis", tags: [] },
    ]);
    expect(prompt).toContain("Instruction: add tag biology");
    expect(prompt).toContain('note_ids: ["n1","n2"]');
    expect(prompt).toContain("- n1: Mitosis (tags: old)");
    expect(prompt).toContain("- n2: Meiosis");
    expect(prompt).not.toContain("n3");
  });
});
