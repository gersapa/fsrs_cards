import { describe, expect, it } from "vitest";

import type { FszcProgress } from "@fsrs-cards/api-client";

import type { FszcProgressState } from "../src/panels/transfer/fszcProgress";
import {
  applyProgressSnapshot,
  buildTransferProgressView,
  SET_IMPORT_STAGES,
} from "../src/panels/transfer/transferProgress";

function snapshot(overrides: Partial<FszcProgress> = {}): FszcProgress {
  return {
    phase: "reading",
    processed: 0,
    total: 0,
    current: null,
    done: false,
    cancelled: false,
    message: null,
    stage: null,
    stage_index: 0,
    stage_count: 0,
    unit: null,
    overall_processed: 0,
    overall_unit: "records",
    ...overrides,
  };
}

function state(overrides: Partial<FszcProgressState> = {}): FszcProgressState {
  return {
    partIndex: 0,
    partCount: 1,
    baseProcessed: 0,
    overallTotal: 1_200,
    snapshot: null,
    cancelling: false,
    failure: null,
    startedAt: 0,
    endedAt: null,
    samples: [],
    lastActivityAt: 1_000,
    lastKey: null,
    summary: null,
    localStage: null,
    ...overrides,
  };
}

describe("transfer staged progress", () => {
  it("shows upload as the active segment before the first snapshot", () => {
    const view = buildTransferProgressView(state(), "import", 1_000);

    expect(view.overall?.label).toBe("Overall import progress");
    expect(view.overall?.segments.map((segment) => segment.state)).toEqual([
      "active",
      "pending",
      "pending",
      "pending",
    ]);
    expect(view.overall?.summary).toBe("0 of 1,200 records");
    expect(view.stage?.label).toBe("Uploading container…");
    expect(view.stage?.fraction).toBeNull();
  });

  it("marks prior stages done and keeps media out of the record total", () => {
    const media = state({
      snapshot: snapshot({
        phase: "media",
        stage: "media",
        unit: "media",
        processed: 4,
        total: 10,
        overall_processed: 0,
      }),
    });
    const view = buildTransferProgressView(media, "import", 2_000);

    expect(view.overall?.segments.map((segment) => segment.state)).toEqual([
      "done",
      "done",
      "active",
      "pending",
    ]);
    expect(view.overall?.summary).toBe("0 of 1,200 records");
    expect(view.stage?.unit).toBe("media");
    expect(view.stage?.countText).toBe("4 / 10 media");
  });

  it("uses the record overall for the records segment", () => {
    const importing = state({
      snapshot: snapshot({
        phase: "notes",
        stage: "notes",
        unit: "records",
        processed: 300,
        total: 1_200,
        overall_processed: 300,
      }),
    });
    const view = buildTransferProgressView(importing, "import", 2_000);

    expect(view.overall?.summary).toBe("300 of 1,200 records");
    expect(view.stage?.label).toBe("Records");
    expect(view.stage?.countText).toBe("300 / 1,200 records");
    expect(view.stage?.fraction).toBe(0.25);
  });

  it("shows a completion summary when the import is done", () => {
    const done = state({
      snapshot: snapshot({
        phase: "done",
        processed: 1_200,
        total: 1_200,
        done: true,
        overall_processed: 1_200,
      }),
      endedAt: 65_000,
      summary: { records: 1_200 },
    });
    const view = buildTransferProgressView(done, "import", 65_000);

    expect(view.completion?.title).toBe("Import complete");
    expect(view.completion?.detail).toContain("1,200 records");
    expect(view.completion?.detail).toContain("1m 5s");
  });

  it("shows the local save stage after the backend build", () => {
    const saving = state({
      overallTotal: 900,
      snapshot: snapshot({
        phase: "writing",
        stage: "writing",
        processed: 900,
        total: 900,
        overall_processed: 900,
      }),
      localStage: {
        id: "save",
        label: "Saving archive",
        unit: "bytes",
        completed: 512,
        total: 1_024,
        ticker: "512 bytes written",
      },
    });
    const view = buildTransferProgressView(saving, "export", 3_000);

    expect(view.overall?.segments.map((segment) => segment.state)).toEqual([
      "done",
      "done",
      "done",
      "active",
    ]);
    expect(view.stage?.label).toBe("Saving archive");
    expect(view.stage?.countText).toBe("512 / 1,024 bytes");
  });

  it("shows parts during split-set staging", () => {
    const staging = state({
      partCount: 3,
      overallTotal: 600,
      localStage: {
        id: "parts",
        label: "Staging parts",
        unit: "parts",
        completed: 2,
        total: 3,
        ticker: null,
      },
    });
    const view = buildTransferProgressView(staging, "import", 1_000, {
      stages: SET_IMPORT_STAGES,
    });

    expect(view.overall?.summary).toBe("2 of 3 parts");
    expect(view.overall?.segments[0]?.state).toBe("active");
    expect(view.stage?.countText).toBe("2 / 3 parts");
  });

  it("resets samples when the stage changes and keeps the heartbeat", () => {
    const first = applyProgressSnapshot(
      state(),
      snapshot({ phase: "reading", stage: "reading", processed: 10, total: 100 }),
      1_000,
    );
    expect(first.samples).toEqual([
      { at: 1_000, processed: 10, stage: "reading" },
    ]);
    expect(first.lastActivityAt).toBe(1_000);

    const second = applyProgressSnapshot(
      first,
      snapshot({ phase: "media", stage: "media", processed: 1, total: 10 }),
      2_000,
    );
    expect(second.samples).toEqual([
      { at: 2_000, processed: 1, stage: "media" },
    ]);
    expect(second.lastActivityAt).toBe(2_000);

    const unchanged = applyProgressSnapshot(
      second,
      snapshot({ phase: "media", stage: "media", processed: 1, total: 10 }),
      9_000,
    );
    expect(unchanged.lastActivityAt).toBe(2_000);
  });
});
