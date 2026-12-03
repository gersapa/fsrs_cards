import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_SCHEDULING_TOOLS,
  PLANNED_SCHEDULING_SCOPES,
  SCHEDULING_TOOLS_STORAGE,
  loadSchedulingTools,
  normalizeSchedulingTools,
  saveSchedulingTools,
  subscribeSchedulingTools,
} from "../src/shell/schedulingToolsPreferences";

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

describe("scheduling tools preferences", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("enables only the selected-cards scope and the reschedule tool by default", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    const prefs = loadSchedulingTools();
    expect(prefs.scopes).toEqual({
      selected: true,
      deck: false,
      collection: false,
      recent: false,
    });
    expect(prefs.tools.reschedule).toBe(true);
    expect(prefs.tools.postpone).toBe(false);
    expect(prefs.tools["steps-stats"]).toBe(false);
    expect(prefs.recentDays).toBe(7);
  });

  it("hides every scope except selected cards until its behaviour lands", () => {
    expect([...PLANNED_SCHEDULING_SCOPES].sort()).toEqual([
      "collection",
      "deck",
      "recent",
    ]);
  });

  it("normalizes malformed values and clamps the recent window", () => {
    const prefs = normalizeSchedulingTools({
      scopes: { selected: "yes", deck: true },
      recentDays: 9999,
      tools: { reschedule: false, nope: true },
      rescheduleOptions: { loadBalance: true },
    });
    expect(prefs.scopes.selected).toBe(true);
    expect(prefs.scopes.deck).toBe(true);
    expect(prefs.scopes.collection).toBe(false);
    expect(prefs.recentDays).toBe(365);
    expect(prefs.tools.reschedule).toBe(false);
    expect(prefs.rescheduleOptions.loadBalance).toBe(true);
    expect(prefs.rescheduleOptions.easyDays).toBe(false);
  });

  it("round-trips through storage and notifies subscribers", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    const listener = vi.fn();
    const unsubscribe = subscribeSchedulingTools(listener);

    const saved = saveSchedulingTools({
      ...DEFAULT_SCHEDULING_TOOLS,
      scopes: { ...DEFAULT_SCHEDULING_TOOLS.scopes, deck: true },
    });

    expect(storage.values.get(SCHEDULING_TOOLS_STORAGE)).toBe(
      JSON.stringify(saved),
    );
    expect(loadSchedulingTools().scopes.deck).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    saveSchedulingTools(DEFAULT_SCHEDULING_TOOLS);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
