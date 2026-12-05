import type { RevisionSimulationDefaultsOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  buildRequest,
  defaultForm,
  defaultSettings,
  formFromConfig,
  formatNumber,
  formatPercent,
  parseResultImport,
  parseSettingsImport,
  preRevisionSummary,
  redistributeTiers,
  reverseRequest,
  tierSplit,
} from "../src/panels/revisionSimulator/revisionSimulatorModel";
import type { PreRevisionAssumption } from "../src/panels/revisionSimulator/revisionSimulatorModel";

function defaults(): RevisionSimulationDefaultsOut {
  return {
    schema_version: 1,
    provenance: "FSRS2000",
    settings: {
      default_unseen_percent: 50,
      scenario: {},
      tiers: {},
      backward: {},
    },
    default: {},
    default_scenario: {},
    choices: {},
    synthetic: {
      collection_size: 20000,
      exam: "2027-10-14T08:30",
      zone: "America/Denver",
      days: 10,
      cap: 200,
      total: 0,
      minutes: 0,
      duration: 12,
      blackout: 0,
      sunday: false,
      dates: "",
      overrides: "",
      mode: "protect_ab_maximize_c",
      admit: "optimizer_decides",
      new_cap: 0,
      regular_new: 50,
      protection_timing: "planner",
      timing_search: "soo",
      follow_up_depth: 0,
      reserve: 100,
      strategies: ["no_reviews", "regular_fsrs", "fsrs_plus_optimized", "fully_optimized"],
      missed_mode: "days",
      missed: 0,
      missed_percent: 0,
      pattern: "both",
      rollouts: 1,
      required_success: 100,
      scoring_workers: 8,
      seed: 194,
      vital_relearning_after: 0,
      high_yield_relearning_after: 0,
      testable_relearning_after: 0,
      recall_at: "",
      retention: 80,
      model: "profile",
      learning: "10m, 2h",
      relearning: "10m",
      branch_one: 5,
      branch_two: 5,
      tiers: [
        { size: 1250, unseen_count: 1250, floor: 95, weight: 9, stability: 135, difficulty: 5, new_goal: 0, coverage: 0, extra: false },
        { size: 3750, unseen_count: 3750, floor: 85, weight: 5, stability: 120, difficulty: 5, new_goal: 0, coverage: 0, extra: false },
        { size: 5000, unseen_count: 5000, floor: null, weight: 2, stability: 105, difficulty: 5, new_goal: 0, coverage: 0, extra: true },
      ],
    },
    profile: {
      collection_size: 24,
      exam: "2026-12-30T08:30",
      zone: "Europe/Lisbon",
      day_start_hour: 5,
      retention: 90,
      tiers: [
        { size: 4, unseen_count: 2, floor: 95, weight: 9, stability: 40, difficulty: 4, new_goal: 0, coverage: 0, extra: false },
        { size: 8, unseen_count: 2, floor: 85, weight: 5, stability: 35, difficulty: 5, new_goal: 0, coverage: 0, extra: false },
        { size: 6, unseen_count: 2, floor: null, weight: 2, stability: 30, difficulty: 6, new_goal: 0, coverage: 0, extra: true },
      ],
    },
    profile_available: true,
    profile_notice: null,
    profile_summary: null,
    scoring_workers: [1, 4, 8],
    default_scoring_workers: 8,
    source: "profile",
    observed_at: "2026-11-30T12:00:00+00:00",
    saved: {
      profile: { configured: false, applied: false, updated_at: null },
      synthetic: { configured: false, applied: false, updated_at: null },
    },
    saved_notice: null,
  };
}

