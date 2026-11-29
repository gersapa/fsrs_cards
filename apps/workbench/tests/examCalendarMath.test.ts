import { describe, expect, it } from "vitest";

import {
  addDays,
  buildCalendarWeeks,
  buildCapPlan,
  computeCellSize,
  daysBetween,
  effectiveStudyDays,
  invertOffDays,
  isIsoDate,
  planStartInstant,
  rangeDays,
  studyDayOfLocalInput,
  summarizeWindow,
  toggleWeekday,
  validateWindow,
  weekdayOf,
  weekendsOff,
} from "../src/panels/revisionSimulator/examCalendarMath";

describe("exam calendar date math", () => {
  it("validates ISO dates", () => {
    expect(isIsoDate("2026-12-01")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2026-13-01")).toBe(false);
    expect(isIsoDate("2026-12-1")).toBe(false);
  });

  it("adds and measures calendar days without a timezone shift", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(daysBetween("2026-12-01", "2026-12-15")).toBe(14);
    expect(daysBetween("2026-12-15", "2026-12-01")).toBe(-14);
  });

  it("maps dates to weekdays with Sunday as zero", () => {
    expect(weekdayOf("2026-11-29")).toBe(0);
    expect(weekdayOf("2026-11-24")).toBe(2);
    expect(weekdayOf("2026-12-05")).toBe(6);
  });

  it("shifts an exam before the day-start hour to the previous study day", () => {
    expect(studyDayOfLocalInput("2026-12-15T09:00", 4)).toBe("2026-12-15");
    expect(studyDayOfLocalInput("2026-12-15T02:00", 4)).toBe("2026-12-14");
    expect(studyDayOfLocalInput("2026-12-15", 4)).toBe("2026-12-15");
    expect(studyDayOfLocalInput("not-a-date", 4)).toBeNull();
  });

  it("places a future plan start at the day-start boundary", () => {
    const now = new Date(2026, 10, 24, 10, 0, 0);
    const start = new Date(planStartInstant("2026-12-01", 4, now) ?? "");
    expect(start.getFullYear()).toBe(2026);
    expect(start.getMonth()).toBe(11);
    expect(start.getDate()).toBe(1);
    expect(start.getHours()).toBe(4);
    expect(start.getMinutes()).toBe(0);
  });

  it("uses now for a start day that is already underway", () => {
    const now = new Date(2026, 10, 24, 10, 0, 0);
    expect(planStartInstant("2026-11-24", 4, now)).toBe(now.toISOString());
  });

  it("uses the upcoming boundary for a start day before the day start", () => {
    const now = new Date(2026, 10, 24, 2, 0, 0);
    const start = new Date(planStartInstant("2026-11-24", 4, now) ?? "");
    expect(start.getHours()).toBe(4);
    expect(start.getDate()).toBe(24);
    expect(start.getTime()).toBeGreaterThan(now.getTime());
  });

  it("validates the revision window", () => {
    const today = "2026-11-24";
    expect(
      validateWindow("2026-12-01", "2026-12-15T09:00", today, 4).errors,
    ).toEqual([]);
    expect(
      validateWindow("2026-12-15", "2026-12-15T09:00", today, 4).errors[0],
    ).toContain("before the exam day");
    expect(
      validateWindow("2026-12-01", "2027-12-10T09:00", today, 4).errors[0],
    ).toContain("12 months");
    expect(
      validateWindow("2026-11-20", "2026-12-15T09:00", today, 4).errors[0],
    ).toContain("past");
    expect(
      validateWindow("2026-12-01", "not-a-date", today, 4).errors[0],
    ).toContain("valid exam");
  });

  it("builds week columns with month labels and window boundaries", () => {
    const weeks = buildCalendarWeeks("2026-12-03", "2026-12-09");
    expect(weeks.length).toBe(2);
    expect(weeks[0]?.start).toBe("2026-11-29");
    expect(weeks[0]?.monthLabel).toBe("Dec 2026");
    expect(weeks[1]?.monthLabel).toBeNull();

    const cells = weeks.flatMap((week) => week.cells);
    const dec1 = cells.find((cell) => cell.date === "2026-12-01");
    expect(dec1?.position).toBe("before");
    const dec3 = cells.find((cell) => cell.date === "2026-12-03");
    expect(dec3?.position).toBe("window");
    expect(dec3?.isStart).toBe(true);
    const dec9 = cells.find((cell) => cell.date === "2026-12-09");
    expect(dec9?.position).toBe("exam");
    expect(
      cells.find((cell) => cell.date === "2026-12-10")?.position,
    ).toBe("after");
  });

  it("labels each month when the window crosses a boundary", () => {
    const weeks = buildCalendarWeeks("2026-12-20", "2027-01-10");
    const labels = weeks
      .map((week) => week.monthLabel)
      .filter((label): label is string => label !== null);
    expect(labels).toEqual(["Dec 2026", "Jan 2027"]);
  });

  it("marks off days and summarizes the window", () => {
    const off = new Set(["2026-12-05", "2026-12-06"]);
    expect(effectiveStudyDays("2026-12-01", "2026-12-08", off)).toEqual([
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-07",
    ]);
    expect(summarizeWindow("2026-12-01", "2026-12-08", off)).toEqual({
      studyDays: 5,
      offDays: 2,
      spanDays: 7,
    });
  });

  it("applies weekday presets and range selections inside the window", () => {
    const off = weekendsOff("2026-12-01", "2026-12-08", new Set());
    expect([...off].sort()).toEqual(["2026-12-05", "2026-12-06"]);

    const sundays = toggleWeekday(
      "2026-12-01",
      "2026-12-15",
      new Set(),
      0,
      true,
    );
    expect([...sundays].sort()).toEqual(["2026-12-06", "2026-12-13"]);

    const inverted = invertOffDays(
      "2026-12-01",
      "2026-12-04",
      new Set(["2026-12-02"]),
    );
    expect([...inverted].sort()).toEqual([
      "2026-12-01",
      "2026-12-03",
    ]);

    expect(rangeDays("2026-12-03", "2026-12-01")).toEqual([
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
    ]);
  });

  it("builds a complete day cap map from weekday defaults and overrides", () => {
    const days = ["2026-12-01", "2026-12-02", "2026-12-03"];
    const plan = buildCapPlan({
      effectiveDays: days,
      dailyCap: "250",
      weekdayCaps: ["", "", "", "", "", "40", ""],
      dayCaps: { "2026-12-02": "120" },
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) {
      return;
    }
    expect(plan.dailyCap).toBeNull();
    expect(plan.map).toEqual({
      "2026-12-01": 250,
      "2026-12-02": 120,
      "2026-12-03": 250,
    });
  });

  it("keeps the scalar cap when no weekday or day cap is set", () => {
    const plan = buildCapPlan({
      effectiveDays: ["2026-12-01"],
      dailyCap: "250",
      weekdayCaps: ["", "", "", "", "", "", ""],
    });
    expect(plan).toEqual({ ok: true, dailyCap: 250, map: null });
  });

  it("requires a daily cap for weekday or day caps", () => {
    const weekdayOnly = buildCapPlan({
      effectiveDays: ["2026-12-01"],
      dailyCap: "",
      weekdayCaps: ["", "", "", "", "", "40", ""],
    });
    expect(weekdayOnly.ok).toBe(false);

    const dayOnly = buildCapPlan({
      effectiveDays: ["2026-12-01"],
      dailyCap: "",
      dayCaps: { "2026-12-01": "40" },
    });
    expect(dayOnly.ok).toBe(false);
  });

  it("rejects invalid cap values", () => {
    for (const value of ["-1", "12.5", "abc", "10001"]) {
      expect(
        buildCapPlan({
          effectiveDays: ["2026-12-01"],
          dailyCap: value,
        }).ok,
      ).toBe(false);
    }
    expect(
      buildCapPlan({
        effectiveDays: ["2026-12-01"],
        dailyCap: "250",
        dayCaps: { "2026-12-01": "10001" },
      }).ok,
    ).toBe(false);
  });

  it("fits cell size between the readable bounds", () => {
    expect(computeCellSize(100, 40)).toBe(14);
    expect(computeCellSize(2000, 53)).toBe(34);
    expect(computeCellSize(400, 5)).toBe(40);
    expect(computeCellSize(0, 0)).toBe(18);
  });
});
