import type { ExamPlanOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  advisoryText,
  buildCreateExamPlan,
  defaultExamAt,
  summarizePlan,
  toIsoInstant,
} from "../src/panels/examPlanner/examPlannerModel";

describe("exam planner model", () => {
  it("defaults the exam two weeks out at 09:00 local", () => {
    const value = defaultExamAt(new Date(2026, 10, 23, 14, 30, 0));
    expect(value).toBe("2026-12-07T09:00");
  });

  it("converts a datetime-local value to an ISO instant", () => {
    expect(toIsoInstant("2026-12-07T09:00")).toMatch(
      /^2026-12-07T\d{2}:00:00\.000Z$/,
    );
    expect(toIsoInstant("")).toBeNull();
    expect(toIsoInstant("not-a-date")).toBeNull();
  });

  it("builds a create request with the selected decks", () => {
    const built = buildCreateExamPlan({
      examAt: "2026-12-07T09:00",
      startDay: "2026-12-01",
      dailyAttemptCap: "250",
      optimizer: "monte_carlo",
      deckIds: ["deck-1"],
      now: new Date(2026, 10, 24, 10, 0, 0),
    });
    expect(built.ok).toBe(true);
    if (!built.ok) {
      return;
    }
    expect(built.body.daily_attempt_cap).toBe(250);
    expect(built.body.optimizer).toBe("monte_carlo");
    expect(built.body.scope?.deck_ids).toEqual(["deck-1"]);
  });

  it("explains advisory fallback reasons", () => {
    expect(advisoryText(null)).toBeNull();
    expect(advisoryText("budget_exhausted")).toContain(
      "Normal review still works",
    );
    expect(advisoryText("stale")).toContain("Replan");
  });

  it("summarizes days and predictions", () => {
    const plan = {
      days: [
        {
          study_date: "2026-12-01",
          actions: [
            { card_id: "a", plan_order: 1, estimated_marginal_gain: 0.1 },
            { card_id: "b", plan_order: 2, estimated_marginal_gain: 0.1 },
          ],
          expected_attempts: 2,
          attempt_cap: 100,
          remaining_budget: 98,
        },
        {
          study_date: "2026-12-02",
          actions: [
            { card_id: "c", plan_order: 1, estimated_marginal_gain: 0.1 },
          ],
          expected_attempts: 1,
          attempt_cap: 100,
          remaining_budget: 99,
        },
      ],
      predictions: {
        optimized_weighted_recall: 12.5,
        delta_weighted_recall: 0.75,
        eligible_cards: 3,
      },
    } as unknown as ExamPlanOut;

    expect(summarizePlan(plan)).toEqual({
      dayCount: 2,
      actionCount: 3,
      expectedAttempts: 3,
      weightedRecall: 12.5,
      deltaRecall: 0.75,
      eligibleCards: 3,
    });
  });
});
