import { describe, expect, it } from "vitest";

import {
  advanceMonotonic,
  assessStall,
  buildCompletion,
  countLabel,
  estimateThroughput,
  formatElapsed,
  formatEta,
  mergeSample,
  progressFraction,
  resolveSegmentSizes,
  throttleLiveMessage,
  type LiveMessageState,
  type StageSegment,
} from "../src/shell/progress/stageProgress";

function segment(overrides: Partial<StageSegment> = {}): StageSegment {
  return {
    id: "stage",
    label: "Stage",
    state: "pending",
    ...overrides,
  };
}

describe("staged progress model", () => {
  it("uses proportional sizes only when every weight is positive", () => {
    const sized = resolveSegmentSizes([
      segment({ id: "a", weight: 1 }),
      segment({ id: "b", weight: 3 }),
    ]);
    expect(sized.map((item) => item.flexGrow)).toEqual([2_500, 7_500]);

    const equal = resolveSegmentSizes([
      segment({ id: "a", weight: 1 }),
      segment({ id: "b" }),
    ]);
    expect(equal.map((item) => item.flexGrow)).toEqual([1, 1]);
  });

  it("keeps completed work monotonic when a total grows", () => {
    const first = advanceMonotonic(null, {
      stageId: "notes",
      completed: 40,
      total: 100,
      fraction: null,
    });
    expect(first.fraction).toBeCloseTo(0.4);

    const grown = advanceMonotonic(first, {
      stageId: "notes",
      completed: 30,
      total: 200,
      fraction: null,
    });
    expect(grown.completed).toBe(40);
    expect(grown.fraction).toBeCloseTo(0.2);

    const nextStage = advanceMonotonic(grown, {
      stageId: "media",
      completed: 0,
      total: 10,
      fraction: null,
    });
    expect(nextStage.completed).toBe(0);
    expect(nextStage.fraction).toBe(0);
  });

  it("resets samples on a stage change and ignores stale samples", () => {
    const first = mergeSample([], { at: 1_000, processed: 10, stage: "a" });
    const second = mergeSample(first, { at: 2_000, processed: 20, stage: "a" });
    expect(second).toHaveLength(2);

    const stale = mergeSample(second, { at: 1_500, processed: 15, stage: "a" });
    expect(stale).toHaveLength(2);

    const changed = mergeSample(second, {
      at: 3_000,
      processed: 5,
      stage: "b",
    });
    expect(changed).toEqual([{ at: 3_000, processed: 5, stage: "b" }]);
  });

  it("estimates throughput after two seconds and a positive rate", () => {
    const samples = [
      { at: 0, processed: 0, stage: "notes" },
      { at: 2_000, processed: 100, stage: "notes" },
    ];
    const rate = estimateThroughput(samples, 2_000, 500, 100);
    expect(rate?.perSecond).toBe(50);
    expect(rate?.remainingSeconds).toBe(8);

    expect(
      estimateThroughput(samples, 2_000, null, 100)?.remainingSeconds,
    ).toBeNull();
    expect(
      estimateThroughput([samples[0]!], 2_000, 500, 100),
    ).toBeNull();
  });

  it("formats counts, fractions, and elapsed time", () => {
    expect(countLabel(342, 1_200, "records")).toBe("342 / 1,200 records");
    expect(countLabel(342, null, "records")).toBe("342 records");
    expect(progressFraction(3, 2)).toBe(1);
    expect(progressFraction(1, 0)).toBeNull();
    expect(formatEta(9)).toBe("~9s");
    expect(formatEta(80)).toBe("~1m 20s");
    expect(formatElapsed(80_000)).toBe("1m 20s");
  });

  it("assesses stalls only while active and after a heartbeat", () => {
    expect(assessStall(null, 20_000, true)).toEqual({
      stalled: false,
      silentSeconds: 0,
    });
    expect(assessStall(10_000, 20_000, false).stalled).toBe(false);
    expect(assessStall(10_000, 20_000, true)).toEqual({
      stalled: false,
      silentSeconds: 10,
    });
    expect(assessStall(0, 20_000, true)).toEqual({
      stalled: true,
      silentSeconds: 20,
    });
  });

  it("builds success, cancelled, and failed summaries", () => {
    expect(
      buildCompletion({
        kind: "simulation",
        outcome: "succeeded",
        strategies: 4,
        elapsedMs: 102_000,
      }),
    ).toEqual({
      tone: "success",
      title: "Simulation complete",
      detail: "4 strategies · in 1m 42s",
    });

    expect(
      buildCompletion({ kind: "import", outcome: "cancelled", records: 342 }),
    ).toMatchObject({ tone: "warning", title: "Import cancelled" });

    expect(
      buildCompletion({
        kind: "export",
        outcome: "failed",
        message: "Disk full",
      }),
    ).toEqual({
      tone: "danger",
      title: "Export failed",
      detail: "Disk full",
    });
  });

  it("throttles live announcements", () => {
    const initial: LiveMessageState = { text: "Reading", at: 1_000 };
    expect(throttleLiveMessage(initial, "Reading", 2_000)).toEqual({
      state: initial,
      changed: false,
    });
    expect(throttleLiveMessage(initial, "Importing", 1_500)).toEqual({
      state: initial,
      changed: false,
    });
    const announced = throttleLiveMessage(initial, "Importing", 2_100);
    expect(announced.changed).toBe(true);
    expect(announced.state).toEqual({ text: "Importing", at: 2_100 });
  });
});
