import { afterEach, describe, expect, it, vi } from "vitest";

import {
  defaultStatisticsOrder,
  loadActiveStatisticsTab,
  loadStatisticsOrder,
  loadStatisticsVisibility,
  saveActiveStatisticsTab,
  saveStatisticsOrder,
  saveStatisticsVisibility,
  STATISTICS_ACTIVE_TAB_STORAGE,
  STATISTICS_GRAPH_IDS,
  STATISTICS_ORDER_STORAGE,
  STATISTICS_TABS,
  STATISTICS_VISIBILITY_STORAGE,
} from "../src/shell/statisticsPreferences";

function fakeStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    values,
  };
}

describe("statistics visibility preferences", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows every graph when nothing is stored", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(loadStatisticsVisibility()).toEqual(new Set(STATISTICS_GRAPH_IDS));
  });

  it("round-trips the selected graph ids", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    saveStatisticsVisibility(["today", "retention"]);
    expect(storage.values.get(STATISTICS_VISIBILITY_STORAGE)).toBe(
      JSON.stringify(["today", "retention"]),
    );
    expect(loadStatisticsVisibility()).toEqual(new Set(["today", "retention"]));
  });

  it("ignores malformed and unknown entries", () => {
    vi.stubGlobal(
      "localStorage",
      fakeStorage({ [STATISTICS_VISIBILITY_STORAGE]: '["today","nope",4]' }),
    );
    expect(loadStatisticsVisibility()).toEqual(new Set(["today"]));

    vi.stubGlobal(
      "localStorage",
      fakeStorage({ [STATISTICS_VISIBILITY_STORAGE]: "not-json" }),
    );
    expect(loadStatisticsVisibility()).toEqual(new Set(STATISTICS_GRAPH_IDS));
  });
});

describe("statistics tabs and graph order", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defines the six focused tabs with every graph exactly once", () => {
    expect(STATISTICS_TABS).toHaveLength(6);
    const ids = STATISTICS_TABS.flatMap((tab) => [...tab.graphIds]);
    expect(ids).toHaveLength(STATISTICS_GRAPH_IDS.length);
    expect(new Set(ids)).toEqual(new Set(STATISTICS_GRAPH_IDS));
  });

  it("starts on Calendar and remembers a valid active tab", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    expect(loadActiveStatisticsTab()).toBe("calendar");

    saveActiveStatisticsTab("memory");
    expect(storage.values.get(STATISTICS_ACTIVE_TAB_STORAGE)).toBe("memory");
    expect(loadActiveStatisticsTab()).toBe("memory");

    vi.stubGlobal(
      "localStorage",
      fakeStorage({ [STATISTICS_ACTIVE_TAB_STORAGE]: "not-a-tab" }),
    );
    expect(loadActiveStatisticsTab()).toBe("calendar");
  });

  it("defaults every tab order and repairs malformed saved orders", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(loadStatisticsOrder()).toEqual(defaultStatisticsOrder());

    vi.stubGlobal(
      "localStorage",
      fakeStorage({
        [STATISTICS_ORDER_STORAGE]: JSON.stringify({
          workload: ["future-due", "nope", "future-due"],
          memory: "not-an-array",
        }),
      }),
    );
    const repaired = loadStatisticsOrder();
    expect(repaired.workload).toEqual(["future-due", "today", "added"]);
    expect(repaired.memory).toEqual([
      "card-stability",
      "card-difficulty",
      "card-retrievability",
    ]);
  });

  it("round-trips a tab order", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    const order = defaultStatisticsOrder();
    order.habits = ["answer-buttons", "hourly-breakdown"];
    saveStatisticsOrder(order);
    expect(storage.values.get(STATISTICS_ORDER_STORAGE)).toBe(
      JSON.stringify(order),
    );
    expect(loadStatisticsOrder()).toEqual(order);
  });
});
