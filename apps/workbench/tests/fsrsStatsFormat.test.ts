import type { StepsStatsOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  formatCardsPerHour,
  formatDelaySeconds,
  formatHours,
  formatLearningSteps,
  formatPercent,
  formatRelearningStep,
  formatStepSeconds,
} from "../src/panels/fsrsStats/fsrsStatsFormat";
import { scopeNote } from "../src/panels/fsrsStats/fsrsStatsText";

type Learning = StepsStatsOut["learning"];
type Relearning = StepsStatsOut["relearning"];

function learning(
  status: Learning["status"],
  steps: number[] = [],
): Learning {
  return { status, steps_seconds: steps };
}

function relearning(
  status: Relearning["status"],
  step: number | null = null,
): Relearning {
  return { status, step_seconds: step };
}

describe("FSRS Stats formatting", () => {
  it("formats table delays like the add-on", () => {
    expect(formatDelaySeconds(30)).toBe("30s");
    expect(formatDelaySeconds(90)).toBe("1.50m");
    expect(formatDelaySeconds(5400)).toBe("1.50h");
    expect(formatDelaySeconds(172800)).toBe("2.00d");
    expect(formatDelaySeconds(null)).toBe("N/A");
  });

  it("formats recommendation steps like the add-on", () => {
    expect(formatStepSeconds(30)).toBe("30s");
    expect(formatStepSeconds(300)).toBe("300s");
    expect(formatStepSeconds(360)).toBe("6m");
    expect(formatStepSeconds(3600)).toBe("60m");
    expect(formatStepSeconds(21600)).toBe("6h");
    expect(formatStepSeconds(null)).toBe("");
  });

  it("formats percentages with two decimals and N/A", () => {
    expect(formatPercent(0.833333)).toBe("83.33%");
    expect(formatPercent(null)).toBe("N/A");
  });

  it("formats the summary values", () => {
    expect(formatHours(3600)).toBe("1.0 hours");
    expect(formatHours(900)).toBe("0.3 hours");
    expect(formatCardsPerHour(9.84)).toBe("9.8 cards/hour");
    expect(formatCardsPerHour(null)).toBe("N/A");
  });

  it("labels the preset and collection scopes", () => {
    expect(scopeNote("preset", "Core", "Core")).toBe(
      "Scope: all cards using preset Core.",
    );
    expect(scopeNote("collection", "All presets", "Core")).toContain(
      "Scope: whole collection.",
    );
    expect(scopeNote("collection", "All presets", "Core")).toContain(
      "Core preset's FSRS parameters",
    );
  });

  it("maps learning statuses to the add-on messages", () => {
    expect(formatLearningSteps(learning("insufficient"))).toContain(
      "data is insufficient",
    );
    expect(formatLearningSteps(learning("single", [600]))).toBe("10m");
    expect(formatLearningSteps(learning("two", [600, 1200]))).toBe("10m 20m");
    expect(formatLearningSteps(learning("blank"))).toContain(
      "Keep the steps field blank",
    );
  });

  it("maps relearning statuses to the add-on messages", () => {
    expect(formatRelearningStep(relearning("insufficient"))).toContain(
      "data is insufficient",
    );
    expect(formatRelearningStep(relearning("not_needed"))).toContain(
      "don't need relearning steps",
    );
    expect(formatRelearningStep(relearning("recommended", 600))).toBe("10m");
  });
});
