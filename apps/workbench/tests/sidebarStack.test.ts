import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DECK_SIDEBAR_SECTIONS_STORAGE,
  defaultSidebarStackState,
  loadSidebarStackState,
  saveSidebarStackState,
  type SidebarStackState,
} from "../src/shell/sidebarStack";
import {
  computeLayout,
  effectiveMaxFraction,
  expandedSectionIds,
  resizePair,
  splitterPairs,
  toggleSection,
  visibleSectionIds,
} from "../src/shell/sidebarStackLayout";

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

function forces(fractions: Record<string, number>): SidebarStackState {
  const state = defaultSidebarStackState();
  for (const [id, fraction] of Object.entries(fractions)) {
    state[id as keyof SidebarStackState] = {
      ...state[id as keyof SidebarStackState],
      expanded: true,
      fraction,
    };
  }
  return state;
}

describe("sidebar stack state", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("starts with Pinned, Tags, and Today collapsed and Decks open", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    const state = loadSidebarStackState();
    expect(state.pinned.expanded).toBe(false);
    expect(state.decks.expanded).toBe(true);
    expect(state.tags.expanded).toBe(false);
    expect(state.today.expanded).toBe(false);
    expect(state.pinned.enabled).toBe(true);
    expect(state.decks.enabled).toBe(true);
    expect(state.tags.enabled).toBe(true);
    expect(state.today.enabled).toBe(true);
  });

  it("round-trips collapsed state and fractions", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    const state = defaultSidebarStackState();
    state.tags = { enabled: true, expanded: true, fraction: 0.3 };
    state.today = { enabled: false, expanded: false, fraction: 0.2 };

    saveSidebarStackState(state);

    expect(storage.values.get(DECK_SIDEBAR_SECTIONS_STORAGE)).toContain(
      '"version":1',
    );
    expect(loadSidebarStackState()).toEqual(state);
  });

  it("falls back on malformed storage and forces mandatory sections on", () => {
    vi.stubGlobal(
      "localStorage",
      fakeStorage({ [DECK_SIDEBAR_SECTIONS_STORAGE]: "not-json" }),
    );
    expect(loadSidebarStackState()).toEqual(defaultSidebarStackState());

    vi.stubGlobal(
      "localStorage",
      fakeStorage({
        [DECK_SIDEBAR_SECTIONS_STORAGE]: JSON.stringify({
          sections: {
            pinned: { enabled: false, expanded: false, fraction: 2 },
            decks: { enabled: false, expanded: false, fraction: -1 },
            tags: { enabled: "yes", expanded: false, fraction: Number.NaN },
            mystery: { enabled: true, expanded: true, fraction: 0.5 },
          },
        }),
      }),
    );
    const state = loadSidebarStackState();
    expect(state.pinned.enabled).toBe(true);
    expect(state.decks.enabled).toBe(true);
    expect(state.tags.enabled).toBe(true);
    expect(state.pinned.fraction).toBeLessThanOrEqual(1);
    expect(state.decks.fraction).toBeGreaterThanOrEqual(0);
    expect("mystery" in state).toBe(false);
    // Nothing was expanded, so Decks is opened.
    expect(state.decks.expanded).toBe(true);
  });
});

