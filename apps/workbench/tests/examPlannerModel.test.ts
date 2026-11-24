import { describe, expect, it } from "vitest";

import {
  buildCreateExamPlan,
  gradeModelNotice,
  parseOptionalInt,
  splitCommaList,
  summarizeGradeModel,
  type PlannerScenarioInput,
} from "../src/panels/examPlanner/examPlannerModel";

const NOW = new Date(2026, 10, 24, 10, 0, 0);

const BASE: PlannerScenarioInput = {
  examAt: "2026-12-15T09:00",
  startDay: "2026-12-01",
  dailyAttemptCap: "250",
  optimizer: "greedy",
  deckIds: [],
  now: NOW,
  dayStartHour: 4,
};

function bodyOf(input: PlannerScenarioInput) {
  const built = buildCreateExamPlan(input);
  expect(built.ok).toBe(true);
  if (!built.ok) {
    throw new Error(built.error);
  }
  return built.body;
}

describe("exam planner request model", () => {
  it("splits comma-separated lists and drops empty entries", () => {
    expect(splitCommaList(" a, b ,,c ")).toEqual(["a", "b", "c"]);
    expect(splitCommaList("")).toEqual([]);
  });

  it("parses optional non-negative integers", () => {
    expect(parseOptionalInt("")).toBeNull();
    expect(parseOptionalInt("  ")).toBeNull();
    expect(parseOptionalInt("250")).toBe(250);
    expect(parseOptionalInt("12.9")).toBe(12);
    expect(parseOptionalInt("-1")).toBeNull();
    expect(parseOptionalInt("not-a-number")).toBeNull();
  });

  it("builds a request with every scenario control", () => {
    const body = bodyOf({
      ...BASE,
      totalAttemptCap: "1200",
      weekdayCaps: ["", "", "", "", "", "40", "80"],
      dayCaps: { "2026-12-02": "120" },
      offDays: ["2026-12-03"],
      presetIds: "preset-1, preset-2",
      cardIds: "card-1",
      tags: "uworld::cardio, high-yield",
      excludeCardIds: "card-2, card-3",
      optimizer: "monte_carlo",
      deckIds: ["deck-1"],
    });

    const start = new Date(body.plan_start_at ?? "");
    expect(start.getFullYear()).toBe(2026);
    expect(start.getMonth()).toBe(11);
    expect(start.getDate()).toBe(1);
    expect(start.getHours()).toBe(4);
    expect(body.daily_attempt_cap).toBeNull();
    const caps = body.daily_attempt_caps ?? {};
    expect(Object.keys(caps)).toHaveLength(13);
    expect(caps["2026-12-03"]).toBeUndefined();
    expect(caps["2026-12-02"]).toBe(120);
    expect(caps["2026-12-04"]).toBe(40);
    expect(caps["2026-12-05"]).toBe(80);
    expect(caps["2026-12-01"]).toBe(250);
    expect(body.total_attempt_cap).toBe(1200);
    expect(body.allowed_study_dates).toBeNull();
    expect(body.blackout_dates).toEqual(["2026-12-03"]);
    expect(body.optimizer).toBe("monte_carlo");
    expect(body.scope).toEqual({
      preset_ids: ["preset-1", "preset-2"],
      deck_ids: ["deck-1"],
      card_ids: ["card-1"],
      tags: ["uworld::cardio", "high-yield"],
      include_new_cards: false,
      exclude_card_ids: ["card-2", "card-3"],
    });
  });

  it("keeps the scalar cap when no weekday or day cap is set", () => {
    const body = bodyOf(BASE);

    expect(body.daily_attempt_cap).toBe(250);
    expect(body.daily_attempt_caps).toBeNull();
    expect(body.blackout_dates).toEqual([]);
  });

  it("defaults to no extra caps, no scope filters, and no new cards", () => {
    const body = bodyOf({ ...BASE, dailyAttemptCap: "" });

    expect(body.daily_attempt_cap).toBeNull();
    expect(body.daily_attempt_caps).toBeNull();
    expect(body.total_attempt_cap).toBeNull();
    expect(body.allowed_study_dates).toBeNull();
    expect(body.blackout_dates).toEqual([]);
    expect(body.scope?.include_new_cards).toBe(false);
    expect(body.scope?.preset_ids).toEqual([]);
    expect(body.scope?.card_ids).toEqual([]);
    expect(body.scope?.tags).toEqual([]);
    expect(body.scope?.exclude_card_ids).toEqual([]);
  });

  it("starts a future window at the saved day-start boundary", () => {
    const body = bodyOf(BASE);
    const start = new Date(body.plan_start_at ?? "");
    expect([start.getHours(), start.getMinutes()]).toEqual([4, 0]);
  });

  it("starts today at now, not at a past boundary", () => {
    const body = bodyOf({ ...BASE, startDay: "2026-11-24" });
    expect(body.plan_start_at).toBe(NOW.toISOString());
  });

  it("treats an exam before the day start as the previous study day", () => {
    const body = bodyOf({
      ...BASE,
      examAt: "2026-12-15T02:00",
      weekdayCaps: ["", "", "", "", "", "40", "80"],
    });
    const caps = body.daily_attempt_caps ?? {};
    expect(Object.keys(caps)).toHaveLength(13);
    expect(caps["2026-12-14"]).toBeUndefined();
  });

  it("rejects an invalid exam date", () => {
    const built = buildCreateExamPlan({ ...BASE, examAt: "not-a-date" });
    expect(built.ok).toBe(false);
  });

  it("rejects a start on or after the exam day", () => {
    const built = buildCreateExamPlan({
      ...BASE,
      startDay: "2026-12-15",
    });
    expect(built.ok).toBe(false);
    if (!built.ok) {
      expect(built.error).toContain("before the exam day");
    }
  });

  it("rejects a window over twelve months", () => {
    const built = buildCreateExamPlan({
      ...BASE,
      examAt: "2027-12-10T09:00",
    });
    expect(built.ok).toBe(false);
    if (!built.ok) {
      expect(built.error).toContain("12 months");
    }
  });

  it("rejects a start in the past", () => {
    const built = buildCreateExamPlan({
      ...BASE,
      startDay: "2026-11-20",
    });
    expect(built.ok).toBe(false);
    if (!built.ok) {
      expect(built.error).toContain("past");
    }
  });

  it("rejects a window with every day marked off", () => {
    const built = buildCreateExamPlan({
      ...BASE,
      startDay: "2026-12-01",
      examAt: "2026-12-03T09:00",
      offDays: ["2026-12-01", "2026-12-02"],
    });
    expect(built.ok).toBe(false);
    if (!built.ok) {
      expect(built.error).toContain("at least one study day");
    }
  });

  it("requires a daily cap when a weekday or day cap is set", () => {
    const withoutDaily = buildCreateExamPlan({
      ...BASE,
      dailyAttemptCap: "",
      weekdayCaps: ["", "", "", "", "", "40", ""],
    });
    expect(withoutDaily.ok).toBe(false);
    if (!withoutDaily.ok) {
      expect(withoutDaily.error).toContain("daily attempt cap");
    }

    const withDayCap = buildCreateExamPlan({
      ...BASE,
      dailyAttemptCap: "",
      dayCaps: { "2026-12-02": "120" },
    });
    expect(withDayCap.ok).toBe(false);
  });

  it("rejects invalid cap values", () => {
    expect(
      buildCreateExamPlan({ ...BASE, dailyAttemptCap: "-5" }).ok,
    ).toBe(false);
    expect(
      buildCreateExamPlan({
        ...BASE,
        weekdayCaps: ["", "", "", "", "", "", "10001"],
      }).ok,
    ).toBe(false);
    expect(
      buildCreateExamPlan({
        ...BASE,
        dayCaps: { "2026-12-02": "12.5" },
      }).ok,
    ).toBe(false);
  });

  it("sends the personalized model opt-in, off by default", () => {
    expect(bodyOf(BASE).personalized_model).toBe(false);
    expect(
      bodyOf({ ...BASE, personalizedModel: true }).personalized_model,
    ).toBe(true);
  });

  it("sends a stored grade model id, null when none is selected", () => {
    expect(bodyOf(BASE).grade_model_artifact_id).toBeNull();
    expect(
      bodyOf({ ...BASE, gradeModelArtifactId: "artifact-1" })
        .grade_model_artifact_id,
    ).toBe("artifact-1");
  });

  it("summarizes the grade-model selection disclosure", () => {
    const summary = summarizeGradeModel({
      mode: "personalized",
      personalized: true,
      sufficient: false,
      model_id: "fitted_model",
      model_version: "1",
      sufficiency: {
        sufficient: false,
        total_observations: 120,
        test_observations: 24,
        reasons: ["total observations 120 < 300"],
      },
      warnings: ["small_sample_opt_in: ..."],
    });

    expect(summary).not.toBeNull();
    expect(summary?.mode).toBe("personalized");
    expect(summary?.totalObservations).toBe(120);
    expect(summary?.reasons).toEqual(["total observations 120 < 300"]);
    expect(summarizeGradeModel(null)).toBeNull();
  });

  it("chooses the generic, experimental, personalized, or unavailable notice", () => {
    expect(
      gradeModelNotice({
        mode: "fallback",
        personalized: false,
        sufficient: false,
        modelId: "fsrs_profile_defaults",
        modelVersion: "6.6.2",
        source: "fallback",
        label: "fallback",
        artifactHash: null,
        totalObservations: 10,
        testObservations: 2,
        reasons: [],
        warnings: ["personalized_model_not_opted_in: ..."],
      }),
    ).toMatchObject({ tone: "generic", headline: "Generic preset active" });

    const small = gradeModelNotice({
      mode: "personalized",
      personalized: true,
      sufficient: false,
      modelId: "fitted",
      modelVersion: "1",
      source: "real",
      label: "personalized_calibration",
      artifactHash: "a".repeat(64),
      totalObservations: 120,
      testObservations: 24,
      reasons: ["total observations 120 < 300"],
      warnings: [],
    });
    expect(small?.tone).toBe("experimental");
    expect(small?.headline).toBe("Experimental: small sample");
    expect(small?.details).toContain("total observations 120 < 300");

    expect(
      gradeModelNotice({
        mode: "personalized",
        personalized: true,
        sufficient: true,
        modelId: "fitted",
        modelVersion: "1",
        source: "real",
        label: "personalized_calibration",
        artifactHash: "a".repeat(64),
        totalObservations: 400,
        testObservations: 80,
        reasons: [],
        warnings: [],
      }),
    ).toMatchObject({ tone: "personalized" });

    expect(
      gradeModelNotice({
        mode: "fallback",
        personalized: false,
        sufficient: false,
        modelId: "fsrs_profile_defaults",
        modelVersion: "6.6.2",
        source: "fallback",
        label: "fallback",
        artifactHash: null,
        totalObservations: 10,
        testObservations: 0,
        reasons: [],
        warnings: ["personalized_model_unavailable: at least 50 observations"],
      }),
    ).toMatchObject({ tone: "unavailable" });
    expect(gradeModelNotice(null)).toBeNull();
  });
});
