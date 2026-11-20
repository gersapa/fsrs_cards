import { describe, expect, it } from "vitest";

import {
  BUILD_THRESHOLD,
  EMPTY_COUNTS,
  IDLE_STATE,
  buildReason,
  chipFor,
  clampWriteThroughQueue,
  decideAutoAction,
  effectiveLastActivity,
  estimateBuildMinutes,
  shouldQueueWriteThrough,
  type AutoDecisionInput,
  type SemanticIndexState,
} from "../src/shell/semanticIndexPolicy";

const counts = (stale: number, modelId = "model") => ({
  ...EMPTY_COUNTS,
  available: true,
  modelId,
  indexed: 10 - stale,
  total: 10,
  stale,
});

function input(patch: Partial<AutoDecisionInput> = {}): AutoDecisionInput {
  return {
    now: 100_000,
    lastActivityAt: 0,
    sharedActivityAt: 0,
    idleMs: 60_000,
    autoEnabled: true,
    available: true,
    sessionActive: false,
    stale: 4,
    buildReason: null,
    running: false,
    budgetExhausted: false,
    ...patch,
  };
}

function state(patch: Partial<SemanticIndexState> = {}): SemanticIndexState {
  return {
    ...IDLE_STATE,
    phase: "idle",
    counts: counts(4),
    ...patch,
  };
}

describe("estimateBuildMinutes", () => {
  it("rounds up from a conservative rate and never reports zero for work", () => {
    expect(estimateBuildMinutes(0)).toBe(0);
    expect(estimateBuildMinutes(1)).toBe(1);
    expect(estimateBuildMinutes(600)).toBe(1);
    expect(estimateBuildMinutes(601)).toBe(2);
    expect(estimateBuildMinutes(1_000)).toBe(2);
  });
});

describe("buildReason", () => {
  it("prefers a changed model over a backlog", () => {
    expect(buildReason(counts(2, "new-model"), "old-model")).toBe("model");
    expect(buildReason(counts(BUILD_THRESHOLD), "model")).toBe("backlog");
    expect(buildReason(counts(BUILD_THRESHOLD - 1), "model")).toBeNull();
    expect(buildReason({ ...counts(1), available: false }, "old")).toBeNull();
  });
});

describe("effectiveLastActivity", () => {
  it("uses the most recent activity from any tab", () => {
    expect(effectiveLastActivity(10, 20)).toBe(20);
    expect(effectiveLastActivity(30, 20)).toBe(30);
  });
});

describe("decideAutoAction", () => {
  it("starts only when enabled, available, idle, session-free, and not building", () => {
    expect(decideAutoAction(input())).toBe("start");
    expect(decideAutoAction(input({ autoEnabled: false }))).toBe("disabled");
    expect(decideAutoAction(input({ available: false }))).toBe("unavailable");
    expect(decideAutoAction(input({ running: true }))).toBe("running");
    expect(decideAutoAction(input({ buildReason: "backlog" }))).toBe(
      "pending-build",
    );
    expect(decideAutoAction(input({ sessionActive: true }))).toBe(
      "blocked-session",
    );
    expect(decideAutoAction(input({ stale: 0 }))).toBe("up-to-date");
    expect(decideAutoAction(input({ budgetExhausted: true }))).toBe(
      "wait-budget",
    );
  });

  it("waits for the idle threshold using the shared activity clock", () => {
    expect(decideAutoAction(input({ now: 59_999 }))).toBe("wait-activity");
    expect(
      decideAutoAction(input({ now: 100_000, sharedActivityAt: 50_000 })),
    ).toBe("wait-activity");
    expect(
      decideAutoAction(input({ now: 100_000, sharedActivityAt: 30_000 })),
    ).toBe("start");
  });
});

describe("chipFor", () => {
  it("describes the important states and hides when current", () => {
    expect(chipFor({ ...state(), phase: "unavailable" }, true)).toBeNull();
    expect(chipFor(state({ phase: "error" }), true)?.tone).toBe("error");
    expect(chipFor(state({ phase: "pendingBuild" }), true)?.tone).toBe("warn");
    expect(chipFor(state({ phase: "blocked" }), true)?.label).toContain(
      "another window",
    );
    expect(chipFor(state({ phase: "running" }), true)?.label).toContain(
      "Indexing",
    );
    expect(
      chipFor(state({ phase: "paused", pauseReason: "session" }), true)?.label,
    ).toContain("review");
    expect(chipFor(state({ phase: "paused", pauseReason: "budget" }), true)?.label).toBe(
      "Index paused",
    );
    expect(chipFor(state({ phase: "idle", counts: counts(0) }), true)).toBeNull();
    expect(chipFor(state({ phase: "idle", counts: counts(0) }), false)).toBeNull();
    expect(chipFor(state({ phase: "idle", counts: counts(3) }), true)?.label).toBe(
      "3 notes pending",
    );
  });
});

describe("write-through helpers", () => {
  it("queues only while retrieval is available and no session is active", () => {
    expect(shouldQueueWriteThrough(true, false)).toBe(true);
    expect(shouldQueueWriteThrough(true, true)).toBe(false);
    expect(shouldQueueWriteThrough(false, false)).toBe(false);
  });

  it("dedupes and caps the pending queue", () => {
    expect(clampWriteThroughQueue(["a", "a", "b"])).toEqual(["a", "b"]);
    const many = Array.from({ length: 300 }, (_, index) => `n${index}`);
    expect(clampWriteThroughQueue(many)).toHaveLength(200);
  });
});
