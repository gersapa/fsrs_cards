import { describe, expect, it } from "vitest";

import {
  isNewerQueueState,
  isTerminalLiveReplanReason,
  liveReplanDecision,
  liveReplanHint,
  OPTIMIZER_LIVE_REPLAN_MAX_AGE_MS,
} from "../src/shell/optimizerLiveReplan";

const NOW = Date.parse("2026-11-25T10:00:00Z");

function decision(overrides: Record<string, unknown> = {}) {
  return liveReplanDecision({
    enabled: true,
    status: "active",
    attemptsSinceReplan: 0,
    remaining: 5,
    queuePlanCreatedAt: "2026-11-25T09:55:00Z",
    interval: 10,
    now: NOW,
    ...overrides,
  });
}

describe("liveReplanDecision", () => {
  it("stays quiet when disabled, inactive, exhausted, or in flight", () => {
    expect(decision({ enabled: false })).toBeNull();
    expect(decision({ status: "ended" })).toBeNull();
    expect(decision({ remaining: 0 })).toBeNull();
    expect(decision({ inFlight: true })).toBeNull();
  });

  it("triggers on the attempt interval", () => {
    expect(decision({ attemptsSinceReplan: 9 })).toBeNull();
    expect(decision({ attemptsSinceReplan: 10 })).toBe("attempts");
  });

  it("triggers on age only after an attempt", () => {
    const old = new Date(NOW - OPTIMIZER_LIVE_REPLAN_MAX_AGE_MS).toISOString();
    expect(decision({ attemptsSinceReplan: 0, queuePlanCreatedAt: old })).toBeNull();
    expect(decision({ attemptsSinceReplan: 1, queuePlanCreatedAt: old })).toBe("age");
  });

  it("does not age-trigger a fresh plan", () => {
    expect(decision({ attemptsSinceReplan: 1 })).toBeNull();
  });
});

describe("isNewerQueueState", () => {
  it("accepts only a higher revision", () => {
    expect(isNewerQueueState(1, 2)).toBe(true);
    expect(isNewerQueueState(2, 2)).toBe(false);
    expect(isNewerQueueState(2, 1)).toBe(false);
    expect(isNewerQueueState(null, 0)).toBe(true);
    expect(isNewerQueueState(0, null)).toBe(false);
  });
});

describe("liveReplanHint", () => {
  it("maps known reasons and ignores unknown ones", () => {
    expect(liveReplanHint("budget_exhausted")).toContain("budget");
    expect(liveReplanHint("compute_failed")).toContain("could not refresh");
    expect(liveReplanHint("other")).toBeNull();
    expect(liveReplanHint(null)).toBeNull();
  });

  it("marks terminal reasons", () => {
    expect(isTerminalLiveReplanReason("budget_exhausted")).toBe(true);
    expect(isTerminalLiveReplanReason("day_changed")).toBe(true);
    expect(isTerminalLiveReplanReason("session_changed")).toBe(false);
  });
});
