import { describe, expect, it } from "vitest";

import {
  buildCompareRequest,
  buildPolicyPlanRequest,
  DEFAULT_COMPARISON_POLICIES,
  formatAttempts,
  formatSeconds,
  formatSigned,
  formatTimePair,
  formatUncertainty,
  isActionablePolicyStatus,
  POLICY_LABELS,
  selectablePolicyRows,
  summarizePolicyComparison,
} from "../src/panels/examPlanner/PolicyComparisonSection";

function policyResult(policy: string, recall: number) {
  return {
    policy,
    status: "feasible",
    weighted_recall: recall,
    unweighted_recall: recall,
    mean_terminal_recall: recall,
    attempts_used: 10,
    attempts_allowed: 100,
    time_used_seconds: 300,
    time_allowed_seconds: 600,
    uncertainty: {
      method: "paired_index",
      sample_count: 10,
      standard_error: 0.012,
      ci_low: 0.7,
      ci_high: 0.76,
      level: 0.95,
      paired: true,
    },
  };
}

describe("policy comparison model", () => {
  it("maps the four policy results into labelled rows", () => {
    const summary = summarizePolicyComparison({
      evaluation_rollouts: 10,
      policy_results: DEFAULT_COMPARISON_POLICIES.map((policy, index) =>
        policyResult(policy, 0.7 + index / 100),
      ),
      comparisons: {
        optimized_vs_regular: {
          name: "optimized_vs_regular",
          left: "FULLY_OPTIMIZED",
          right: "REGULAR_FSRS",
          difference: 0.031,
          relative: 0.04,
          uncertainty: {
            method: "paired_index",
            sample_count: 10,
            standard_error: 0.005,
            ci_low: 0.02,
            ci_high: 0.042,
            level: 0.95,
            paired: true,
          },
        },
      },
    });

    expect(summary.results).toHaveLength(4);
    expect(summary.evaluationRollouts).toBe(10);
    expect(summary.results.map((row) => row.policy)).toEqual([
      ...DEFAULT_COMPARISON_POLICIES,
    ]);
    const [noReviews, regular] = summary.results;
    expect(regular?.label).toBe("Regular FSRS");
    expect(noReviews?.attemptsUsed).toBe(10);
    expect(noReviews?.attemptsAllowed).toBe(100);
    expect(noReviews?.standardError).toBe(0.012);
    expect(summary.primary).toEqual({
      difference: 0.031,
      relative: 0.04,
      standardError: 0.005,
      ciLow: 0.02,
      ciHigh: 0.042,
    });
  });

  it("tolerates a missing or malformed payload", () => {
    expect(summarizePolicyComparison(null)).toEqual({
      results: [],
      primary: null,
      evaluationRollouts: null,
    });
    expect(summarizePolicyComparison({ policy_results: "nope" })).toEqual({
      results: [],
      primary: null,
      evaluationRollouts: null,
    });
    expect(
      summarizePolicyComparison({ policy_results: [{ policy: "" }] }),
    ).toEqual({ results: [], primary: null, evaluationRollouts: null });
    expect(
      summarizePolicyComparison({
        policy_results: [],
        comparisons: { optimized_vs_regular: { difference: null } },
      }),
    ).toEqual({ results: [], primary: null, evaluationRollouts: null });
  });

  it("formats attempts, time, uncertainty, and signed differences", () => {
    expect(formatAttempts(12, 100)).toBe("12 / 100");
    expect(formatAttempts(12, null)).toBe("12 (no cap)");
    expect(formatSeconds(45)).toBe("45 s");
    expect(formatSeconds(300)).toBe("5.0 min");
    expect(formatSeconds(null)).toBe("—");
    expect(formatTimePair(300, 600)).toBe("5.0 min / 10.0 min");
    expect(formatTimePair(null, null)).toBe("—");
    expect(formatUncertainty(0.012, 0.7, 0.76)).toBe(
      "SE 0.012 · 95% CI 0.700 to 0.760",
    );
    expect(formatUncertainty(null, null, null)).toBe("—");
    expect(formatSigned(0.031)).toBe("+0.031");
    expect(formatSigned(-0.012)).toBe("-0.012");
  });

  const BASE = {
    examAt: "2026-12-07T09:00",
    startDay: "2026-12-01",
    dailyAttemptCap: "250",
    optimizer: "greedy" as const,
    deckIds: [] as string[],
    now: new Date(2026, 10, 24, 10, 0, 0),
  };

  it("builds a compare request from the planner calendar state", () => {
    const built = buildCompareRequest({
      ...BASE,
      optimizer: "monte_carlo",
      deckIds: ["deck-1"],
    });

    expect(built.ok).toBe(true);
    if (!built.ok) {
      return;
    }
    const body = built.body;
    expect(body.daily_attempt_cap).toBe(250);
    expect(body.optimizer).toBe("monte_carlo");
    expect(body.scope?.deck_ids).toEqual(["deck-1"]);
    expect(body.policies).toEqual([...DEFAULT_COMPARISON_POLICIES]);
    expect(body.evaluation_rollouts).toBe(10);
    expect(body.search_rollouts).toBe(1);
    expect(body.evaluation_seed).toBe(0);
    expect(body.personalized_model).toBe(false);
    expect(body.plan_start_at).not.toBeNull();
    expect(body).not.toHaveProperty("daily_time_cap_seconds");
    expect(body).not.toHaveProperty("total_time_cap_seconds");
    expect(
      buildCompareRequest({ ...BASE, examAt: "" }).ok,
    ).toBe(false);
  });

  it("carries the personalized model opt-in into the comparison request", () => {
    const built = buildCompareRequest({
      ...BASE,
      personalizedModel: true,
    });

    expect(built.ok).toBe(true);
    if (!built.ok) {
      return;
    }
    expect(built.body.personalized_model).toBe(true);
  });

  it("carries a stored grade model id into the comparison request", () => {
    const built = buildCompareRequest({
      ...BASE,
      gradeModelArtifactId: "artifact-1",
    });

    expect(built.ok).toBe(true);
    if (!built.ok) {
      return;
    }
    expect(built.body.grade_model_artifact_id).toBe("artifact-1");
  });

  it("expands weekday caps into the comparison request", () => {
    const built = buildCompareRequest({
      ...BASE,
      weekdayCaps: ["", "", "", "", "", "40", "80"],
    });

    expect(built.ok).toBe(true);
    if (!built.ok) {
      return;
    }
    const body = built.body;
    expect(body.daily_attempt_cap).toBeNull();
    const caps = body.daily_attempt_caps ?? {};
    expect(Object.keys(caps)).toHaveLength(6);
    expect(caps["2026-12-04"]).toBe(40);
    expect(caps["2026-12-05"]).toBe(80);
    expect(caps["2026-12-01"]).toBe(250);
  });

  it("selects only actionable, non-baseline policy rows", () => {
    const summary = summarizePolicyComparison({
      evaluation_rollouts: 10,
      policy_results: [
        policyResult("NO_REVIEWS", 0.1),
        { ...policyResult("REGULAR_FSRS", 0.7), status: "infeasible" },
        policyResult("FSRS_PLUS_OPTIMIZED", 0.75),
        { ...policyResult("FULLY_OPTIMIZED", 0.8), status: "partial" },
      ],
    });
    expect(isActionablePolicyStatus("feasible")).toBe(true);
    expect(isActionablePolicyStatus("partial")).toBe(true);
    expect(isActionablePolicyStatus("infeasible")).toBe(false);
    expect(selectablePolicyRows(summary).map((row) => row.policy)).toEqual([
      "FSRS_PLUS_OPTIMIZED",
      "FULLY_OPTIMIZED",
    ]);
    expect(selectablePolicyRows(null)).toEqual([]);
  });

  it("builds a from-policy request without the comparison policy list", () => {
    const built = buildCompareRequest({
      ...BASE,
      deckIds: ["deck-1"],
    });
    expect(built.ok).toBe(true);
    if (!built.ok) {
      return;
    }
    const request = built.body;
    const body = buildPolicyPlanRequest(request, "FULLY_OPTIMIZED");
    expect(body.policy).toBe("FULLY_OPTIMIZED");
    expect(body).not.toHaveProperty("policies");
    expect(body.exam_at).toBe(request.exam_at);
    expect(body.scope?.deck_ids).toEqual(["deck-1"]);
  });

  it("labels every policy identifier", () => {
    for (const policy of DEFAULT_COMPARISON_POLICIES) {
      expect(POLICY_LABELS[policy]).toBeTruthy();
    }
  });
});
