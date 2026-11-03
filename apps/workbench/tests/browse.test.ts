import type { BrowserRowOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  BROWSE_COLUMNS,
  DEFAULT_VISIBLE_COLUMNS,
  FLAG_LABELS,
  cardLabel,
  cellText,
  deckSearch,
  dueLabel,
  filterModeFor,
  flagColor,
  mergeFilter,
  noteTypeSearch,
  quoteValue,
  rowAccent,
  stateLabel,
  tagSearch,
  visibleColumns,
} from "../src/panels/browse/browseUtils";
import {
  DEFAULT_EDITOR_PANE,
  MAX_EDITOR_SIZE,
  MIN_EDITOR_SIZE,
  clampEditorSize,
  loadEditorPane,
  normalizeEditorPane,
  saveEditorPane,
} from "../src/panels/browse/editorPane";
import {
  LIVE_SEARCH_DELAY_MS,
  loadLiveSearch,
  normalizeLiveSearch,
  saveLiveSearch,
} from "../src/panels/browse/liveSearch";
import {
  addSavedSearch,
  loadSavedSearches,
  loadVisibleColumns,
  normalizeColumns,
  normalizeSavedSearches,
  removeSavedSearch,
  saveSavedSearches,
  saveVisibleColumns,
} from "../src/panels/browse/savedSearches";
import {
  DEFAULT_SECTION_ORDER,
  loadSectionOrder,
  moveSection,
  normalizeSectionOrder,
  saveSectionOrder,
  shiftSection,
} from "../src/panels/browse/sidebarSections";

function row(overrides: Partial<BrowserRowOut> = {}): BrowserRowOut {
  return {
    card_id: "card-1",
    card_definition_id: "definition-1",
    note_id: "note-1",
    note_type: "basic",
    note_type_name: "Basic",
    template: "basic_forward",
    template_name: "Forward",
    template_ordinal: 0,
    deck_id: "deck-1",
    deck_path: "Default::Spanish",
    fields: { front: "Hola", back: "Hello" },
    field_names: ["front", "back"],
    sort_field_name: "front",
    sort_field: "Hola",
    answer: "Hello",
    tags: ["greeting"],
    state: 2,
    due: "2026-11-05T00:00:00Z",
    reps: 3,
    lapses: 1,
    stability: 12.5,
    difficulty: 5.25,
    priority: 3,
    flag: 0,
    suspended: false,
    buried: false,
    marked: false,
    created_at: "2026-10-01T09:00:00Z",
    updated_at: "2026-10-02T09:00:00Z",
    last_review: "2026-10-20T09:00:00Z",
    ...overrides,
  };
}

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe("browse live search preference", () => {
  it("is off by default and accepts only an explicit true", () => {
    expect(loadLiveSearch(memoryStorage())).toBe(false);
    expect(loadLiveSearch(null as unknown as Storage)).toBe(false);
    expect(normalizeLiveSearch(true)).toBe(true);
    expect(normalizeLiveSearch(false)).toBe(false);
    expect(normalizeLiveSearch("true")).toBe(false);
    expect(normalizeLiveSearch(1)).toBe(false);
    expect(normalizeLiveSearch(null)).toBe(false);
    expect(LIVE_SEARCH_DELAY_MS).toBe(200);
  });

  it("round-trips through the browser profile key", () => {
    const storage = memoryStorage();
    saveLiveSearch(true, storage);
    expect(storage.getItem("fsrs-cards.browse.live-search.v1")).toBe("true");
    expect(loadLiveSearch(storage)).toBe(true);

    saveLiveSearch(false, storage);
    expect(storage.getItem("fsrs-cards.browse.live-search.v1")).toBe("false");
    expect(loadLiveSearch(storage)).toBe(false);
  });

  it("falls back to off for malformed data", () => {
    const storage = memoryStorage();
    storage.setItem("fsrs-cards.browse.live-search.v1", "{not json");
    expect(loadLiveSearch(storage)).toBe(false);
  });
});