describe("sidebar stack layout", () => {
  it("fills the stack when only one section is expanded", () => {
    const state = defaultSidebarStackState();
    const layout = computeLayout(state);
    expect(layout).toEqual([
      { id: "pinned", expanded: false, grow: 0 },
      { id: "decks", expanded: true, grow: 1 },
      { id: "tags", expanded: false, grow: 0 },
      { id: "today", expanded: false, grow: 0 },
    ]);
    expect(splitterPairs(state)).toEqual([]);
  });

  it("shares space across expanded sections and exposes adjacent splitters", () => {
    const state = forces({ decks: 0.5, tags: 0.3, today: 0.2 });
    const layout = computeLayout(state);
    const grows = layout.filter((entry) => entry.expanded);
    expect(grows.map((entry) => entry.id)).toEqual(["decks", "tags", "today"]);
    expect(grows.reduce((sum, entry) => sum + entry.grow, 0)).toBeCloseTo(1);
    expect(splitterPairs(state)).toEqual([
      { above: "decks", below: "tags" },
      { above: "tags", below: "today" },
    ]);
  });

  it("caps Tags at 65% when Decks is expanded and Today at 40%", () => {
    const expanded = ["decks", "tags", "today"] as const;
    expect(effectiveMaxFraction("tags", [...expanded])).toBeLessThanOrEqual(
      0.65,
    );
    expect(effectiveMaxFraction("today", [...expanded])).toBeLessThanOrEqual(
      0.4,
    );
  });

  it("keeps at least one visible section expanded", () => {
    const state = defaultSidebarStackState();
    state.tags = { enabled: true, expanded: true, fraction: 0.3 };
    state.decks = { ...state.decks, expanded: false };
    const collapsed = toggleSection(state, "tags");
    expect(collapsed).toBe(state);

    const expanded = toggleSection(state, "today");
    expect(expanded.today.expanded).toBe(true);
  });

  it("redistributes the available space on collapse", () => {
    const state = forces({ decks: 0.5, tags: 0.3, today: 0.2 });
    const collapsed = toggleSection(state, "today");
    expect(collapsed.today.expanded).toBe(false);
    const expanded = expandedSectionIds(collapsed);
    expect(expanded).toEqual(["decks", "tags"]);
    const layout = computeLayout(collapsed);
    expect(layout.reduce((sum, entry) => sum + entry.grow, 0)).toBeCloseTo(1);
  });

  it("clamps pair resizing to each section's bounds", () => {
    const state = forces({ decks: 0.5, tags: 0.3, today: 0.2 });
    const resized = resizePair(state, "decks", "tags", 10);
    expect(resized.decks.fraction).toBeLessThanOrEqual(0.85);
    expect(resized.tags.fraction).toBeGreaterThanOrEqual(0.1);
    const shrunk = resizePair(state, "decks", "tags", -10);
    expect(shrunk.decks.fraction).toBeGreaterThanOrEqual(0.15);
    expect(shrunk.tags.fraction).toBeLessThanOrEqual(0.65);
  });

  it("omits hidden sections and their splitters", () => {
    const state = forces({ decks: 0.5, tags: 0.3, today: 0.2 });
    expect(visibleSectionIds(state, ["pinned"])).toEqual([
      "decks",
      "tags",
      "today",
    ]);
    expect(splitterPairs(state, ["pinned"])).toEqual([
      { above: "decks", below: "tags" },
      { above: "tags", below: "today" },
    ]);
  });
});

describe("sidebar stack custom section order", () => {
  const custom = ["today", "pinned", "decks", "tags"] as const;

  it("renders visible sections in the stored order", () => {
    const state = defaultSidebarStackState();
    expect(visibleSectionIds(state, [], custom)).toEqual([...custom]);
  });

  it("keeps the relative order when Pinned is hidden", () => {
    const state = defaultSidebarStackState();
    expect(visibleSectionIds(state, ["pinned"], custom)).toEqual([
      "today",
      "decks",
      "tags",
    ]);
  });

  it("computes layout and splitters from the custom adjacency", () => {
    const state = forces({ pinned: 0.1, decks: 0.4, tags: 0.3, today: 0.2 });
    const layout = computeLayout(state, [], custom);
    expect(layout.map((entry) => entry.id)).toEqual([...custom]);
    expect(layout.reduce((sum, entry) => sum + entry.grow, 0)).toBeCloseTo(1);
    expect(splitterPairs(state, [], custom)).toEqual([
      { above: "today", below: "pinned" },
      { above: "pinned", below: "decks" },
      { above: "decks", below: "tags" },
    ]);
  });

  it("still keeps one section open under a custom order", () => {
    const state = defaultSidebarStackState();
    state.tags = { ...state.tags, expanded: true };
    state.decks = { ...state.decks, expanded: false };
    const collapsed = toggleSection(state, "tags", [], custom);
    expect(collapsed).toBe(state);
    const expanded = toggleSection(state, "today", [], custom);
    expect(expanded.today.expanded).toBe(true);
  });
});
