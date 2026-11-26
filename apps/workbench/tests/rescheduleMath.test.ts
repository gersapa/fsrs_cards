import { describe, expect, it } from "vitest";

import {
  addDaysToDate,
  buildRescheduleChanges,
  classifyReschedule,
  daysBetweenDates,
  formatRelativeDue,
  parseRescheduleDuration,
  spreadTargets,
  summarizeChanges,
  todayDayForCards,
  type RescheduleCard,
} from "../src/shell/reschedule/rescheduleMath";

const card = (
  cardId: string,
  dueDay: string,
  daysUntilDue: number,
  importanceTier: RescheduleCard["importanceTier"] = "c",
  state = 2,
): RescheduleCard => ({ cardId, state, dueDay, daysUntilDue, importanceTier });

describe("reschedule duration parsing", () => {
  it("accepts the short forms and bare numbers", () => {
    expect(parseRescheduleDuration("1d")).toBe(1);
    expect(parseRescheduleDuration("3w")).toBe(21);
    expect(parseRescheduleDuration("4m")).toBe(120);
    expect(parseRescheduleDuration("2.5m")).toBe(75);
    expect(parseRescheduleDuration("1y")).toBe(365);
    expect(parseRescheduleDuration("2y 3m")).toBe(820);
    expect(parseRescheduleDuration("2y3m")).toBe(820);
    expect(parseRescheduleDuration("1.5w")).toBe(11);
    expect(parseRescheduleDuration("3")).toBe(3);
  });

  it("rejects partial or unknown input", () => {
    expect(parseRescheduleDuration("")).toBeNull();
    expect(parseRescheduleDuration("abc")).toBeNull();
    expect(parseRescheduleDuration("1d 2h")).toBeNull();
    expect(parseRescheduleDuration("1x")).toBeNull();
    expect(parseRescheduleDuration("-3d")).toBeNull();
  });
});

describe("relative due status", () => {
  it("uses days, weeks, months, and years with one decimal", () => {
    expect(formatRelativeDue(0)).toBe("due today");
    expect(formatRelativeDue(-1)).toBe("overdue by 1 day");
    expect(formatRelativeDue(1)).toBe("not due for 1 day");
    expect(formatRelativeDue(14)).toBe("not due for 2 weeks");
    expect(formatRelativeDue(45)).toBe("not due for 1.5 months");
    expect(formatRelativeDue(400)).toBe("not due for 1.1 years");
  });
});

describe("study-day label arithmetic", () => {
  it("moves dates and measures days without timezone conversion", () => {
    expect(addDaysToDate("2026-11-06", 3)).toBe("2026-11-09");
    expect(addDaysToDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(daysBetweenDates("2026-11-06", "2026-11-09")).toBe(3);
    expect(daysBetweenDates("2026-11-09", "2026-11-06")).toBe(-3);
  });

  it("derives the server's study-day today from a row", () => {
    expect(
      todayDayForCards([card("c1", "2026-11-10", 3)]),
    ).toBe("2026-11-07");
  });
});

describe("reschedule classification", () => {
  it("classifies later, earlier, and same-day targets", () => {
    expect(classifyReschedule(5, 3)).toBe("advanced");
    expect(classifyReschedule(5, 5)).toBe("unchanged");
    expect(classifyReschedule(5, 7)).toBe("postponed");
    expect(classifyReschedule(-3, 0)).toBe("postponed");
  });
});

describe("spread targets", () => {
  it("spreads importance-first across the whole inclusive range", () => {
    const cards = [
      card("low", "2026-11-20", 13, "c"),
      card("high", "2026-11-20", 13, "a"),
      card("mid", "2026-11-20", 13, "b"),
    ];
    expect([...spreadTargets(cards, 4, 5)]).toEqual([
      ["high", 4],
      ["mid", 6],
      ["low", 8],
    ]);
  });

  it("handles one card, more days than cards, and ties", () => {
    expect([...spreadTargets([card("only", "2026-11-20", 13, "a")], 2, 7)]).toEqual([
      ["only", 2],
    ]);
    expect(
      [...spreadTargets(
        [card("a", "2026-11-20", 13, "b"), card("b", "2026-11-21", 14, "b")],
        0,
        4,
      )],
    ).toEqual([
      ["a", 0],
      ["b", 3],
    ]);
  });
});

describe("reschedule changes", () => {
  const cards = [
    card("overdue", "2026-11-01", -5, "b"),
    card("future", "2026-11-26", 20, "a"),
    card("new", "2026-11-07", 0, "b", 0),
  ];
  const today = "2026-11-06";

  it("uses an absolute day target and classifies each card", () => {
    const changes = buildRescheduleChanges(cards, today, {
      mode: "one-day",
      source: "days",
      days: 3,
    });
    expect(changes).toEqual([
      {
        cardId: "overdue",
        body: { days: 3 },
        predicted: "postponed",
      },
      {
        cardId: "future",
        body: { days: 3 },
        predicted: "advanced",
      },
    ]);
    expect(summarizeChanges(changes)).toEqual({
      postponed: 1,
      advanced: 1,
      unchanged: 0,
    });
  });

  it("uses a calendar date for one-day moves", () => {
    const changes = buildRescheduleChanges(cards, today, {
      mode: "one-day",
      source: "calendar",
      date: "2026-11-09",
    });
    expect(changes[0]?.body).toEqual({ date: "2026-11-09" });
    expect(changes[0]?.predicted).toBe("postponed");
    expect(changes[1]?.predicted).toBe("advanced");
  });

  it("spreads numeric and calendar ranges", () => {
    const numeric = buildRescheduleChanges(cards, today, {
      mode: "spread",
      source: "days",
      startDays: 1,
      rangeDays: 5,
    });
    expect(numeric.map((change) => change.body)).toEqual([
      { days: 5 },
      { days: 1 },
    ]);
    const calendar = buildRescheduleChanges(cards, today, {
      mode: "spread",
      source: "calendar",
      startDate: "2026-11-07",
      rangeDays: 5,
    });
    expect(calendar.map((change) => change.body)).toEqual([
      { date: "2026-11-11" },
      { date: "2026-11-07" },
    ]);
  });
});