describe("revision simulator model", () => {
  it("seeds the synthetic form from the shipped FSRS2000 defaults", () => {
    const form = defaultForm(defaults(), "synthetic");

    expect(form.collection_size).toBe(20000);
    expect(form.zone).toBe("America/Denver");
    expect(form.strategies).toHaveLength(4);
    expect(form.tiers[2].floor).toBeNull();
    expect(form.workers).toBe(8);
    expect(form.testable_relearning_after).toBe(0);
  });

  it("ignores a legacy Tier C protection field", () => {
    const config = defaults().synthetic as Record<string, unknown>;
    const form = formFromConfig({ ...config, protect_c: true }, "synthetic");

    expect("protect_c" in form).toBe(false);
    expect("protect_c" in buildRequest(form, "forward")).toBe(false);
  });

  it("defaults before-revision study to regular FSRS on both tabs", () => {
    const form = defaultForm(defaults(), "synthetic");

    expect(form.pre_revision).toBe("regular_fsrs");
    expect(buildRequest(form, "forward").pre_revision).toBe("regular_fsrs");

    form.reverse.goal = "workload";
    const backward = buildRequest(form, "backward");
    expect(backward.pre_revision).toBe("regular_fsrs");
    expect(
      (backward.reverse as Record<string, unknown>).pre_revision,
    ).toBeUndefined();
  });

  it("migrates a legacy nested before-revision choice", () => {
    const config = defaults().synthetic as Record<string, unknown>;
    const form = formFromConfig(
      {
        ...config,
        pre_revision: undefined,
        reverse: { goal: "workload", pre_revision: "no_study" },
      },
      "synthetic",
    );

    expect(form.pre_revision).toBe("no_study");
    expect(buildRequest(form, "forward").pre_revision).toBe("no_study");
  });

  it("prefers the shared before-revision choice over the legacy nested value", () => {
    const config = defaults().synthetic as Record<string, unknown>;
    const form = formFromConfig(
      {
        ...config,
        pre_revision: "regular_fsrs",
        reverse: { goal: "workload", pre_revision: "no_study" },
      },
      "synthetic",
    );

    expect(form.pre_revision).toBe("regular_fsrs");
  });

  it("summarizes every before-revision outcome", () => {
    const assumption = {
      requested: "regular_fsrs",
      effective: "regular_fsrs",
      status: "projected",
      applied: true,
      from: null,
      to: null,
      daily_attempt_cap: 200,
      new_cards_per_day: 50,
      note: null,
    } as PreRevisionAssumption;

    expect(preRevisionSummary(assumption)).toContain("Regular FSRS");
    expect(
      preRevisionSummary({
        ...assumption,
        status: "no_study",
        effective: "no_study",
        applied: false,
        daily_attempt_cap: null,
        new_cards_per_day: null,
      }),
    ).toContain("No study");
    expect(
      preRevisionSummary({ ...assumption, status: "catch_up_fixed" }),
    ).toContain("Catch-up");
    expect(preRevisionSummary(null)).toBeNull();
  });

  it("round-trips the Testable reassessment threshold", () => {
    const config = defaults().synthetic as Record<string, unknown>;
    const form = formFromConfig(
      { ...config, testable_relearning_after: 2 },
      "synthetic",
    );

    expect(form.testable_relearning_after).toBe(2);
    expect(buildRequest(form, "forward").testable_relearning_after).toBe(2);
  });

  it("preserves an imported immediate Testable threshold", () => {
    const config = defaults().synthetic as Record<string, unknown>;
    const form = formFromConfig(
      { ...config, testable_relearning_after: "immediate" },
      "synthetic",
    );

    expect(form.testable_relearning_after).toBe("immediate");
    expect(buildRequest(form, "forward").testable_relearning_after).toBe(
      "immediate",
    );
  });

  it("saves both tabs when the backward draft is valid", () => {
    const form = defaultForm(defaults(), "synthetic");

    const settings = defaultSettings(form);

    expect(settings.reverse).toEqual(reverseRequest(form));
    expect(settings.days).toBe(form.days);
  });

  it("falls back to the forward settings when the backward draft is incomplete", () => {
    const form = defaultForm(defaults(), "synthetic");
    form.reverse.goal = "catch_up";
    form.reverse.as_of = "";

    const settings = defaultSettings(form);

    expect(settings.reverse).toBeUndefined();
    expect(settings.days).toBe(form.days);
  });

  it("round-trips the scoring worker count through the request", () => {
    const config = defaults().synthetic as Record<string, unknown>;
    const form = formFromConfig({ ...config, scoring_workers: 1 }, "synthetic");

    expect(form.workers).toBe(1);
    expect(buildRequest(form, "forward").scoring_workers).toBe(1);
  });

  it("seeds the profile form from derived library values", () => {
    const form = defaultForm(defaults(), "profile");

    expect(form.collection_size).toBe(24);
    expect(form.zone).toBe("Europe/Lisbon");
    expect(form.retention).toBe(90);
    expect(form.tiers[0].size).toBe(4);
    expect(form.tiers[1].unseen_count).toBe(2);
  });

  it("builds a forward request with the FSRS2000 key names", () => {
    const form = defaultForm(defaults(), "synthetic");
    const request = buildRequest(form, "forward");

    expect(request.collection_size).toBe(20000);
    expect(request.tiers).toHaveLength(3);
    expect(request.strategies).toContain("fully_optimized");
    expect(request.reverse).toBeUndefined();
    expect((request.tiers[0] as Record<string, unknown>).unseen_count).toBe(1250);
  });

  it("rejects a tier total that does not match the collection", () => {
    const form = defaultForm(defaults(), "synthetic");
    form.tiers[0].size += 1;

    expect(() => buildRequest(form, "forward")).toThrow(/must add to/);
  });

  it("builds each backward goal", () => {
    const form = defaultForm(defaults(), "synthetic");
    form.reverse.goal = "workload";
    form.reverse.workload_search = "manual";
    form.reverse.daily_caps = "100, 200";
    expect(reverseRequest(form).daily_caps).toEqual([100, 200]);

    form.reverse.goal = "start";
    form.reverse.start_search = "manual";
    form.reverse.days_before_exam = "2 4 6";
    expect(reverseRequest(form).days_before_exam).toEqual([2, 4, 6]);

    form.reverse.goal = "catch_up";
    form.reverse.as_of = "2026-12-05";
    form.reverse.missed_dates = "2026-12-02";
    expect(reverseRequest(form).missed_dates).toEqual(["2026-12-02"]);

    form.reverse.goal = "intake";
    form.reverse.intake_search = "full_scan";
    form.reverse.intake_min = 0;
    form.reverse.intake_max = 50;
    expect(reverseRequest(form).intake_max).toBe(50);

    form.reverse.goal = "frontier";
    form.reverse.frontier_mode = "fixed_start";
    form.reverse.frontier_date = "2026-12-01";
    expect(reverseRequest(form).frontier_date).toBe("2026-12-01");
    expect(reverseRequest(form).pre_revision).toBeUndefined();
  });

  it("rejects malformed candidate lists", () => {
    const form = defaultForm(defaults(), "synthetic");
    form.reverse.goal = "workload";
    form.reverse.workload_search = "manual";
    form.reverse.daily_caps = "100, x";

    expect(() => reverseRequest(form)).toThrow(/whole numbers/);
  });

  it("splits a collection one-three-four with half-even unseen rounding", () => {
    expect(tierSplit(20000, 50)).toEqual([
      { size: 1250, unseen_count: 1250 },
      { size: 3750, unseen_count: 3750 },
      { size: 5000, unseen_count: 5000 },
    ]);
    const form = redistributeTiers(defaultForm(defaults(), "synthetic"), 50);
    expect(form.tiers.reduce((sum, tier) => sum + tier.size + tier.unseen_count, 0)).toBe(20000);
  });

  it("formats numbers and shares", () => {
    expect(formatNumber(1234.56)).toBe("1,234.6");
    expect(formatPercent(0.9512)).toBe("95.120%");
  });

  it("validates imported settings and results", () => {
    const form = defaultForm(defaults(), "synthetic");
    const exported = buildRequest(form, "forward");
    expect(parseSettingsImport(JSON.stringify(exported)).tiers).toHaveLength(3);
    expect(() => parseSettingsImport(JSON.stringify({ tiers: [] }))).toThrow(
      /Invalid settings file/,
    );

    const forward = {
      config: exported,
      study_days: ["2026-12-08"],
      results: { regular_fsrs: { forecasts: [] } },
    };
    expect(parseResultImport(JSON.stringify(forward))).toMatchObject({
      study_days: ["2026-12-08"],
    });
    const reverse = { config: exported, goal: "workload", searches: [{ points: [] }] };
    expect(parseResultImport(JSON.stringify(reverse))).toMatchObject({ goal: "workload" });
    expect(() => parseResultImport(JSON.stringify({}))).toThrow(/results JSON/);
  });

  it("round-trips the follow-up scoring depth", () => {
    const config = defaults().synthetic as Record<string, unknown>;
    const form = formFromConfig({ ...config, follow_up_depth: 2 }, "synthetic");

    expect(form.follow_up_depth).toBe(2);
    expect(buildRequest(form, "forward").follow_up_depth).toBe(2);
  });

  it("rejects invalid imported follow-up depths", () => {
    const config = defaults().synthetic as Record<string, unknown>;
    for (const value of [3, -1, 1.5, true, "2"]) {
      const form = formFromConfig({ ...config, follow_up_depth: value }, "synthetic");
      expect(form.follow_up_depth).toBe(0);
    }
  });

  it("reads a stored config back into a form", () => {
    const form = formFromConfig(
      { ...defaults().synthetic, reverse: { goal: "start" } },
      "synthetic",
    );
    expect(form.reverse.goal).toBe("start");
  });
});
