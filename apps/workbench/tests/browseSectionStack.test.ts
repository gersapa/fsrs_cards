import { afterEach, describe, expect, it, vi } from "vitest";

import {
  BROWSE_SECTION_STORAGE,
  browseSectionEntries,
  browseSectionOrder,
  collapseAllBrowseSections,
  defaultBrowseSectionStackState,
  expandAllBrowseSections,
  loadBrowseSectionStack,
  saveBrowseSectionStack,
  toggleBrowseSection,
  type BrowseSectionStackState,
} from "../src/panels/browse/browseSectionStack";
import { DEFAULT_SECTION_ORDER } from "../src/panels/browse/sidebarSections";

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

function expandedState(
  ids: Array<keyof BrowseSectionStackState>,
): BrowseSectionStackState {
  const state = defaultBrowseSectionStackState();
  for (const id of Object.keys(state) as Array<keyof BrowseSectionStackState>) {
    state[id] = { expanded: ids.includes(id) };
  }
  return state;
}

describe("browse section stack", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("starts with Tags collapsed and the other sections open", () => {
    const state = defaultBrowseSectionStackState();
    expect(state.saved.expanded).toBe(true);
    expect(state.today.expanded).toBe(true);
    expect(state.flags.expanded).toBe(true);
    expect(state.state.expanded).toBe(true);
    expect(state.decks.expanded).toBe(true);
    expect(state.noteTypes.expanded).toBe(true);
    expect(state.tags.expanded).toBe(false);
  });

  it("keeps the pinned sections first and appends the stored order", () => {
    const order = browseSectionOrder(["tags", "decks", "flags", "state", "noteTypes"]);
    expect(order).toEqual([
      "saved",
      "today",
      "tags",
      "decks",
      "flags",
      "state",
      "noteTypes",
    ]);
  });

  it("returns the ordered sections with their stored expanded state", () => {
    const entries = browseSectionEntries(
      expandedState(["decks"]),
      DEFAULT_SECTION_ORDER,
    );
    expect(entries.map((entry) => entry.id)).toEqual([
      "saved",
      "today",
      "flags",
      "state",
      "decks",
      "noteTypes",
      "tags",
    ]);
    expect(entries.find((entry) => entry.id === "decks")?.expanded).toBe(true);
    expect(entries.find((entry) => entry.id === "tags")?.expanded).toBe(false);
  });

  it("opens a reveal section for layout without changing stored state", () => {
    const state = expandedState(["decks"]);
    const entries = browseSectionEntries(
      state,
      DEFAULT_SECTION_ORDER,
      new Set(["tags"]),
    );
    expect(entries.find((entry) => entry.id === "tags")?.expanded).toBe(true);
    expect(state.tags.expanded).toBe(false);
  });

  it("allows every section to be collapsed", () => {
    const state = expandedState(["decks"]);
    const collapsed = toggleBrowseSection(state, "decks");
    expect(collapsed.decks.expanded).toBe(false);
    expect(
      browseSectionEntries(collapsed, DEFAULT_SECTION_ORDER).every(
        (entry) => !entry.expanded,
      ),
    ).toBe(true);
  });

  it("collapses and expands every section together", () => {
    const collapsed = collapseAllBrowseSections(defaultBrowseSectionStackState());
    expect(
      browseSectionEntries(collapsed, DEFAULT_SECTION_ORDER).every(
        (entry) => !entry.expanded,
      ),
    ).toBe(true);

    const expanded = expandAllBrowseSections(collapsed);
    expect(
      browseSectionEntries(expanded, DEFAULT_SECTION_ORDER).every(
        (entry) => entry.expanded,
      ),
    ).toBe(true);
  });

  it("round-trips expanded state only", () => {
    const storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    const state = expandedState(["tags"]);
    saveBrowseSectionStack(state);
    expect(storage.values.get(BROWSE_SECTION_STORAGE)).toContain('"version":1');
    expect(storage.values.get(BROWSE_SECTION_STORAGE)).not.toContain(
      "fraction",
    );
    expect(loadBrowseSectionStack()).toEqual(state);
  });

  it("falls back on malformed storage and keeps every section reachable", () => {
    vi.stubGlobal(
      "localStorage",
      fakeStorage({ [BROWSE_SECTION_STORAGE]: "{not json" }),
    );
    expect(loadBrowseSectionStack()).toEqual(defaultBrowseSectionStackState());

    vi.stubGlobal(
      "localStorage",
      fakeStorage({
        [BROWSE_SECTION_STORAGE]: JSON.stringify({
          version: 99,
          sections: {
            tags: { expanded: true },
            mystery: { expanded: true },
          },
        }),
      }),
    );
    const state = loadBrowseSectionStack();
    expect(state.tags.expanded).toBe(true);
    expect(state.decks.expanded).toBe(true);
  });

  it("ignores fractions written by the earlier fixed-stack build", () => {
    vi.stubGlobal(
      "localStorage",
      fakeStorage({
        [BROWSE_SECTION_STORAGE]: JSON.stringify({
          version: 1,
          sections: {
            tags: { expanded: true, fraction: 4 },
            decks: { expanded: false, fraction: -1 },
          },
        }),
      }),
    );
    const state = loadBrowseSectionStack();
    expect(state.tags).toEqual({ expanded: true });
    expect(state.decks).toEqual({ expanded: false });
  });
});