describe("browse search helpers", () => {
  it("quotes values only when the search syntax needs it", () => {
    expect(quoteValue("Default")).toBe("Default");
    expect(quoteValue("My Deck")).toBe('"My Deck"');
    expect(quoteValue("A::B")).toBe("A::B");
    expect(deckSearch("My Deck")).toBe('deck:"My Deck"');
    expect(tagSearch("geo::europe")).toBe("tag:geo::europe");
    expect(noteTypeSearch("Basic (and reversed card)")).toBe(
      'note:"Basic (and reversed card)"',
    );
  });

  it("labels cards, states, and flags", () => {
    expect(cardLabel(row())).toBe("Forward");
    expect(cardLabel(row({ template_name: "Cloze", template_ordinal: 1 }))).toBe(
      "Cloze 2",
    );
    expect(stateLabel(0)).toBe("New");
    expect(stateLabel(1)).toBe("Learning");
    expect(stateLabel(2)).toBe("Review");
    expect(stateLabel(3)).toBe("Relearning");
    expect(flagColor(0)).toBeUndefined();
    expect(flagColor(3)).toBe("var(--flag-3)");
    expect(flagColor(5)).toBe("var(--flag-5)");
    expect(flagColor(6)).toBe("var(--flag-6)");
    expect(flagColor(7)).toBeUndefined();
    expect(flagColor(9)).toBeUndefined();
    expect(FLAG_LABELS).toEqual([
      "No flag",
      "Red",
      "Orange",
      "Green",
      "Blue",
      "Yellow",
      "White",
    ]);
  });

  it("renders Anki-style due values", () => {
    const now = new Date("2026-11-01T12:00:00Z");
    expect(dueLabel(row({ state: 0 }), now)).toBe("New");
    expect(dueLabel(row({ state: 2, due: "2026-11-05T00:00:00Z" }), now)).toBe(
      "4d",
    );
    expect(dueLabel(row({ state: 2, due: "2026-10-30T00:00:00Z" }), now)).toBe(
      "Today",
    );
    expect(dueLabel(row({ state: 2, due: "2026-12-20T00:00:00Z" }), now)).toBe(
      "2mo",
    );
    expect(
      dueLabel(row({ state: 2, due: "2028-11-01T00:00:00Z" }), now),
    ).toBe("2.0y");
  });

  it("formats every configurable cell", () => {
    const card = row();
    expect(cellText(card, "sort_field")).toBe("Hola");
    expect(cellText(card, "answer")).toBe("Hello");
    expect(cellText(card, "deck")).toBe("Default::Spanish");
    expect(cellText(card, "tags")).toBe("greeting");
    expect(cellText(card, "reps")).toBe("3");
    expect(cellText(card, "lapses")).toBe("1");
    expect(cellText(card, "difficulty")).toBe("5.25");
    expect(cellText(card, "stability")).toBe("12.5d");
    expect(cellText(card, "priority")).toBe("3");
    expect(cellText(card, "flag")).toBe("—");
    expect(cellText(row({ flag: 2 }), "flag")).toBe("Orange");
    expect(cellText(row({ difficulty: null }), "difficulty")).toBe("—");
  });

  it("merges sidebar clicks the way Anki does", () => {
    const modifiers = {
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
    };
    expect(filterModeFor(modifiers)).toBe("replace");
    expect(filterModeFor({ ...modifiers, ctrlKey: true })).toBe("and");
    expect(filterModeFor({ ...modifiers, metaKey: true })).toBe("and");
    expect(filterModeFor({ ...modifiers, shiftKey: true })).toBe("or");
    expect(filterModeFor({ ...modifiers, altKey: true })).toBe("not");

    expect(mergeFilter("", "is:new", "replace")).toBe("is:new");
    expect(mergeFilter("", "is:new", "not")).toBe("-is:new");
    expect(mergeFilter("deck:Default", "is:new", "and")).toBe(
      "deck:Default is:new",
    );
    expect(mergeFilter("deck:Default", "is:new", "or")).toBe(
      "(deck:Default or is:new)",
    );
    expect(mergeFilter("deck:Default", "is:new", "not")).toBe(
      "deck:Default -is:new",
    );
  });

  it("accents rows by flag, suspension, then marked state", () => {
    expect(rowAccent(row({ flag: 4, suspended: true }))).toBe("var(--flag-4)");
    expect(rowAccent(row({ suspended: true, marked: true }))).toBe(
      "var(--warning)",
    );
    expect(rowAccent(row({ marked: true }))).toBe("var(--flag-7)");
    expect(rowAccent(row())).toBeUndefined();
  });

  it("keeps the sort field visible and preserves column order", () => {
    const columns = visibleColumns(["due", "deck"]);
    expect(columns.map((column) => column.id)).toEqual([
      "sort_field",
      "deck",
      "due",
    ]);
    expect(BROWSE_COLUMNS.some((column) => column.id === "state")).toBe(true);
    expect(visibleColumns(DEFAULT_VISIBLE_COLUMNS)).toHaveLength(5);
  });
});

describe("browse editor pane geometry", () => {
  it("starts at 60% of the workspace, docked at the bottom", () => {
    expect(DEFAULT_EDITOR_PANE).toEqual({
      open: true,
      dock: "bottom",
      size: 60,
    });
  });

  it("clamps sizes to the usable range", () => {
    expect(clampEditorSize(10)).toBe(MIN_EDITOR_SIZE);
    expect(clampEditorSize(95)).toBe(MAX_EDITOR_SIZE);
    expect(clampEditorSize(Number.NaN)).toBe(60);
    expect(clampEditorSize(47.6)).toBe(48);
  });

  it("normalizes partial and invalid geometry", () => {
    expect(normalizeEditorPane({ dock: "right", size: 72 })).toEqual({
      open: true,
      dock: "right",
      size: 72,
    });
    // The old left dock is not offered any more; unknown values fall back.
    expect(normalizeEditorPane({ dock: "left" }).dock).toBe("bottom");
    expect(normalizeEditorPane({ open: false, dock: "top", size: "big" })).toEqual({
      open: false,
      dock: "bottom",
      size: 60,
    });
    expect(normalizeEditorPane(null)).toEqual(DEFAULT_EDITOR_PANE);
  });

  it("round-trips through storage and survives invalid data", () => {
    const storage = memoryStorage();
    saveEditorPane({ open: false, dock: "right", size: 44 }, storage);
    expect(loadEditorPane(storage)).toEqual({
      open: false,
      dock: "right",
      size: 44,
    });

    storage.setItem("fsrs-cards.browse.editor-pane.v1", "{not json");
    expect(loadEditorPane(storage)).toEqual(DEFAULT_EDITOR_PANE);
  });
});

