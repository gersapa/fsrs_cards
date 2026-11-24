import { describe, expect, it } from "vitest";

import {
  buildCreateExamPlan,
  parseDateList,
  parseOptionalInt,
  splitCommaList,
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

  it("builds a request with every scenario control", () => {
    const body = buildCreateExamPlan({
      examAt: "2026-12-07T09:00",
      dailyAttemptCap: "250",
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
    expect(body?.daily_attempt_cap).toBe(250);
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

  it("defaults to no extra caps, no scope filters, and no new cards", () => {
    const body = buildCreateExamPlan({
      examAt: "2026-12-07T09:00",
      dailyAttemptCap: "",
      optimizer: "greedy",
      deckIds: [],
    });

    expect(body?.daily_attempt_cap).toBeNull();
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
});
