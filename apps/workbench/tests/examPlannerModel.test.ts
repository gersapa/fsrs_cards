import { describe, expect, it } from "vitest";

import {
  buildCreateExamPlan,
  gradeModelNotice,
  MAX_DAILY_ATTEMPTS,
  parseDailyAttemptCaps,
  parseDateList,
  parseOptionalInt,
  splitCommaList,
  summarizeGradeModel,
} from "../src/panels/examPlanner/examPlannerModel";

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

  it("parses ISO date lists and ignores invalid entries", () => {
    expect(parseDateList("")).toBeNull();
    expect(parseDateList("2026-12-01, 2026-12-02")).toEqual([
      "2026-12-01",
      "2026-12-02",
    ]);
    expect(parseDateList("2026-12-01, tomorrow")).toEqual(["2026-12-01"]);
  });

  it("parses per-date caps separated by newlines or commas", () => {
    expect(parseDailyAttemptCaps("")).toEqual({ ok: true, caps: null });
    expect(parseDailyAttemptCaps("  \n ")).toEqual({ ok: true, caps: null });
    expect(
      parseDailyAttemptCaps("2026-12-01=120\n2026-12-02=80"),
    ).toEqual({
      ok: true,
      caps: { "2026-12-01": 120, "2026-12-02": 80 },
    });
    expect(
      parseDailyAttemptCaps(" 2026-12-01 = 0 , 2026-12-02 =10000 "),
    ).toEqual({
      ok: true,
      caps: { "2026-12-01": 0, "2026-12-02": MAX_DAILY_ATTEMPTS },
    });
  });

  it("rejects malformed per-date caps", () => {
    for (const value of [
      "2026-12-01",
      "2026-12-01=abc",
      "2026-12-01=12.5",
      "2026-12-01=-1",
      "2026-12-01=10001",
      "2026-02-30=10",
      "2026-13-01=10",
      "2026-12-01=10\n2026-12-01=20",
    ]) {
      const parsed = parseDailyAttemptCaps(value);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) {
        expect(parsed.error).toMatch(/Per-date caps:/);
      }
    }
  });

  it("builds a request with every scenario control", () => {
    const body = buildCreateExamPlan({
      examAt: "2026-12-07T09:00",
      dailyAttemptCap: "250",
      dailyAttemptCaps: "2026-12-01=120, 2026-12-02=80",
      totalAttemptCap: "1200",
      allowedStudyDates: "2026-12-01, 2026-12-02",
      blackoutDates: "2026-12-03",
      presetIds: "preset-1, preset-2",
      cardIds: "card-1",
      tags: "uworld::cardio, high-yield",
      excludeCardIds: "card-2, card-3",
      optimizer: "monte_carlo",
      deckIds: ["deck-1"],
    });

    expect(body).not.toBeNull();
    expect(body?.daily_attempt_cap).toBeNull();
    expect(body?.daily_attempt_caps).toEqual({
      "2026-12-01": 120,
      "2026-12-02": 80,
    });
    expect(body?.total_attempt_cap).toBe(1200);
    expect(body?.allowed_study_dates).toEqual(["2026-12-01", "2026-12-02"]);
    expect(body?.blackout_dates).toEqual(["2026-12-03"]);
    expect(body?.optimizer).toBe("monte_carlo");
    expect(body?.scope).toEqual({
      preset_ids: ["preset-1", "preset-2"],
      deck_ids: ["deck-1"],
      card_ids: ["card-1"],
      tags: ["uworld::cardio", "high-yield"],
      include_new_cards: false,
      exclude_card_ids: ["card-2", "card-3"],
    });
  });

  it("keeps the scalar cap when per-date caps are blank", () => {
    const body = buildCreateExamPlan({
      examAt: "2026-12-07T09:00",
      dailyAttemptCap: "250",
      dailyAttemptCaps: "",
      optimizer: "greedy",
      deckIds: [],
    });

    expect(body?.daily_attempt_cap).toBe(250);
    expect(body?.daily_attempt_caps).toBeNull();
  });

  it("defaults to no extra caps, no scope filters, and no new cards", () => {
    const body = buildCreateExamPlan({
      examAt: "2026-12-07T09:00",
      dailyAttemptCap: "",
      optimizer: "greedy",
      deckIds: [],
    });

    expect(body?.daily_attempt_cap).toBeNull();
    expect(body?.daily_attempt_caps).toBeNull();
    expect(body?.total_attempt_cap).toBeNull();
    expect(body?.allowed_study_dates).toBeNull();
    expect(body?.blackout_dates).toEqual([]);
    expect(body?.scope?.include_new_cards).toBe(false);
    expect(body?.scope?.preset_ids).toEqual([]);
    expect(body?.scope?.card_ids).toEqual([]);
    expect(body?.scope?.tags).toEqual([]);
    expect(body?.scope?.exclude_card_ids).toEqual([]);
  });

  it("rejects an invalid exam date", () => {
    expect(
      buildCreateExamPlan({
        examAt: "not-a-date",
        dailyAttemptCap: "100",
        optimizer: "greedy",
        deckIds: [],
      }),
    ).toBeNull();
  });

  it("sends the personalized model opt-in, off by default", () => {
    const generic = buildCreateExamPlan({
      examAt: "2026-12-07T09:00",
      dailyAttemptCap: "100",
      optimizer: "greedy",
      deckIds: [],
    });
    const personalized = buildCreateExamPlan({
      examAt: "2026-12-07T09:00",
      dailyAttemptCap: "100",
      optimizer: "greedy",
      deckIds: [],
      personalizedModel: true,
    });

    expect(generic?.personalized_model).toBe(false);
    expect(personalized?.personalized_model).toBe(true);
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