describe("browse sidebar section order", () => {
  it("starts with the five content sections in their original order", () => {
    expect(DEFAULT_SECTION_ORDER).toEqual([
      "flags",
      "state",
      "decks",
      "noteTypes",
      "tags",
    ]);
    expect(normalizeSectionOrder("nope")).toEqual(DEFAULT_SECTION_ORDER);
  });

  it("keeps a stored order and repairs partial or invalid data", () => {
    expect(
      normalizeSectionOrder(["tags", "bogus", "decks", "tags", "flags"]),
    ).toEqual(["tags", "decks", "flags", "state", "noteTypes"]);
  });

  it("moves a section before or after a drop target", () => {
    const order = [...DEFAULT_SECTION_ORDER];
    expect(moveSection(order, "tags", "flags", "before")).toEqual([
      "tags",
      "flags",
      "state",
      "decks",
      "noteTypes",
    ]);
    expect(moveSection(order, "flags", "state", "after")).toEqual([
      "state",
      "flags",
      "decks",
      "noteTypes",
      "tags",
    ]);
    expect(moveSection(order, "flags", "flags", "before")).toBe(order);
    expect(moveSection(order, "flags", "nope" as never, "before")).toBe(order);
  });

  it("shifts a section by keyboard without leaving the list", () => {
    const order = [...DEFAULT_SECTION_ORDER];
    expect(shiftSection(order, "state", -1)).toEqual([
      "state",
      "flags",
      "decks",
      "noteTypes",
      "tags",
    ]);
    expect(shiftSection(order, "tags", 1)).toBe(order);
    expect(shiftSection(order, "flags", -1)).toBe(order);
  });

  it("round-trips through storage and survives invalid data", () => {
    const storage = memoryStorage();
    saveSectionOrder(["decks", "flags", "state", "noteTypes", "tags"], storage);
    expect(loadSectionOrder(storage)).toEqual([
      "decks",
      "flags",
      "state",
      "noteTypes",
      "tags",
    ]);

    storage.setItem("fsrs-cards.browse.section-order.v1", "{not json");
    expect(loadSectionOrder(storage)).toEqual(DEFAULT_SECTION_ORDER);
  });
});

describe("browse saved searches and columns", () => {
  it("normalizes saved searches and ignores duplicates", () => {
    expect(
      normalizeSavedSearches([
        { name: " Hard ", query: "prop:lapses>=3" },
        { name: "Hard", query: "is:due" },
        { name: "", query: "is:new" },
        { nope: true },
      ]),
    ).toEqual([{ name: "Hard", query: "prop:lapses>=3" }]);
    expect(normalizeSavedSearches("nope")).toEqual([]);
  });

  it("adds, replaces, and removes saved searches by name", () => {
    const first = addSavedSearch([], "Hard", "prop:lapses>=3");
    expect(first).toEqual([{ name: "Hard", query: "prop:lapses>=3" }]);
    const replaced = addSavedSearch(first, "Hard", "prop:lapses>=5");
    expect(replaced).toEqual([{ name: "Hard", query: "prop:lapses>=5" }]);
    expect(addSavedSearch(first, "  ", "is:due")).toBe(first);
    expect(removeSavedSearch(replaced, "Hard")).toEqual([]);
  });

  it("round-trips through storage and survives invalid data", () => {
    const storage = memoryStorage();
    saveSavedSearches([{ name: "Due", query: "is:due" }], storage);
    expect(loadSavedSearches(storage)).toEqual([
      { name: "Due", query: "is:due" },
    ]);

    saveVisibleColumns(["due", "state", "due"], storage);
    expect(loadVisibleColumns(storage)).toEqual(["due", "state"]);

    storage.setItem("fsrs-cards.browse.columns", "{not json");
    expect(loadVisibleColumns(storage)).toEqual(DEFAULT_VISIBLE_COLUMNS);
    storage.setItem("fsrs-cards.browse.saved-searches", "{not json");
    expect(loadSavedSearches(storage)).toEqual([]);
    expect(normalizeColumns([])).toEqual(DEFAULT_VISIBLE_COLUMNS);
  });
});
