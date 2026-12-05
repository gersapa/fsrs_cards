import { afterEach, describe, expect, it, vi } from "vitest";

import type { FszcProgress } from "@fsrs-cards/api-client";

import {
  buildProgressView,
  formatCount,
  formatEta,
  overallProcessed,
  progressPercent,
  startProgressPolling,
  throughput,
  type FszcProgressState,
} from "../src/panels/transfer/fszcProgress";

function snapshot(overrides: Partial<FszcProgress> = {}): FszcProgress {
  return {
    phase: "notes",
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

function state(
  overrides: Partial<FszcProgressState> = {},
): FszcProgressState {
  return {
    partIndex: 0,
    partCount: 1,
    baseProcessed: 0,
    overallTotal: 1_200,
    snapshot: snapshot({ processed: 342, total: 1_200 }),
    cancelling: false,
    failure: null,
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("fszc progress view", () => {
  it("formats counts with separators and clamps the percentage", () => {
    expect(formatCount(1200)).toBe("1,200");
    expect(progressPercent(342, 1_200)).toBe(28);
    expect(progressPercent(0, 0)).toBe(0);
    expect(progressPercent(3, 2)).toBe(100);
  });

  it("aggregates records from finished parts", () => {
    const value = state({
      partIndex: 1,
      partCount: 3,
      baseProcessed: 400,
      overallTotal: 1_200,
      snapshot: snapshot({ processed: 50, total: 400 }),
    });
    expect(overallProcessed(value)).toBe(450);
    const view = buildProgressView(value);
    expect(view.count).toBe("450 / 1,200 records");
    expect(view.percent).toBe(38);
    expect(view.title).toBe("Importing records");
    expect(view.ticker).toBeNull();
  });

  it("shows an indeterminate uploading state before the first snapshot", () => {
    const view = buildProgressView(
      state({ snapshot: null, baseProcessed: 0 }),
    );
    expect(view.title).toBe("Uploading container…");
    expect(view.indeterminate).toBe(true);
    expect(view.percent).toBeNull();
  });

  it("uses media counts during the media phase", () => {
    const view = buildProgressView(
      state({
        snapshot: snapshot({
          phase: "media",
          processed: 12,
          total: 48,
          current: "stem.png",
        }),
      }),
    );
    expect(view.title).toBe("Preparing media");
    expect(view.count).toBe("12 / 48 media");
    expect(view.percent).toBe(25);
    expect(view.ticker).toBe("stem.png");
  });

  it("marks completion, cancellation, and failure", () => {
    const done = buildProgressView(
      state({ snapshot: snapshot({ phase: "done", done: true }) }),
    );
    expect(done.title).toBe("Import complete");
    expect(done.percent).toBe(100);
    expect(done.tone).toBe("success");

    const cancelled = buildProgressView(
      state({
        snapshot: snapshot({
          phase: "cancelled",
          done: true,
          cancelled: true,
          processed: 431,
        }),
      }),
    );
    expect(cancelled.title).toBe("Import cancelled");
    expect(cancelled.tone).toBe("warning");
    expect(cancelled.percent).toBe(36);

    const failed = buildProgressView(
      state({
        snapshot: snapshot({ phase: "failed", done: true }),
        failure: "Network error",
      }),
    );
    expect(failed.title).toBe("Import failed");
    expect(failed.tone).toBe("danger");
    expect(failed.ticker).toBe("Network error");
  });

  it("does not divide by an unknown total", () => {
    const view = buildProgressView(
      state({
        overallTotal: 0,
        snapshot: snapshot({ processed: 4, total: 0 }),
      }),
    );
    expect(view.count).toBe("4 records");
    expect(view.percent).toBeNull();
  });
});

describe("throughput", () => {
  it("computes a rate and remaining time from a fresh window", () => {
    const result = throughput(
      [
        { at: 1_000, processed: 100 },
        { at: 3_000, processed: 300 },
        { at: 5_000, processed: 500 },
      ],
      5_000,
      1_200,
      500,
    );
    expect(result).not.toBeNull();
    expect(result?.perSecond).toBe(100);
    expect(result?.remainingSeconds).toBe(7);
  });

  it("ignores stale samples and short windows", () => {
    expect(
      throughput([{ at: 1_000, processed: 10 }], 2_000, 100, 10),
    ).toBeNull();
    expect(
      throughput(
        [
          { at: 1_000, processed: 10 },
          { at: 10_000, processed: 50 },
        ],
        10_000,
        100,
        50,
      ),
    ).toBeNull();
  });

  it("formats an ETA", () => {
    expect(formatEta(8)).toBe("~8s");
    expect(formatEta(80)).toBe("~1m 20s");
    expect(formatEta(3_900)).toBe("~1h 5m");
  });
});

describe("progress polling", () => {
  it("stops after a done snapshot", async () => {
    vi.useFakeTimers();
    const fetchSnapshot = vi
      .fn()
      .mockResolvedValueOnce(snapshot({ phase: "notes", processed: 2 }))
      .mockResolvedValueOnce(snapshot({ phase: "done", done: true }));
    const updates: FszcProgress[] = [];
    const stop = startProgressPolling(
      fetchSnapshot,
      "progress-id",
      (value) => updates.push(value),
      250,
    );

    await vi.advanceTimersByTimeAsync(0);
    expect(updates).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(250);
    expect(updates).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fetchSnapshot).toHaveBeenCalledTimes(2);
    stop();
  });

  it("keeps polling after a 404-style failure", async () => {
    vi.useFakeTimers();
    const fetchSnapshot = vi
      .fn()
      .mockRejectedValueOnce(new Error("not found"))
      .mockResolvedValueOnce(snapshot({ phase: "notes", processed: 1 }))
      .mockResolvedValueOnce(snapshot({ phase: "done", done: true }));
    const updates: FszcProgress[] = [];
    startProgressPolling(
      fetchSnapshot,
      "progress-id",
      (value) => updates.push(value),
      250,
    );

    await vi.advanceTimersByTimeAsync(0);
    expect(updates).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(250);
    expect(updates).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(250);
    expect(updates).toHaveLength(2);
  });

  it("stops when the returned stop function is called", async () => {
    vi.useFakeTimers();
    const fetchSnapshot = vi
      .fn()
      .mockResolvedValue(snapshot({ phase: "notes", processed: 1 }));
    const stop = startProgressPolling(
      fetchSnapshot,
      "progress-id",
      () => {},
      250,
    );
    await vi.advanceTimersByTimeAsync(0);
    stop();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
  });
});
