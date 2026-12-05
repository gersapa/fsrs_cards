import { describe, expect, it } from "vitest";

import type { RevisionSimulationJobOut } from "@fsrs-cards/api-client";

import {
  buildSimulatorProgressView,
  simulatorSamples,
} from "../src/panels/revisionSimulator/simulatorProgress";

function job(
  overrides: Partial<RevisionSimulationJobOut> = {},
): RevisionSimulationJobOut {
  return {
    job_id: "job-1",
    status: "running",
    phase: "Preparing",
    completed: 0,
    total: 0,
    progress: null,
    message: "Preparing the simulation",
    workers: 1,
    source: "synthetic",
    created_at: "2026-12-05T12:00:00Z",
    updated_at: "2026-12-05T12:00:01Z",
    stages: [],
    stage: {
      id: "prepare",
      label: "Preparing",
      detail: "Preparing",
      index: 0,
      count: 2,
      unit: null,
      completed: 0,
      total: 0,
      progress: null,
      current_done: 0,
      current_total: 0,
    },
    overall: {
      completed_stages: 0,
      total_stages: 2,
      progress: 0,
      unit: "stages",
    },
    cancel_requested: false,
    result: null,
    error: null,
    ...overrides,
  };
}

function strategy(
  index: number,
  state: "pending" | "active" | "done" | "error" | "cancelled",
  progress: number | null = null,
) {
  return {
    id: `strategy:${index}`,
    label: `Strategy ${index}`,
    index,
    count: 2,
    state,
    weight: 1,
    progress,
  };
}

describe("simulator progress view", () => {
  it("shows preparing above the pending strategy segments", () => {
    const view = buildSimulatorProgressView({
      job: job({
        stages: [strategy(1, "pending"), strategy(2, "pending")],
        phase: "Searching candidate policies",
        message: "Searching candidate policies",
      }),
      now: 1_000,
      startedAt: 0,
      endedAt: null,
      samples: [],
      lastActivityAt: 1_000,
      cancelling: false,
    });

    expect(view.overall?.summary).toBe("Preparing · 0 of 2 strategies");
    expect(view.overall?.segments).toHaveLength(2);
    expect(view.stage?.label).toBe("Preparing");
    expect(view.stage?.fraction).toBeNull();
  });

  it("maps the active strategy to the stage bar", () => {
    const view = buildSimulatorProgressView({
      job: job({
        stages: [strategy(1, "done", 1), strategy(2, "active", 0.5)],
        overall: {
          completed_stages: 1,
          total_stages: 2,
          progress: 0.5,
          unit: "stages",
        },
        stage: {
          id: "strategy:2",
          label: "regular fsrs",
          detail: "Strategy 2 of 2 · regular fsrs",
          index: 2,
          count: 2,
          unit: "work units",
          completed: 50,
          total: 100,
          progress: 0.5,
          current_done: 0,
          current_total: 0,
        },
        phase: "Strategy 2 of 2 · regular fsrs",
        message: "Strategy 2 of 2 · regular fsrs",
      }),
      now: 10_000,
      startedAt: 0,
      endedAt: null,
      samples: [
        { at: 6_000, processed: 10, stage: "strategy:2" },
        { at: 9_000, processed: 50, stage: "strategy:2" },
      ],
      lastActivityAt: 9_000,
      cancelling: false,
    });

    expect(view.overall?.summary).toBe("1 of 2 strategies");
    expect(view.stage?.label).toBe("regular fsrs");
    expect(view.stage?.countText).toBe("50 / 100 work units");
    expect(view.stage?.fraction).toBe(0.5);
    expect(view.stage?.etaText).toBe("~4s left");
    expect(view.stage?.stalled).toBe(false);
  });

  it("turns a terminal job into a completion summary", () => {
    const view = buildSimulatorProgressView({
      job: job({
        status: "succeeded",
        stages: [strategy(1, "done", 1), strategy(2, "done", 1)],
        overall: {
          completed_stages: 2,
          total_stages: 2,
          progress: 1,
          unit: "stages",
        },
        stage: {
          id: "strategy:2",
          label: "regular fsrs",
          detail: "Strategy 2 of 2 · regular fsrs",
          index: 2,
          count: 2,
          unit: "work units",
          completed: 100,
          total: 100,
          progress: 1,
          current_done: 0,
          current_total: 0,
        },
      }),
      now: 60_000,
      startedAt: 0,
      endedAt: 60_000,
      samples: [],
      lastActivityAt: 60_000,
      cancelling: false,
    });

    expect(view.completion?.title).toBe("Simulation complete");
    expect(view.completion?.detail).toContain("2 strategies");
    expect(view.completion?.detail).toContain("1m");
  });

  it("uses a warning completion when cancelled", () => {
    const view = buildSimulatorProgressView({
      job: job({
        status: "cancelled",
        stages: [strategy(1, "done", 1), strategy(2, "cancelled", null)],
      }),
      now: 30_000,
      startedAt: 0,
      endedAt: 30_000,
      samples: [],
      lastActivityAt: 30_000,
      cancelling: true,
    });

    expect(view.completion?.title).toBe("Simulation cancelled");
    expect(view.completion?.tone).toBe("warning");
  });

  it("collects samples only for determinate stages and resets on change", () => {
    const first = simulatorSamples(
      [],
      job({
        stage: {
          id: "strategy:1",
          label: "A",
          detail: "A",
          index: 1,
          count: 2,
          unit: "work units",
          completed: 10,
          total: 100,
          progress: 0.1,
          current_done: 0,
          current_total: 0,
        },
      }),
      1_000,
    );
    expect(first).toEqual([
      { at: 1_000, processed: 10, stage: "strategy:1" },
    ]);

    const reset = simulatorSamples(
      first,
      job({
        stage: {
          id: "strategy:2",
          label: "B",
          detail: "B",
          index: 2,
          count: 2,
          unit: "work units",
          completed: 5,
          total: 100,
          progress: 0.05,
          current_done: 0,
          current_total: 0,
        },
      }),
      2_000,
    );
    expect(reset).toEqual([
      { at: 2_000, processed: 5, stage: "strategy:2" },
    ]);
  });
});
