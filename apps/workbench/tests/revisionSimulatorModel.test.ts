import type { RevisionSimulationDefaultsOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  buildRequest,
  defaultForm,
  formFromDefaults,
  parseResultImport,
  parseSettingsImport,
  resultExport,
  settingsExport,
  zonedInstant,
  type SimulationResult,
} from "../src/panels/revisionSimulator/revisionSimulatorModel";

function defaults(): RevisionSimulationDefaultsOut {
  return {
    request: {
      schema_version: "0.1.0",
      scenario: {
        schema_version: "0.1.0",
        scenario_id: "profile-default",
        exam_at: "2027-03-31T04:00:00+00:00",
        plan_start_at: "2027-03-01T04:00:00+00:00",
        time_zone: "Europe/Lisbon",
        day_start_hour: 5,
        blackout_dates: ["2027-03-10"],
        daily_attempt_cap: 250,
      },
      collection: {
        tiers: [
          { studied: 120, unseen: 0, recall_target: 0.95 },
          { studied: 240, unseen: 0, recall_target: 0.85 },
          { studied: 60, unseen: 0, recall_target: null },
        ],
        preset: {
          preset_id: "11111111-1111-1111-1111-111111111111",
          parameters: Array.from({ length: 21 }, (_, index) => index + 1),
          desired_retention: 0.92,
          learning_steps_seconds: [120, 900],
          relearning_steps_seconds: [900],
          maximum_interval_days: 1000,
          enable_fuzzing: true,
        },
        subject_id: "22222222-2222-2222-2222-222222222222",
        deck_weights: [5, 5],
      },
      options: {
        mode: "protect_a",
        pattern: "final",
        search_rollouts: 1,
        validation_rollouts: 4,
        seed: 7,
      },
      strategies: ["REGULAR_FSRS", "FULLY_OPTIMIZED"],
      reverse: null,
      card_sample_per_tier: 5,
    },
    workers: [1, 4, 8],
    default_workers: 8,
  };
}

describe("revision simulator model", () => {
  it("builds a forward request from the defaults", () => {
    const form = formFromDefaults(defaults());
    expect(form.timeZone).toBe("Europe/Lisbon");
    expect(form.dayStartHour).toBe(5);
    expect(form.parameters.split(",")).toHaveLength(21);
    expect(form.desiredRetention).toBe(0.92);
    expect(form.learningSteps).toBe("120,900");
    expect(form.mode).toBe("protect_a");
    expect(form.offDays).toEqual(["2027-03-10"]);
    expect(form.workers).toBe(8);

    const built = buildRequest(form, "forward");
    expect(built.errors).toEqual([]);
    expect(built.request.strategies).toEqual([
      "REGULAR_FSRS",
      "FULLY_OPTIMIZED",
    ]);
    expect(built.request.reverse).toBeNull();
    const scenario = built.request.scenario as Record<string, unknown>;
    expect(scenario.time_zone).toBe("Europe/Lisbon");
    expect(scenario.daily_attempt_cap).toBe(250);
    expect(
      (built.request.collection as Record<string, unknown>).subject_id,
    ).toBe("22222222-2222-2222-2222-222222222222");
  });

  it("contains the exam window within the configured dates", () => {
    const form = formFromDefaults(defaults());
    const scenario = buildRequest(form, "forward").request
      .scenario as Record<string, unknown>;
    expect(scenario.plan_start_at).toBe("2027-03-01T05:00:00.000Z");
    expect(scenario.allowed_study_dates).toBeNull();
    expect(scenario.blackout_dates).toEqual(["2027-03-10"]);
  });

  it("accepts unseen cards above studied cards", () => {
    const form = defaultForm();
    form.tiers[1] = { ...form.tiers[1], unseen: form.tiers[1].studied + 1 };
    const built = buildRequest(form, "forward");
    expect(built.errors).toEqual([]);
  });

  it.each(["start", "frontier"] as const)("accepts 365-day %s candidates in a 31-day scenario", (goal) => {
    const form = defaultForm();
    form.startDay = "2027-03-01";
    form.examDay = "2027-04-01";
    form.reverse.goal = goal;
    form.reverse.daysBeforeExam = "31,365";
    form.dayCaps = { "2027-03-01": "8" };
    form.offDays = ["2027-03-10"];
    const built = buildRequest(form, "backward");
    expect(built.errors).toEqual([]);
    expect(built.request.reverse).toMatchObject({ days_before_exam: [31, 365] });
    const scenario = built.request.scenario as Record<string, unknown>;
    expect(scenario.daily_attempt_caps).toMatchObject({
      "2026-04-01": form.dailyAttemptCap,
      "2027-03-01": 8,
    });
    expect(scenario.blackout_dates).toEqual(["2027-03-10"]);
    form.reverse.daysBeforeExam = "366";
    expect(buildRequest(form, "backward").errors).toContain(
      "Days before the exam must be between 1 and 365.",
    );
  });

  it("rejects an FSRS preset without 21 parameters", () => {
    const form = defaultForm();
    form.parameters = "0.9,1.2,3.4";
    const built = buildRequest(form, "forward");
    expect(built.errors).toContain("FSRS-6 requires exactly 21 parameters.");
  });

  it("derives Tier C protection from its recall target", () => {
    const form = defaultForm();
    form.tiers[2] = { ...form.tiers[2], recallTarget: "0.80" };
    const protectedBuild = buildRequest(form, "forward");
    expect(protectedBuild.errors).toEqual([]);
    expect(
      (protectedBuild.request.options as Record<string, unknown>).protect_c,
    ).toBeUndefined();

    form.tiers[2] = { ...form.tiers[2], recallTarget: "" };
    expect(buildRequest(form, "forward").errors).toEqual([]);

    form.tiers[2] = { ...form.tiers[2], studied: 0, recallTarget: "0.80" };
    expect(
      buildRequest(form, "forward").errors.some((error) =>
        error.includes("Protecting Tier C"),
      ),
    ).toBe(true);
  });

  it("rejects a revision window longer than 365 days", () => {
    const form = defaultForm();
    form.examDay = "2099-01-01";
    const built = buildRequest(form, "forward");
    expect(built.errors.some((error) => error.includes("365 days"))).toBe(true);
  });

  it("builds a backward request without forward strategies", () => {
    const form = defaultForm();
    const built = buildRequest(form, "backward");
    expect(built.errors).toEqual([]);
    expect(built.request.strategies).toEqual([]);
    expect(built.request.reverse).not.toBeNull();
    expect(built.request.card_sample_per_tier).toBe(0);
  });

  it("requires allowed new tiers before searching intake", () => {
    const form = defaultForm();
    form.reverse = { ...form.reverse, goal: "intake" };
    form.allowedNewTiers = [];
    const built = buildRequest(form, "backward");
    expect(built.errors.some((error) => error.includes("intake"))).toBe(true);
  });

  it("round-trips settings exports", () => {
    const form = defaultForm();
    form.seed = 44;
    const imported = parseSettingsImport(settingsExport(form));
    expect(imported?.seed).toBe(44);
    expect(parseSettingsImport('{"kind":"something-else"}')).toBeNull();
  });

  it("round-trips result exports", () => {
    const result = {
      run_id: "run-1",
      engine_id: "revision_planner",
    } as unknown as SimulationResult;
    const imported = parseResultImport(resultExport(result));
    expect(imported?.run_id).toBe("run-1");
    expect(parseResultImport("{}")).toBeNull();
  });

  it("converts a wall-clock hour in a zone to an instant", () => {
    expect(zonedInstant("2027-03-01", 5, "UTC")).toBe(
      "2027-03-01T05:00:00.000Z",
    );
  });
});
