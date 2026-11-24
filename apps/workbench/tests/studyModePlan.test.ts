import { describe, expect, it } from "vitest";

import { type ExamPlanOut } from "@fsrs-cards/api-client";

import {
  examModeDescription,
  examModeReady,
  fallbackText,
  needsPlanRefresh,
  planRefreshReason,
  refreshHint,
  rolloverHint,
} from "../src/shell/studyModePlan";

function plan(overrides: Partial<ExamPlanOut> = {}): ExamPlanOut {
  return {
    plan_id: "plan",
    status: "feasible",
    stale: false,
    next_action: {
      card_id: "card",
      priority: 1,
      estimated_marginal_gain: 0.1,
      due_at: null,
    },
    budget: null,
    ...overrides,
  } as ExamPlanOut;
}

describe("study mode exam availability", () => {
  it("stays startable with an existing plan and refreshes only when needed", () => {
    expect(examModeReady(null)).toBe(false);
    expect(examModeReady(plan({ stale: true }))).toBe(true);
    expect(examModeReady(plan({ next_action: null }))).toBe(true);
    expect(examModeReady(plan())).toBe(true);
    expect(examModeReady(null, true)).toBe(true);
    expect(
      examModeReady(
        plan({
          budget: {
            study_date: "2026-11-23",
            attempts_used: 5,
            attempts_allowed: 5,
            remaining: 0,
            completed_reviews: 5,
          },
        }),
      ),
    ).toBe(true);
  });

  it("decides the single refresh before starting", () => {
    expect(planRefreshReason(null)).toBeNull();
    expect(planRefreshReason(plan())).toBeNull();
    expect(planRefreshReason(plan({ stale: true }))).toBe("stale");
    expect(planRefreshReason(plan({ next_action: null }))).toBe("no_action");
    expect(
      planRefreshReason(
        plan({
          budget: {
            study_date: "2026-11-23",
            attempts_used: 5,
            attempts_allowed: 5,
            remaining: 0,
            completed_reviews: 5,
          },
        }),
      ),
    ).toBe("budget_exhausted");
    expect(needsPlanRefresh(plan({ stale: true }))).toBe(true);
    expect(needsPlanRefresh(plan())).toBe(false);
  });

  it("explains the disabled and refresh states", () => {
    expect(examModeDescription(null, false)).toContain("Checking");
    expect(examModeDescription(null, true)).toContain("Create an exam plan");
    expect(examModeDescription(plan({ stale: true }), true)).toContain("stale");
    expect(examModeDescription(plan({ next_action: null }), true)).toContain(
      "no actions",
    );
    expect(examModeDescription(plan(), true)).toContain("plan order");
    expect(examModeDescription(null, true, true)).toContain("Resume");
    expect(refreshHint("stale")).toContain("refreshes it once");
    expect(rolloverHint()).toContain("study day changed");
  });

  it("maps fallback reasons and keeps an unknown reason readable", () => {
    expect(fallbackText("budget_exhausted")).toContain("budget is used");
    expect(fallbackText("stale")).toContain("Replan");
    expect(fallbackText("optimizer_refresh_failed")).toContain(
      "could not refresh",
    );
    expect(fallbackText("optimizer_rollover_failed")).toContain(
      "study day changed",
    );
    expect(fallbackText(undefined)).toContain("normal queue");
    expect(fallbackText("future_reason")).toContain("normal queue");
  });
});
