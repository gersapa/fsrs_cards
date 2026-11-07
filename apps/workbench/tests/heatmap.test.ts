import { describe, expect, it } from "vitest";

import {
  addDays,
  buildHeatmapWeeks,
  formatDay,
  heatLevel,
  parseDay,
} from "../src/panels/overview/heatmap";

describe("heatLevel", () => {
  it("uses four green levels above an empty cell", () => {
    expect(heatLevel(0, 100)).toBe(0);
    expect(heatLevel(1, 100)).toBe(1);
    expect(heatLevel(25, 100)).toBe(1);
    expect(heatLevel(26, 100)).toBe(2);
    expect(heatLevel(50, 100)).toBe(2);
    expect(heatLevel(51, 100)).toBe(3);
    expect(heatLevel(75, 100)).toBe(3);
    expect(heatLevel(76, 100)).toBe(4);
  });

  it("fills the top level when the year's maximum is one", () => {
    expect(heatLevel(1, 1)).toBe(4);
  });
});

describe("buildHeatmapWeeks", () => {
  it("lays a year out Sunday-first and includes every in-span day", () => {
    const today = "2026-11-02";
    const days = [
      { day: "2025-11-03", count: 3 },
      { day: "2026-02-14", count: 8 },
      { day: "2026-11-02", count: 1 },
    ];
    const weeks = buildHeatmapWeeks(days, today, 8);
    const cells = weeks.flatMap((week) => week.cells);

    expect(weeks.every((week) => week.cells.length === 7)).toBe(true);
    expect(weeks[0]?.cells[0]).toBeNull();
    expect(weeks[0]?.cells[1]?.day).toBe("2025-11-03");
    expect(weeks[weeks.length - 1]?.cells[1]?.day).toBe(today);
    expect(cells.filter((cell) => cell !== null)).toHaveLength(365);

    const byDay = new Map(
      cells.filter((cell) => cell !== null).map((cell) => [cell.day, cell]),
    );
    expect(byDay.get("2025-11-03")).toMatchObject({ count: 3, level: 2 });
    expect(byDay.get("2026-02-14")).toMatchObject({ count: 8, level: 4 });
    expect(byDay.get("2026-11-02")).toMatchObject({ count: 1, level: 1 });
    expect(byDay.get("2026-01-01")).toMatchObject({ count: 0, level: 0 });
  });

  it("labels the first week of each month including padding", () => {
    const weeks = buildHeatmapWeeks([], "2026-11-02", 0);
    const labels = weeks
      .filter((week) => week.monthLabel !== null)
      .map((week) => week.monthLabel);

    expect(labels[0]).toBe("Nov");
    expect(labels).toContain("Dec");
    expect(labels).toContain("Jan");
    expect(labels[labels.length - 1]).toBe("Nov");
  });
});

describe("day helpers", () => {
  it("round-trips local calendar dates", () => {
    const date = parseDay("2026-11-02");
    expect(formatDay(date)).toBe("2026-11-02");
    expect(formatDay(addDays(date, 1))).toBe("2026-11-03");
    expect(formatDay(addDays(parseDay("2026-03-01"), -1))).toBe("2026-02-28");
  });
});
