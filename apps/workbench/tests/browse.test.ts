import type { BrowserRowOut } from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  BROWSE_COLUMNS,
  DEFAULT_VISIBLE_COLUMNS,
  FLAG_LABELS,
  cardLabel,
  cellText,
  combineFilters,
  deckSearch,
  dueCellTitle,
  dueCellTone,
  fieldColumn,
  flagColor,
  formatDueCell,
  formatDueDisplay,
  formatDueFact,
  formatRelativeDays,
  formatShortDay,
  formatStability,
  formatTimestamp,
  noteTypeSearch,
  nearestImportanceLabel,
  importanceCell,
  quoteValue,
  importanceTitle,
  rowAccent,
  rowStudyDay,
  rsdCell,
  rsdCellTitle,
  stateLabel,
  tagSearch,
  visibleColumns,
} from "../src/panels/browse/browseUtils";
import {
  DEFAULT_COLUMN_WIDTHS,
  MAX_COLUMN_WIDTH,
  MIN_COLUMN_WIDTH,
  clampColumnWidth,
  fillSortFieldWidth,
  loadColumnWidths,
  normalizeColumnWidths,
  saveColumnWidths,
} from "../src/panels/browse/columnWidths";
import {
  BROWSE_CARD_DRAG_TYPE,
  BULK_REQUEST_LIMIT,
  chunkBulk,
  dragPayloadForRow,
  dragPayloadForRows,
  dragRowsFor,
  isCardDrag,
  planDeckDrop,
  planFlagDrop,
  planTagDrop,
  readCardDrag,
  writeCardDrag,
} from "../src/panels/browse/cardDrag";
import {
  EMPTY_DRAG_HISTORY,
  MAX_DRAG_HISTORY,
  commitRedo,
  commitUndo,
  deckActionFrom,
  flagActionFrom,
  forwardRequest,
  forwardRequests,
  inverseRequest,
  inverseRequests,
  peekRedo,
  peekUndo,
  recordDragAction,
  tagActionFrom,
  type DragAction,
} from "../src/panels/browse/dragHistory";
import {
  DEFAULT_DRAG_CONFIRM,
  loadDragConfirmSettings,
  normalizeDragConfirmSettings,
  saveDragConfirmSettings,
  shouldConfirmDrag,
} from "../src/shell/dragConfirm";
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
  grammarSavedSearches,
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
    guid: "01900000-0000-7000-8000-000000000001",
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
    importance_tier: "c",
    importance_source: "card",
    importance_value: 5,
    importance_label: "High-Yield",
    importance_average: 5,
    importance_breakdown: [
      {
        template_name: "Forward",
        ordinal: 0,
        importance_tier: "c",
        importance_value: 5,
        importance_label: "High-Yield",
      },
    ],
    flag: 0,
    suspended: false,
    buried: false,
    marked: false,
    created_at: "2026-10-01T09:00:00Z",
    created_day: "2026-10-01",
    updated_at: "2026-10-02T09:00:00Z",
    updated_day: "2026-10-02",
    last_review: "2026-10-20T09:00:00Z",
    retention: 0.9,
    interval_days: 12.5,
    first_review: "2026-10-20T09:00:00Z",
    first_review_day: "2026-10-20",
    last_review_day: "2026-10-20",
    review_count: 2,
    postponed_count: 0,
    time_average_seconds: 4.2,
    retrievability: 0.87,
    due_day: "2026-11-05",
    days_until_due: 0,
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

  it("shows no due value for unstudied cards and study-day due values", () => {
    const newCard = row({
      state: 0,
      due: "2026-11-01T09:00:00Z",
      due_day: "2026-11-01",
      days_until_due: -5,
    });
    expect(cellText(newCard, "due")).toBe("—");
    expect(formatDueCell(newCard)).toBe("—");
    expect(formatDueFact(newCard)).toBe("—");
    expect(formatDueCell(newCard)).not.toContain("-5");
    expect(formatDueCell(newCard)).not.toContain(
      formatShortDay("2026-11-01"),
    );

    const learningToday = row({
      state: 1,
      due: "2026-11-06T14:30:00Z",
      due_day: "2026-11-06",
      days_until_due: 0,
    });
    expect(formatDueCell(learningToday)).toContain("(0 d)");
    expect(formatDueCell(learningToday)).toMatch(/\d{1,2}:\d{2}/);

    const learningTomorrow = row({
      state: 1,
      due: "2026-11-07T09:30:00Z",
      due_day: "2026-11-07",
      days_until_due: 1,
    });
    expect(formatDueCell(learningTomorrow)).toContain(
      formatShortDay("2026-11-07"),
    );
    expect(formatDueCell(learningTomorrow)).toContain("(1 d)");
    expect(formatDueCell(learningTomorrow)).not.toContain("(0 d)");

    const relearningTomorrow = row({
      state: 3,
      due: "2026-11-07T09:30:00Z",
      due_day: "2026-11-07",
      days_until_due: 1,
    });
    expect(formatDueCell(relearningTomorrow)).toContain("(1 d)");

    const overdueReview = row({
      state: 2,
      due: "2026-10-30T09:00:00Z",
      due_day: "2026-10-30",
      days_until_due: -5,
    });
    expect(formatDueCell(overdueReview)).toBe(
      `${formatShortDay("2026-10-30")} (-5 d)`,
    );
    expect(formatDueFact(overdueReview)).toContain(
      formatDueCell(overdueReview),
    );
    expect(formatDueFact(overdueReview)).toContain("·");
  });

  it("renders the due value in the selected display mode", () => {
    const review = row({
      state: 2,
      due: "2026-11-05T00:00:00Z",
      due_day: "2026-11-05",
      days_until_due: 0,
    });
    expect(formatDueDisplay(review, "date")).toBe(
      formatShortDay("2026-11-05"),
    );
    expect(formatDueDisplay(review, "days")).toBe("0 d");

    const learningToday = row({
      state: 1,
      due: "2026-11-06T14:30:00Z",
      due_day: "2026-11-06",
      days_until_due: 0,
    });
    expect(formatDueDisplay(learningToday, "date")).toMatch(
      /\d{1,2}:\d{2}/,
    );
    expect(formatDueDisplay(learningToday, "date")).not.toContain(
      formatShortDay("2026-11-06"),
    );
    expect(formatDueDisplay(learningToday, "days")).toBe("0 d");

    const learningTomorrow = row({
      state: 1,
      due: "2026-11-07T09:30:00Z",
      due_day: "2026-11-07",
      days_until_due: 1,
    });
    expect(formatDueDisplay(learningTomorrow, "date")).toBe(
      formatShortDay("2026-11-07"),
    );
    expect(formatDueDisplay(learningTomorrow, "date")).not.toMatch(
      /\d{1,2}:\d{2}/,
    );
    expect(formatDueDisplay(learningTomorrow, "days")).toBe("1 d");

    expect(
      formatDueDisplay(row({ state: 2, days_until_due: -5 }), "days"),
    ).toBe("-5 d");
    expect(formatDueDisplay(row({ state: 0 }), "date")).toBe("—");
    expect(formatDueDisplay(row({ state: 0 }), "days")).toBe("—");
  });

  it("titles the due cell with the exact instant", () => {
    expect(dueCellTitle(row({ state: 0 }))).toBe(
      "New card — no scheduled due yet",
    );

    const learningToday = row({
      state: 1,
      due: "2026-11-06T14:30:00Z",
      due_day: "2026-11-06",
      days_until_due: 0,
    });
    expect(dueCellTitle(learningToday)).toBe(
      formatTimestamp(learningToday.due),
    );
    expect(dueCellTitle(learningToday)).toMatch(/\d{1,2}:\d{2}/);

    const review = row({
      state: 2,
      due: "2026-11-05T00:00:00Z",
      due_day: "2026-11-05",
      days_until_due: 0,
    });
    expect(dueCellTitle(review)).toBe(formatTimestamp(review.due));
  });

  it("shows importance labels by default and values on request", () => {
    const labels = [
      { tier: "a" as const, label: "Vital", value: 9 },
      { tier: "b" as const, label: "High-Yield", value: 5 },
      { tier: "c" as const, label: "Testable", value: 2 },
    ];
    const single = row({
      importance_value: 5,
      importance_label: "High-Yield",
      importance_average: 5,
    });
    expect(importanceCell(single, "labels", labels)).toBe("High-Yield");
    expect(importanceCell(single, "values", labels)).toBe("5");
    expect(importanceCell(single)).toBe("5");

    // A note average uses the nearest label; a 7.0 tie prefers the higher value.
    const mixed = row({
      importance_value: 9,
      importance_label: "Vital",
      importance_average: 7,
      importance_breakdown: [
        {
          template_name: "Forward",
          ordinal: 0,
          importance_tier: "a",
          importance_value: 9,
          importance_label: "Vital",
        },
        {
          template_name: "Reverse",
          ordinal: 1,
          importance_tier: "b",
          importance_value: 5,
          importance_label: "High-Yield",
        },
      ],
    });
    expect(nearestImportanceLabel(7, labels)).toBe("Vital");
    expect(importanceCell(mixed, "labels", labels)).toBe("Vital");
    expect(importanceCell(mixed, "values", labels)).toBe("7");
    expect(nearestImportanceLabel(5.8, labels)).toBe("High-Yield");
    expect(importanceCell(mixed, "labels", [])).toBe("7");

    const title = importanceTitle(mixed, labels);
    expect(title).toContain("Vital 7 (note average)");
    expect(title).toContain("Forward: Vital (9)");
    expect(title).toContain("Reverse 2: High-Yield (5)");
  });

  it("tones the due cell by state and due day", () => {
    expect(dueCellTone(row({ state: 0 }))).toBeNull();
    expect(dueCellTone(row({ state: 1 }))).toBe("learning");
    expect(dueCellTone(row({ state: 3 }))).toBe("relearning");
    expect(dueCellTone(row({ state: 2, days_until_due: 0 }))).toBe("due");
    expect(dueCellTone(row({ state: 2, days_until_due: -2 }))).toBe(
      "overdue",
    );
    expect(dueCellTone(row({ state: 2, days_until_due: 3 }))).toBeNull();
    expect(
      dueCellTone(row({ state: 2, suspended: true, days_until_due: -2 })),
    ).toBeNull();
    expect(
      dueCellTone(row({ state: 3, buried: true, days_until_due: 0 })),
    ).toBeNull();
    expect(dueCellTone(row({ state: 9 }))).toBeNull();
  });

  it("formats every configurable cell", () => {
    const card = row();
    expect(cellText(card, "sort_field")).toBe("Hola");
    expect(cellText(card, "answer")).toBe("Hello");
    expect(cellText(card, "guid")).toBe(
      "01900000-0000-7000-8000-000000000001",
    );
    expect(cellText(card, "card_id")).toBe("card-1");
    expect(cellText(card, "deck")).toBe("Default > Spanish");
    expect(
      cellText(
        row({ deck_path: "Country::Estate::County::City::Ward" }),
        "deck",
      ),
    ).toBe("Country > Estate > County > … > Ward");
    expect(cellText(card, "tags")).toBe("greeting");
    expect(cellText(card, "reps")).toBe("3");
    expect(cellText(card, "lapses")).toBe("1");
    expect(cellText(card, "difficulty")).toBe("5.3");
    expect(cellText(card, "stability")).toBe("12.5 d");
    expect(cellText(card, "importance")).toBe("5");
    expect(cellText(card, "retention")).toBe("90%");
    expect(cellText(card, "interval")).toBe("13 d");
    expect(cellText(card, "reviews")).toBe("2");
    expect(cellText(card, "postponed")).toBe("0");
    expect(cellText(card, "retrievability")).toBe("87%");
    expect(cellText(row({ rsd: 0.843187 }), "rsd")).toBe("84.32%");
    expect(cellText(row({ rsd: null }), "rsd")).toBe("—");
    expect(cellText(card, "easyness")).toBe("10");
    expect(cellText(row({ interval_days: 3.5, stability: 1 }), "easyness")).toBe(
      "35",
    );
    expect(cellText(row({ interval_days: 1.5, stability: 1 }), "easyness")).toBe(
      "15",
    );
    expect(
      cellText(row({ interval_days: 0.15, stability: 1 }), "easyness"),
    ).toBe("1.5");
    expect(cellText(row({ interval_days: null }), "easyness")).toBe("—");
    expect(cellText(row({ stability: 0 }), "easyness")).toBe("—");
    expect(cellText(card, "time_average")).toBe("4.2 s");
    const studyDays = {
      ...card,
      created_day: "2026-11-23",
      updated_day: "2026-11-24",
    } as BrowserRowOut;
    expect(cellText(studyDays, "added")).toBe("Nov 23, 2026");
    expect(cellText(studyDays, "edited")).toBe("Nov 24, 2026");
    expect(rowStudyDay(card, "created")).toBe("Oct 1, 2026");
    expect(cellText(card, "card_type")).toBe("Forward");
    expect(cellText(card, "note_type")).toBe("Basic");
    expect(
      cellText(
        row({
          importance_average: 7,
          importance_breakdown: [
            {
              template_name: "Forward",
              ordinal: 0,
              importance_tier: "a",
              importance_value: 9,
              importance_label: "Vital",
            },
            {
              template_name: "Reverse",
              ordinal: 1,
              importance_tier: "b",
              importance_value: 5,
              importance_label: "High-Yield",
            },
          ],
        }),
        "importance",
      ),
    ).toBe("7");
    expect(
      importanceTitle(
        row({
          importance_average: 7,
          importance_breakdown: [
            {
              template_name: "Forward",
              ordinal: 0,
              importance_tier: "a",
              importance_value: 9,
              importance_label: "Vital",
            },
            {
              template_name: "Reverse",
              ordinal: 1,
              importance_tier: "b",
              importance_value: 5,
              importance_label: "High-Yield",
            },
          ],
        }),
      ),
    ).toContain("Reverse 2: High-Yield (5)");
    expect(cellText(card, "flag")).toBe("—");
    expect(cellText(row({ flag: 2 }), "flag")).toBe("Orange");
    expect(cellText(row({ difficulty: null }), "difficulty")).toBe("—");
  });

  it("formats the RSD cell and its exact tooltip", () => {
    expect(rsdCell(row({ rsd: 0.843187 }))).toBe("84.32%");
    expect(rsdCell(row({ rsd: null }))).toBe("—");
    expect(rsdCellTitle(row({ rsd: 0.843187 }), "2026-12-01")).toContain(
      "84.3187% on 2026-12-01",
    );
    expect(rsdCellTitle(row({ rsd: 0.843187 }), null)).toBeUndefined();
    expect(rsdCellTitle(row({ rsd: null }), "2026-12-01")).toContain(
      "No RSD estimate",
    );
  });

  it("projects stored field markup to plain cell text", () => {
    const media = "063044a2-9217-427d-92bb-fb60cebe74002";
    const markup = row({
      sort_field: `A man[media](media:${media}) comes`,
      answer: `![diagram](media:${media}) <b>Back</b>`,
      fields: { front: "snake_case", back: "See [map](https://x)" },
    });
    expect(cellText(markup, "sort_field")).toBe("A man media comes");
    expect(cellText(markup, "answer")).toBe("diagram Back");
    expect(cellText(markup, "field:front")).toBe("snake_case");
    expect(cellText(markup, "field:back")).toBe("See map");
    expect(cellText(markup, "field:missing")).toBe("—");
  });

  it("formats relative due and stability units", () => {
    expect(formatRelativeDays(0)).toBe("0 d");
    expect(formatRelativeDays(12)).toBe("12 d");
    expect(formatRelativeDays(45)).toBe("1.5 mo");
    expect(formatRelativeDays(400)).toBe("1.1 y");
    expect(formatRelativeDays(-3)).toBe("-3 d");
    expect(formatStability(12.5)).toBe("12.5 d");
    expect(formatStability(45)).toBe("1.5 mo");
    expect(formatStability(400)).toBe("1.1 y");
  });

  it("normalizes and persists column widths", () => {
    expect(DEFAULT_COLUMN_WIDTHS.sort_field).toBe(100);
    expect(DEFAULT_COLUMN_WIDTHS.retention).toBe(37);
    expect(DEFAULT_COLUMN_WIDTHS.easyness).toBe(44);
    expect(clampColumnWidth(10, 100)).toBe(MIN_COLUMN_WIDTH);
    expect(clampColumnWidth(10, 100, "retention")).toBe(37);
    expect(clampColumnWidth(10, 100, "easyness")).toBe(44);
    expect(clampColumnWidth(10, 100, "deck")).toBe(58);
    expect(clampColumnWidth(10, 100, "tags")).toBe(156);
    expect(clampColumnWidth(10, 100, "field:front")).toBe(156);
    expect(clampColumnWidth(2000, 100)).toBe(MAX_COLUMN_WIDTH);
    expect(clampColumnWidth("wide", 100)).toBe(100);
    expect(normalizeColumnWidths({ due: 140, mystery: 300 })).toEqual({
      due: 140,
    });
    expect(normalizeColumnWidths({ "field:front": 90 })).toEqual({
      "field:front": 156,
    });
    // The old numeric defaults migrate; custom widths stay.
    expect(
      normalizeColumnWidths({ retention: 56, difficulty: 60 }),
    ).toEqual({ retention: 37, difficulty: 60 });
    expect(fillSortFieldWidth(1200, 600, 100)).toBe(600);
    expect(fillSortFieldWidth(500, 600, 100)).toBe(100);
    expect(fillSortFieldWidth(0, 600, 100)).toBe(100);
    const storage = memoryStorage();
    saveColumnWidths({ deck: 220, match: 120, "field:front": 90 }, storage);
    expect(loadColumnWidths(storage)).toEqual({
      deck: 220,
      match: 120,
      "field:front": 156,
    });
  });

  it("combines a pinned scope with the typed text", () => {
    expect(combineFilters("", "tag:ecg")).toBe("tag:ecg");
    expect(combineFilters("deck:Cardiology", "")).toBe("deck:Cardiology");
    expect(combineFilters("deck:Cardiology", "tag:ecg")).toBe(
      "(deck:Cardiology) (tag:ecg)",
    );
    expect(combineFilters("deck:A or deck:B", "tag:ecg")).toBe(
      "(deck:A or deck:B) (tag:ecg)",
    );
    expect(combineFilters("-is:suspended", "tag:ecg")).toBe(
      "(-is:suspended) (tag:ecg)",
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

  it("preserves column order and allows every column to be removed", () => {
    const columns = visibleColumns(["due", "deck"]);
    expect(columns.map((column) => column.id)).toEqual(["deck", "due"]);
    expect(BROWSE_COLUMNS.some((column) => column.id === "state")).toBe(true);
    expect(visibleColumns(DEFAULT_VISIBLE_COLUMNS)).toHaveLength(15);
    expect(visibleColumns([])).toEqual([]);
  });

  it("offers note GUID and card ID columns without showing them by default", () => {
    for (const id of ["guid", "card_id"] as const) {
      expect(BROWSE_COLUMNS.find((column) => column.id === id)).toMatchObject({
        defaultVisible: false,
      });
      expect(DEFAULT_VISIBLE_COLUMNS).not.toContain(id);
    }
  });

  it("inserts field columns after the sort field in field order", () => {
    const columns = visibleColumns(
      ["due", "sort_field", "deck", "field:pronunciation", "field:front"],
      ["front", "back", "pronunciation"],
    );
    expect(columns.map((column) => column.id)).toEqual([
      "sort_field",
      "field:front",
      "field:pronunciation",
      "deck",
      "due",
    ]);
    expect(cellText(row(), "field:front")).toBe("Hola");
    expect(cellText(row(), "field:missing")).toBe("—");
  });
});

describe("browse editor pane geometry", () => {
  it("starts closed at 60% of the workspace, docked at the bottom", () => {
    expect(DEFAULT_EDITOR_PANE).toEqual({
      open: false,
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
      open: false,
      dock: "right",
      size: 72,
    });
    // The old left dock is not offered any more; unknown values fall back.
    expect(normalizeEditorPane({ dock: "left" }).dock).toBe("bottom");
    expect(normalizeEditorPane({ open: true, dock: "top", size: "big" })).toEqual({
      open: true,
      dock: "bottom",
      size: 60,
    });
    expect(normalizeEditorPane(null)).toEqual(DEFAULT_EDITOR_PANE);
  });

  it("round-trips geometry through storage and leaves open out", () => {
    const storage = memoryStorage();
    saveEditorPane({ open: true, dock: "right", size: 44 }, storage);
    expect(loadEditorPane(storage)).toEqual({
      open: false,
      dock: "right",
      size: 44,
    });

    // Older profiles stored the open flag; the account setting owns it now.
    storage.setItem(
      "fsrs-cards.browse.editor-pane.v1",
      JSON.stringify({ open: true, dock: "bottom", size: 50 }),
    );
    expect(loadEditorPane(storage)).toEqual({
      open: false,
      dock: "bottom",
      size: 50,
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
    const withMeaning = addSavedSearch(
      first,
      "Valve",
      "deck:Biology",
      "cardiac valve",
    );
    expect(withMeaning).toContainEqual({
      name: "Valve",
      query: "deck:Biology",
      semantic: "cardiac valve",
    });
    expect(removeSavedSearch(replaced, "Hard")).toEqual([]);
  });

  it("keeps semantic saved searches out of export scopes", () => {
    expect(
      grammarSavedSearches([
        { name: "Grammar", query: "deck:Biology" },
        {
          name: "Meaning",
          query: "deck:Biology",
          semantic: "cardiac valve",
        },
      ]),
    ).toEqual([{ name: "Grammar", query: "deck:Biology" }]);
  });

  it("preserves a semantic part through normalization and storage", () => {
    const storage = memoryStorage();
    saveSavedSearches(
      [{ name: "Valve", query: "deck:Biology", semantic: " cardiac valve " }],
      storage,
    );
    expect(loadSavedSearches(storage)).toEqual([
      { name: "Valve", query: "deck:Biology", semantic: "cardiac valve" },
    ]);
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
    expect(normalizeColumns([])).toEqual([]);
    expect(normalizeColumns(["field:front", "sort_field"])).toEqual([
      "field:front",
      "sort_field",
    ]);
  });
});

describe("browse card drag payloads", () => {
  const row = (cardId: string, noteId: string) => ({
    card_id: cardId,
    note_id: noteId,
  });

  it("drags the selection only when the pressed row is part of it", () => {
    const rows = [row("c1", "n1"), row("c2", "n1"), row("c3", "n2")];

    expect(dragRowsFor(rows[0]!, rows)).toHaveLength(3);
    expect(dragPayloadForRow(rows[0]!, rows)).toEqual({
      cardIds: ["c1", "c2", "c3"],
      noteIds: ["n1", "n2"],
    });
    expect(dragPayloadForRow(row("c9", "n9"), rows)).toEqual({
      cardIds: ["c9"],
      noteIds: ["n9"],
    });
  });

  it("dedupes sibling cards down to one note id", () => {
    expect(
      dragPayloadForRows([row("c1", "n1"), row("c2", "n1"), row("c3", "n1")]),
    ).toEqual({ cardIds: ["c1", "c2", "c3"], noteIds: ["n1"] });
  });

  it("round-trips through the custom MIME and rejects malformed payloads", () => {
    const transfer = fakeTransfer();
    writeCardDrag(transfer, { cardIds: ["c1", "c2"], noteIds: ["n1"] });

    expect(isCardDrag(transfer)).toBe(true);
    expect(readCardDrag(transfer)).toEqual({
      cardIds: ["c1", "c2"],
      noteIds: ["n1"],
    });

    expect(isCardDrag(fakeTransfer())).toBe(false);
    expect(readCardDrag(fakeTransfer())).toBeNull();
    expect(readCardDrag(null)).toBeNull();
    expect(
      readCardDrag(fakeTransfer({ [BROWSE_CARD_DRAG_TYPE]: "not json" })),
    ).toBeNull();
    expect(
      readCardDrag(
        fakeTransfer({
          [BROWSE_CARD_DRAG_TYPE]: JSON.stringify({
            cardIds: [],
            noteIds: ["n1"],
          }),
        }),
      ),
    ).toBeNull();
    expect(
      readCardDrag(
        fakeTransfer({
          [BROWSE_CARD_DRAG_TYPE]: JSON.stringify({
            cardIds: ["c1", "c1", ""],
            noteIds: ["n1", "n1"],
          }),
        }),
      ),
    ).toEqual({ cardIds: ["c1"], noteIds: ["n1"] });
  });
});

function fakeTransfer(initial: Record<string, string> = {}): DataTransfer {
  const data = new Map(Object.entries(initial));
  return {
    get types() {
      return Array.from(data.keys());
    },
    setData(format: string, value: string) {
      data.set(format, value);
    },
    getData(format: string) {
      return data.get(format) ?? "";
    },
  } as unknown as DataTransfer;
}

describe("drag confirmation preferences", () => {
  it("starts with deck moves only, at fifty cards", () => {
    expect(DEFAULT_DRAG_CONFIRM).toEqual({
      deck: true,
      tags: false,
      flags: false,
      minCards: 50,
    });
    const settings = DEFAULT_DRAG_CONFIRM;
    expect(shouldConfirmDrag("deck", 49, settings)).toBe(false);
    expect(shouldConfirmDrag("deck", 50, settings)).toBe(true);
    expect(shouldConfirmDrag("tags", 100, settings)).toBe(false);
    expect(shouldConfirmDrag("flags", 100, settings)).toBe(false);
    expect(
      shouldConfirmDrag("tags", 1, { ...settings, tags: true, minCards: 1 }),
    ).toBe(true);
  });

  it("repairs partial and malformed values", () => {
    expect(normalizeDragConfirmSettings(null)).toEqual(DEFAULT_DRAG_CONFIRM);
    expect(normalizeDragConfirmSettings({ deck: false })).toEqual({
      ...DEFAULT_DRAG_CONFIRM,
      deck: false,
    });
    expect(
      normalizeDragConfirmSettings({
        deck: "yes",
        tags: true,
        minCards: 0,
      }),
    ).toEqual({ ...DEFAULT_DRAG_CONFIRM, tags: true, minCards: 1 });
    expect(
      normalizeDragConfirmSettings({ minCards: 9999 }).minCards,
    ).toBe(2000);
    expect(
      normalizeDragConfirmSettings({ minCards: 12.6 }).minCards,
    ).toBe(13);
  });

  it("round-trips through the browser profile key", () => {
    const storage = memoryStorage();
    const settings = {
      deck: false,
      tags: true,
      flags: true,
      minCards: 25,
    };
    saveDragConfirmSettings(settings, storage);
    expect(loadDragConfirmSettings(storage)).toEqual(settings);
    storage.setItem("fsrs-cards.drag-confirm.v1", "not json");
    expect(loadDragConfirmSettings(storage)).toEqual(DEFAULT_DRAG_CONFIRM);
  });
});

describe("browse drag history", () => {
  const action = (label: string): DragAction => ({
    kind: "flag",
    label,
    flag: 4,
    flagLabel: "Blue",
    changes: [{ card_id: "c1", previous_flag: 0 }],
  });

  it("records actions, clears redo, and peeks the newest", () => {
    let history = EMPTY_DRAG_HISTORY;
    expect(peekUndo(history)).toBeNull();
    expect(peekRedo(history)).toBeNull();

    history = recordDragAction(history, action("first"));
    history = recordDragAction(history, action("second"));
    expect(peekUndo(history)?.label).toBe("second");
    expect(history.undo).toHaveLength(2);
    expect(history.redo).toHaveLength(0);

    const undone = commitUndo(history, action("second"));
    expect(undone.undo.map((item) => item.label)).toEqual(["first"]);
    expect(undone.redo.map((item) => item.label)).toEqual(["second"]);
    expect(peekRedo(undone)?.label).toBe("second");

    const redone = commitRedo(undone, action("second"));
    expect(redone.undo.map((item) => item.label)).toEqual(["first", "second"]);
    expect(redone.redo).toHaveLength(0);

    const fresh = recordDragAction(redone, action("third"));
    expect(fresh.undo.map((item) => item.label)).toEqual([
      "first",
      "second",
      "third",
    ]);
    expect(fresh.redo).toHaveLength(0);
  });

  it("caps the stacks at fifty entries", () => {
    let history = EMPTY_DRAG_HISTORY;
    for (let index = 0; index < MAX_DRAG_HISTORY + 5; index += 1) {
      history = recordDragAction(history, action(`action-${index}`));
    }
    expect(history.undo).toHaveLength(MAX_DRAG_HISTORY);
    expect(history.undo[0]?.label).toBe("action-5");
    expect(peekUndo(history)?.label).toBe(
      `action-${MAX_DRAG_HISTORY + 4}`,
    );
  });
});

describe("browse drag drop planning", () => {
  const dragRow = (
    cardId: string,
    noteId: string,
    overrides: Partial<BrowserRowOut> = {},
  ): BrowserRowOut =>
    ({
      card_id: cardId,
      note_id: noteId,
      flag: 0,
      deck_id: "deck-a",
      tags: [],
      ...overrides,
    }) as BrowserRowOut;
  const payload = (cardIds: string[], noteIds: string[]) => ({
    cardIds,
    noteIds,
  });

  it("skips cards that already have the flag", () => {
    const rows = [
      dragRow("c1", "n1", { flag: 4 }),
      dragRow("c2", "n1"),
    ];
    expect(planFlagDrop(rows, payload(["c1", "c2"], ["n1"]), 4)).toEqual({
      cardIds: ["c2"],
      noteIds: ["n1"],
      cardCount: 1,
      noteCount: 1,
    });
    expect(planFlagDrop(rows, payload(["c1"], ["n1"]), 4)).toEqual({
      cardIds: [],
      noteIds: [],
      cardCount: 0,
      noteCount: 0,
    });
  });

  it("skips notes already in the target deck and counts dragged cards", () => {
    const rows = [
      dragRow("c1", "n1", { deck_id: "deck-a" }),
      dragRow("c2", "n2", { deck_id: "deck-b" }),
      dragRow("c3", "n2", { deck_id: "deck-b" }),
    ];
    expect(
      planDeckDrop(rows, payload(["c1", "c2", "c3"], ["n1", "n2"]), "deck-b"),
    ).toEqual({
      cardIds: ["c1"],
      noteIds: ["n1"],
      cardCount: 1,
      noteCount: 1,
    });
    expect(
      planDeckDrop(rows, payload(["c1", "c2", "c3"], ["n1", "n2"]), "deck-c"),
    ).toEqual({
      cardIds: ["c1", "c2", "c3"],
      noteIds: ["n1", "n2"],
      cardCount: 3,
      noteCount: 2,
    });
  });

  it("skips notes that already carry the tag, case-insensitively", () => {
    const rows = [
      dragRow("c1", "n1", { tags: ["Basic"] }),
      dragRow("c2", "n2", { tags: [] }),
    ];
    expect(planTagDrop(rows, payload(["c1", "c2"], ["n1", "n2"]), "basic")).toEqual(
      {
        cardIds: ["c2"],
        noteIds: ["n2"],
        cardCount: 1,
        noteCount: 1,
      },
    );
  });

  it("drops stale note ids that are no longer on the page", () => {
    const rows = [dragRow("c1", "n1")];
    expect(planDeckDrop(rows, payload(["c1"], ["n1", "n9"]), "deck-b")).toEqual({
      cardIds: ["c1"],
      noteIds: ["n1"],
      cardCount: 1,
      noteCount: 1,
    });
  });
});

describe("browse drag action builders", () => {
  it("builds labels and inverse/forward requests", () => {
    const flag = flagActionFrom(4, "Blue", [
      { card_id: "c1", previous_flag: 1 },
    ]);
    expect(flag?.label).toBe("Set the Blue flag on 1 card");
    expect(flag && inverseRequest(flag)).toEqual({
      kind: "flag",
      body: { items: [{ card_id: "c1", flag: 1 }] },
    });
    expect(flag && forwardRequest(flag)).toEqual({
      kind: "flag",
      body: { card_ids: ["c1"], flag: 4 },
    });
    expect(flagActionFrom(0, "No flag", [])).toBeNull();

    const deck = deckActionFrom("deck-b", "Parent::B", [
      { note_id: "n1", previous_deck_id: "deck-a" },
    ]);
    expect(deck?.label).toBe("Move 1 note to Parent::B");
    expect(deck && inverseRequest(deck)).toEqual({
      kind: "deck",
      body: { items: [{ note_id: "n1", deck_id: "deck-a" }] },
    });
    expect(deck && forwardRequest(deck)).toEqual({
      kind: "deck",
      body: { note_ids: ["n1"], deck_id: "deck-b" },
    });

    const tag = tagActionFrom(["basic"], [
      { note_id: "n1", added: ["basic"] },
    ]);
    expect(tag?.label).toBe("Add “basic” to 1 note");
    expect(tag && inverseRequest(tag)).toEqual({
      kind: "tag",
      body: { items: [{ note_id: "n1", tags: ["basic"] }] },
    });
    expect(tag && forwardRequest(tag)).toEqual({
      kind: "tag",
      body: { note_ids: ["n1"], tags: ["basic"] },
    });
    expect(tagActionFrom(["basic"], [])).toBeNull();
  });

  it("chunks undo and redo requests at the API's bulk id cap", () => {
    expect(BULK_REQUEST_LIMIT).toBe(500);
    expect(chunkBulk([1, 2, 3])).toEqual([[1, 2, 3]]);
    const ids = Array.from(
      { length: BULK_REQUEST_LIMIT + 1 },
      (_, index) => `c${index}`,
    );
    expect(chunkBulk(ids).map((part) => part.length)).toEqual([500, 1]);

    const flag = flagActionFrom(
      4,
      "Blue",
      ids.map((cardId) => ({ card_id: cardId, previous_flag: 1 })),
    )!;
    const flagUndo = inverseRequests(flag);
    expect(flagUndo.map((request) => request.kind)).toEqual(["flag", "flag"]);
    expect(flagUndo.map((request) => request.body.items.length)).toEqual([
      500, 1,
    ]);
    expect(
      forwardRequests(flag).map((request) =>
        request.kind === "flag" ? request.body.card_ids.length : -1,
      ),
    ).toEqual([500, 1]);

    const deck = deckActionFrom(
      "deck-b",
      "B",
      ids.map((noteId) => ({ note_id: noteId, previous_deck_id: "deck-a" })),
    )!;
    expect(
      inverseRequests(deck).map((request) => request.body.items.length),
    ).toEqual([500, 1]);
    expect(
      forwardRequests(deck).map((request) =>
        request.kind === "deck" ? request.body.note_ids.length : -1,
      ),
    ).toEqual([500, 1]);

    const tag = tagActionFrom(
      ["basic"],
      ids.map((noteId) => ({ note_id: noteId, added: ["basic"] })),
    )!;
    expect(
      inverseRequests(tag).map((request) => request.body.items.length),
    ).toEqual([500, 1]);
    expect(
      forwardRequests(tag).map((request) =>
        request.kind === "tag" ? request.body.note_ids.length : -1,
      ),
    ).toEqual([500, 1]);
  });

  it("marks user-note and AI-note field columns", () => {
    expect(fieldColumn("user_notes").noteRole).toBe("user");
    expect(fieldColumn("User Note").noteRole).toBe("user");
    expect(fieldColumn("agent_notes").noteRole).toBe("ai");
    expect(fieldColumn("AI Note").noteRole).toBe("ai");
    expect(fieldColumn("front").noteRole).toBeUndefined();
  });
});
