import type {
  ExamPlanOut,
  FsrsCardsClient,
  SessionStateOut,
} from "@fsrs-cards/api-client";
import { describe, expect, it, vi } from "vitest";

import type { WorkbenchEventBus } from "../src/shell/events";
import {
  autoRolloverRefreshReason,
  refreshPlanOnce,
  rolloverOptimizerSession,
  shouldRequestRollover,
} from "../src/shell/optimizerRollover";

function plan(overrides: Partial<ExamPlanOut> = {}): ExamPlanOut {
  return {
    plan_id: "plan-1",
    status: "feasible",
    stale: false,
    next_action: {
      card_id: "card-1",
      priority: 1,
      estimated_marginal_gain: 0.1,
      due_at: null,
    },
    budget: {
      study_date: "2026-11-23",
      attempts_used: 0,
      attempts_allowed: 10,
      remaining: 10,
      completed_reviews: 0,
    },
    ...overrides,
  } as unknown as ExamPlanOut;
}

function session(
  mode: "optimizer" | "normal",
  coverage: Record<string, unknown> = {},
): SessionStateOut {
  return {
    session: {
      session_id: "session-1",
      mode,
      status: "active",
      coverage,
    },
    counts: { planned: 0, reviewed: 0, skipped: 0, remaining: 0 },
    items: [],
    next_item_id: null,
  } as unknown as SessionStateOut;
}

function makeClient(overrides: Record<string, unknown> = {}) {
  return {
    getActiveSession: vi.fn(async () => session("optimizer")),
    endSession: vi.fn(async () => session("optimizer")),
    getLatestExamPlan: vi.fn(async () => plan()),
    rollingReplanExamPlan: vi.fn(async () => plan()),
    startSession: vi.fn(async () => session("optimizer")),
    ...overrides,
  };
}

function makeEvents() {
  const emit = vi.fn();
  return { events: { emit } as unknown as WorkbenchEventBus, emit };
}

function exhaustedPlan(): ExamPlanOut {
  const base = plan();
  return plan({
    budget: { ...(base.budget as NonNullable<ExamPlanOut["budget"]>), remaining: 0 },
  });
}

describe("optimizer rollover helpers", () => {
  it("refreshes stale or empty plans but not an exhausted budget", () => {
    expect(autoRolloverRefreshReason(plan({ stale: true }))).toBe("stale");
    expect(autoRolloverRefreshReason(plan({ next_action: null }))).toBe(
      "no_action",
    );
    expect(autoRolloverRefreshReason(exhaustedPlan())).toBeNull();
    expect(autoRolloverRefreshReason(plan())).toBeNull();
    expect(autoRolloverRefreshReason(null)).toBeNull();
  });

  it("requests a rollover only for an enabled optimizer expiry", () => {
    const base = {
      code: "optimizer_session_expired",
      enabled: true,
      sessionMode: "optimizer",
      sessionId: "session-1",
    };
    expect(shouldRequestRollover(base)).toBe(true);
    expect(shouldRequestRollover({ ...base, code: "other" })).toBe(false);
    expect(shouldRequestRollover({ ...base, enabled: false })).toBe(false);
    expect(shouldRequestRollover({ ...base, sessionMode: "normal" })).toBe(
      false,
    );
    expect(shouldRequestRollover({ ...base, sessionId: null })).toBe(false);
  });

  it("ends, refreshes once, and starts a new optimizer session", async () => {
    const client = makeClient({
      getLatestExamPlan: vi.fn(async () => plan({ stale: true })),
    });
    const { events, emit } = makeEvents();

    const outcome = await rolloverOptimizerSession(
      client as unknown as FsrsCardsClient,
      events,
    );

    expect(client.endSession).toHaveBeenCalledWith("session-1", {
      reason: "optimizer_rollover",
    });
    expect(client.rollingReplanExamPlan).toHaveBeenCalledTimes(1);
    expect(client.startSession).toHaveBeenCalledWith(
      expect.objectContaining({ optimizer: true }),
    );
    expect(outcome.kind).toBe("started");
    expect(emit).toHaveBeenCalledWith("session.ended", {
      sessionId: "session-1",
      status: "ended",
    });
    expect(emit).toHaveBeenCalledWith("session.started", {
      sessionId: "session-1",
    });
  });

  it("does not replan an exhausted budget during an automatic rollover", async () => {
    const client = makeClient({
      getLatestExamPlan: vi.fn(async () => exhaustedPlan()),
    });
    const { events } = makeEvents();

    const outcome = await rolloverOptimizerSession(
      client as unknown as FsrsCardsClient,
      events,
    );

    expect(client.rollingReplanExamPlan).not.toHaveBeenCalled();
    expect(client.startSession).toHaveBeenCalledTimes(1);
    expect(outcome.kind).toBe("started");
  });

  it("allows the user-initiated path to refresh an exhausted budget", async () => {
    const client = makeClient({
      getLatestExamPlan: vi.fn(async () => exhaustedPlan()),
    });
    const { events } = makeEvents();

    await refreshPlanOnce(client as unknown as FsrsCardsClient, events, exhaustedPlan(), {
      allowBudgetExhausted: true,
    });

    expect(client.rollingReplanExamPlan).toHaveBeenCalledTimes(1);
  });

  it("reports a normal-session fallback with the typed reason", async () => {
    const client = makeClient({
      startSession: vi.fn(async () =>
        session("normal", { optimizer_fallback: "plan_not_actionable" }),
      ),
    });
    const { events } = makeEvents();

    const outcome = await rolloverOptimizerSession(
      client as unknown as FsrsCardsClient,
      events,
    );

    expect(outcome.kind).toBe("fallback");
    expect(outcome.reason).toBe("plan_not_actionable");
  });

  it("falls back to a normal session when the refresh fails", async () => {
    const client = makeClient({
      getLatestExamPlan: vi.fn(async () => plan({ stale: true })),
      rollingReplanExamPlan: vi.fn(async () => {
        throw new Error("refresh failed");
      }),
      startSession: vi.fn(async () => session("normal")),
    });
    const { events } = makeEvents();

    const outcome = await rolloverOptimizerSession(
      client as unknown as FsrsCardsClient,
      events,
    );

    expect(outcome.kind).toBe("fallback");
    expect(outcome.reason).toBe("optimizer_refresh_failed");
    expect(client.startSession).toHaveBeenCalledWith(
      expect.objectContaining({ optimizer: false }),
    );
  });
});
