import { describe, expect, it } from "vitest";

import {
  BROWSE_MENU_LABELS,
  buildBrowseMenus,
  buildSubmenuEntries,
  firstEnabledIndex,
  nextEnabledIndex,
  type BrowseMenuContext,
  type BrowseMenuEntry,
} from "../src/panels/browse/browseMenuModel";
import {
  BROWSE_SHORTCUT_ROWS,
  resolveBrowseShortcut,
  type BrowseShortcutInput,
} from "../src/panels/browse/browseShortcuts";
import {
  loadFiltersVisible,
  normalizeFiltersVisible,
  saveFiltersVisible,
} from "../src/panels/browse/browseViewPrefs";
import { DEFAULT_VISIBLE_COLUMNS } from "../src/panels/browse/browseUtils";

function context(patch: Partial<BrowseMenuContext> = {}): BrowseMenuContext {
  return {
    busy: false,
    canUndo: false,
    canRedo: false,
    undoLabel: null,
    redoLabel: null,
    rowCount: 4,
    total: 4,
    cardCount: 2,
    noteCount: 2,
    allSelected: false,
    allSuspended: false,
    anySuspended: false,
    allBuried: false,
    anyBuried: false,
    allMarked: false,
    commonFlag: 0,
    anyNonNew: true,
    hasQuery: true,
    hasWorkingQuery: true,
    liveSearch: false,
    matchCase: false,
    pinnedSearchActive: false,
    semanticActive: false,
    semanticAvailable: true,
    semanticIndexed: 10,
    semanticTotal: 10,
    indexing: false,
    filtersVisible: true,
    anySectionExpanded: true,
    anySectionCollapsed: true,
    editorOpen: true,
    editorDock: "bottom",
    editorNoteId: "note-1",
    sort: "sort_field",
    direction: "asc",
    columns: DEFAULT_VISIBLE_COLUMNS,
    savedSearches: [],
    importanceLabels: [
      { tier: "a", label: "Vital", value: 9 },
      { tier: "b", label: "High-Yield", value: 5 },
      { tier: "c", label: "Testable", value: 2 },
    ],
    retentionOptions: [0.8, 0.85, 0.9],
    activeImportance: "b",
    activeImportanceSource: "note",
    activeRetention: null,
    hasFocusRow: true,
    focusAtStart: false,
    focusAtEnd: false,
    ...patch,
  };
}

function entriesOf(
  menuId: string,
  ctx: BrowseMenuContext = context(),
): BrowseMenuEntry[] {
  return buildBrowseMenus(ctx).find((menu) => menu.id === menuId)?.entries ?? [];
}

function itemIds(entries: BrowseMenuEntry[]): string[] {
  return entries.flatMap((entry) =>
    entry.kind === "item" ? [entry.id] : [],
  );
}

function findItem(entries: BrowseMenuEntry[], id: string) {
  return entries.find((entry) => entry.kind === "item" && entry.id === id);
}

describe("browse menu model", () => {
  it("lists the Anki-style categories in order", () => {
    const menus = buildBrowseMenus(context());
    expect(menus.map((menu) => menu.id)).toEqual([
      "edit",
      "view",
      "notes",
      "cards",
      "go",
      "assistant",
      "help",
    ]);
    expect(menus.map((menu) => menu.label)).toEqual([
      BROWSE_MENU_LABELS.edit,
      BROWSE_MENU_LABELS.view,
      BROWSE_MENU_LABELS.notes,
      BROWSE_MENU_LABELS.cards,
      BROWSE_MENU_LABELS.go,
      BROWSE_MENU_LABELS.assistant,
      BROWSE_MENU_LABELS.help,
    ]);
  });

  it("disables actions that need a selection or a page", () => {
    const empty = context({
      rowCount: 0,
      total: 0,
      cardCount: 0,
      noteCount: 0,
      hasQuery: false,
    });
    const edit = entriesOf("edit", empty);
    expect(findItem(edit, "select-all")).toMatchObject({ disabled: true });
    expect(findItem(edit, "select-none")).toMatchObject({ disabled: true });
    expect(findItem(edit, "invert-selection")).toMatchObject({ disabled: true });

    const notes = entriesOf("notes", empty);
    expect(findItem(notes, "tags-add")).toMatchObject({ disabled: true });
    expect(findItem(notes, "mark-toggle")).toMatchObject({ disabled: true });
    expect(findItem(notes, "notes-delete")).toMatchObject({ disabled: true });

    const cards = entriesOf("cards", empty);
    expect(findItem(cards, "review")).toMatchObject({ disabled: true });
    expect(findItem(cards, "suspend-toggle")).toMatchObject({ disabled: true });

    const go = entriesOf("go", empty);
    expect(findItem(go, "go-first")).toMatchObject({ disabled: true });
    expect(findItem(go, "go-card-list")).toMatchObject({ disabled: true });
  });

  it("requires one note for note-level actions and one card for card options", () => {
    const many = context({ cardCount: 3, noteCount: 2 });
    const notes = entriesOf("notes", many);
    expect(findItem(notes, "note-edit-panel")).toMatchObject({ disabled: true });
    expect(findItem(notes, "note-copy")).toMatchObject({ disabled: true });
    const cards = entriesOf("cards", many);
    // Importance is a bulk action, so a multi-card selection stays enabled.
    expect(findItem(cards, "importance")).toMatchObject({ disabled: false });
    expect(findItem(cards, "retention")).toMatchObject({ disabled: true });
    expect(findItem(cards, "card-info")).toMatchObject({ disabled: true });

    const single = context({ cardCount: 1, noteCount: 1 });
    expect(
      findItem(entriesOf("cards", single), "importance"),
    ).toMatchObject({ disabled: false });
    expect(
      findItem(entriesOf("notes", single), "note-copy"),
    ).toMatchObject({ disabled: false });
  });

  it("offers section collapse and expand commands with their state", () => {
    const view = entriesOf("view", context());
    expect(findItem(view, "collapse-sections")).toMatchObject({
      label: "Collapse All Sections",
      disabled: false,
    });
    expect(findItem(view, "expand-sections")).toMatchObject({
      label: "Expand All Sections",
      disabled: false,
    });

    const collapsed = entriesOf(
      "view",
      context({ anySectionExpanded: false, anySectionCollapsed: true }),
    );
    expect(findItem(collapsed, "collapse-sections")).toMatchObject({
      disabled: true,
    });
    expect(findItem(collapsed, "expand-sections")).toMatchObject({
      disabled: false,
    });

    const expanded = entriesOf(
      "view",
      context({ anySectionExpanded: true, anySectionCollapsed: false }),
    );
    expect(findItem(expanded, "collapse-sections")).toMatchObject({
      disabled: false,
    });
    expect(findItem(expanded, "expand-sections")).toMatchObject({
      disabled: true,
    });
  });

  it("offers a whole-match selection only when the result exceeds the page", () => {
    const paged = context({ rowCount: 100, total: 800 });
    const edit = entriesOf("edit", paged);
    expect(findItem(edit, "select-matching")).toMatchObject({
      label: "Select All 800 Matching",
      disabled: false,
    });

    const singlePage = context({ rowCount: 40, total: 40 });
    expect(
      findItem(entriesOf("edit", singlePage), "select-matching"),
    ).toBeUndefined();

    const matched = context({ rowCount: 100, total: 800, matchSet: true });
    expect(
      findItem(entriesOf("edit", matched), "select-matching"),
    ).toBeUndefined();
    expect(findItem(entriesOf("edit", matched), "invert-selection")).toMatchObject({
      disabled: true,
    });
  });

  it("keeps single-row actions off a whole-match selection but allows bulk ones", () => {
    const match = context({
      rowCount: 100,
      total: 800,
      matchSet: true,
      cardCount: 800,
      noteCount: 600,
    });

    const notes = entriesOf("notes", match);
    expect(findItem(notes, "note-edit")).toMatchObject({ disabled: true });
    expect(findItem(notes, "note-edit-panel")).toMatchObject({
      disabled: true,
    });
    expect(findItem(notes, "note-copy")).toMatchObject({ disabled: true });
    expect(findItem(notes, "tags-add")).toMatchObject({ disabled: false });
    expect(findItem(notes, "notes-delete")).toMatchObject({ disabled: false });

    const cards = entriesOf("cards", match);
    // Every match row carries its due state, so rescheduling stays available.
    expect(findItem(cards, "reschedule")).toMatchObject({ disabled: false });
    expect(findItem(cards, "importance")).toMatchObject({
      disabled: false,
    });
    expect(findItem(cards, "retention")).toMatchObject({ disabled: true });
    expect(findItem(cards, "card-info")).toMatchObject({ disabled: true });
    expect(findItem(cards, "suspend-toggle")).toMatchObject({
      label: "Suspend",
      disabled: false,
    });
    expect(findItem(cards, "reset-cards")).toMatchObject({ disabled: false });
    expect(findItem(cards, "review")).toMatchObject({
      disabled: false,
      submenu: "review",
    });
    const reviewModes = buildSubmenuEntries("review", match);
    expect(reviewModes.map((entry) => entry.kind === "item" && entry.id)).toEqual(
      ["review-set", "review-set-forced", "review-set-cram"],
    );
    expect(reviewModes[0]).toMatchObject({
      label: "Standard",
      disabled: false,
    });

    expect(
      findItem(entriesOf("assistant", match), "assistant-related"),
    ).toMatchObject({ disabled: true });
  });

  it("reflects history, busy, suspension, burial, mark, and due state", () => {
    const state = context({
      canUndo: true,
      canRedo: true,
      undoLabel: "Flag 3 cards",
      redoLabel: "Move 2 notes",
      allSuspended: true,
      anySuspended: true,
      allBuried: true,
      anyBuried: true,
      allMarked: true,
      anyNonNew: false,
      busy: true,
    });
    const edit = entriesOf("edit", state);
    expect(findItem(edit, "undo")).toMatchObject({
      label: "Undo Flag 3 cards",
      disabled: true,
    });
    expect(findItem(edit, "redo")).toMatchObject({
      label: "Redo Move 2 notes",
    });

    const cards = entriesOf("cards", state);
    expect(findItem(cards, "suspend-toggle")).toMatchObject({
      label: "Unsuspend",
      checked: true,
      disabled: true,
    });
    expect(findItem(cards, "bury-toggle")).toMatchObject({
      label: "Unbury",
      checked: true,
    });
    expect(findItem(cards, "reschedule")).toMatchObject({
      label: "Reschedule…",
      disabled: true,
      hint: "new cards",
    });

    const notes = entriesOf("notes", state);
    expect(findItem(notes, "mark-toggle")).toMatchObject({
      label: "Unmark Notes",
      checked: true,
    });
  });

  it("shows the history reschedule only when the scheduling setting allows it", () => {
    expect(findItem(entriesOf("cards", context()), "reschedule-history")).toBeUndefined();
    expect(
      findItem(
        entriesOf("cards", context({ allowHistoryReschedule: true })),
        "reschedule-history",
      ),
    ).toMatchObject({
      label: "Reschedule from History…",
      disabled: false,
    });
  });

  it("marks planned Anki actions as soon", () => {
    const all = buildBrowseMenus(context()).flatMap((menu) => menu.entries);
    for (const id of [
      "select-notes",
      "create-filtered-deck",
      "cards-mode",
      "full-screen",
      "zoom",
      "tags-clear-unused",
      "find-replace",
      "grade-now",
      "reposition",
    ]) {
      const entry = findItem(all, id);
      expect(entry, id).toMatchObject({ hint: "soon", disabled: true });
      if (entry?.kind === "item") {
        expect(entry.description).toBeTruthy();
      }
    }
  });

  it("enables Find Duplicates unless the pane is busy", () => {
    expect(
      findItem(entriesOf("notes", context()), "find-duplicates"),
    ).toMatchObject({
      label: "Find Duplicates…",
      disabled: false,
    });
    expect(
      findItem(
        entriesOf("notes", context({ busy: true })),
        "find-duplicates",
      ),
    ).toMatchObject({ disabled: true });
  });

  it("enables Change Note Type for a note selection", () => {
    expect(findItem(entriesOf("notes", context()), "note-type-change")).toMatchObject({
      label: "Change Note Type…",
      disabled: false,
    });
    expect(
      findItem(
        entriesOf("notes", context({ noteCount: 0, cardCount: 0 })),
        "note-type-change",
      ),
    ).toMatchObject({ disabled: true });
    expect(
      findItem(entriesOf("notes", context({ busy: true })), "note-type-change"),
    ).toMatchObject({ disabled: true });
  });

  it("checks search, view, and editor state", () => {
    const state = context({
      liveSearch: true,
      matchCase: true,
      pinnedSearchActive: true,
      semanticActive: true,
      filtersVisible: false,
      editorOpen: false,
      editorDock: "right",
    });
    const view = entriesOf("view", state);
    expect(findItem(view, "live-toggle")).toMatchObject({ checked: true });
    expect(findItem(view, "match-case-toggle")).toMatchObject({
      checked: true,
    });
    expect(findItem(view, "filter-pin")).toMatchObject({ checked: true });
    expect(findItem(view, "semantic-focus")).toMatchObject({
      disabled: false,
    });
    expect(findItem(view, "filters-toggle")).toMatchObject({ checked: false });
    expect(findItem(view, "editor-toggle")).toMatchObject({ checked: false });
    expect(
      findItem(buildSubmenuEntries("layout", state), "editor-right"),
    ).toMatchObject({ checked: true });
  });

  it("disables pin when there is nothing to pin", () => {
    const view = entriesOf("view", context({ hasQuery: false }));
    expect(findItem(view, "filter-pin")).toMatchObject({ disabled: true });
  });

  it("disables semantic search when retrieval is unavailable", () => {
    const view = entriesOf(
      "view",
      context({ semanticAvailable: false, semanticIndexed: 0, semanticTotal: 0 }),
    );
    expect(findItem(view, "semantic-focus")).toMatchObject({ disabled: true });
    expect(findItem(view, "semantic-index")).toMatchObject({
      disabled: true,
      hint: "0/0",
    });
  });

  it("builds the flag, importance, retention, column, sort, saved, and export submenus", () => {
    const flags = buildSubmenuEntries("flags", context({ commonFlag: 2 }));
    const checkedFlags = flags.filter(
      (entry) => entry.kind === "item" && entry.checked,
    );
    expect(checkedFlags).toHaveLength(1);
    expect(checkedFlags[0]).toMatchObject({ id: "flag:2" });

    const mixed = buildSubmenuEntries("flags", context({ commonFlag: null }));
    expect(
      mixed.some((entry) => entry.kind === "item" && entry.checked),
    ).toBe(false);

    const importance = buildSubmenuEntries(
      "importance",
      context({ activeImportance: "b", activeImportanceSource: "note" }),
    );
    expect(itemIds(importance)).toEqual([
      "importance:note:a",
      "importance:note:b",
      "importance:note:c",
      "importance:note:clear",
      "importance:card:a",
      "importance:card:b",
      "importance:card:c",
      "importance:card:clear",
    ]);
    expect(findItem(importance, "importance:note:b")).toMatchObject({
      checked: true,
    });
    expect(findItem(importance, "importance:card:b")).toMatchObject({
      checked: false,
    });

    const cardImportance = buildSubmenuEntries(
      "importance",
      context({ activeImportance: "b", activeImportanceSource: "card" }),
    );
    expect(findItem(cardImportance, "importance:card:b")).toMatchObject({
      checked: true,
    });
    expect(findItem(cardImportance, "importance:note:b")).toMatchObject({
      checked: false,
    });

    const retention = buildSubmenuEntries(
      "retention",
      context({ activeRetention: 0.85 }),
    );
    expect(itemIds(retention)).toEqual([
      "retention:inherit",
      "retention:0.8",
      "retention:0.85",
      "retention:0.9",
    ]);
    expect(findItem(retention, "retention:0.85")).toMatchObject({
      checked: true,
    });

    const columns = buildSubmenuEntries("columns", context());
    expect(findItem(columns, "column:sort_field")).toMatchObject({
      checked: true,
    });
    expect(findItem(columns, "column:sort_field")).not.toMatchObject({
      disabled: true,
    });

    const sort = buildSubmenuEntries("sort", context({ sort: "due" }));
    expect(findItem(sort, "sort:due")).toMatchObject({
      checked: true,
      hint: "▲",
    });

    const noRsd = buildSubmenuEntries("sort", context());
    expect(findItem(noRsd, "sort:ascending_rsd")).toBeUndefined();

    const rsd = buildSubmenuEntries(
      "sort",
      context({ rsdDate: "2026-12-01", columns: [...DEFAULT_VISIBLE_COLUMNS, "rsd"] }),
    );
    expect(findItem(rsd, "sort:ascending_rsd")).toMatchObject({
      checked: false,
    });
    expect(findItem(rsd, "sort:descending_rsd")).toBeDefined();

    const rsdHiddenColumn = buildSubmenuEntries(
      "sort",
      context({ rsdDate: "2026-12-01" }),
    );
    expect(findItem(rsdHiddenColumn, "sort:ascending_rsd")).toBeUndefined();

    const saved = buildSubmenuEntries(
      "saved",
      context({ savedSearches: [{ name: "Hard", query: "prop:lapses>=2" }] }),
    );
    expect(itemIds(saved)).toEqual(["saved:Hard"]);

    const exports = buildSubmenuEntries("export", context());
    expect(itemIds(exports)).toEqual([
      "export-notes-table",
      "export-cards-table",
    ]);
  });

  it("skips headings, separators, and disabled items when moving focus", () => {
    const cards = entriesOf("cards", context({ cardCount: 1, noteCount: 1 }));
    const first = firstEnabledIndex(cards);
    expect(cards[first]).toMatchObject({ id: "review" });
    const next = nextEnabledIndex(cards, first, 1);
    expect(next).toBeGreaterThan(first);
    expect(cards[next]?.kind).toBe("item");
    expect(nextEnabledIndex([], 0, 1)).toBe(-1);
  });
});

describe("browse shortcuts", () => {
  const base: BrowseShortcutInput = {
    key: "s",
    code: "KeyS",
    ctrlKey: true,
    metaKey: false,
    altKey: true,
    shiftKey: false,
    target: null,
  };

  it("maps the Alt-safe chords", () => {
    expect(resolveBrowseShortcut(base)).toBe("invert-selection");
    expect(resolveBrowseShortcut({ ...base, key: "k", code: "KeyK" })).toBe(
      "mark-toggle",
    );
    expect(resolveBrowseShortcut({ ...base, key: "t", code: "KeyT" })).toBe(
      "tags-add",
    );
    expect(
      resolveBrowseShortcut({
        ...base,
        key: "t",
        code: "KeyT",
        shiftKey: true,
      }),
    ).toBe("tags-remove");
    expect(resolveBrowseShortcut({ ...base, key: "d", code: "KeyD" })).toBe(
      "deck-change",
    );
    expect(resolveBrowseShortcut({ ...base, key: "j", code: "KeyJ" })).toBe(
      "suspend-toggle",
    );
    expect(resolveBrowseShortcut({ ...base, key: "b", code: "KeyB" })).toBe(
      "bury-toggle",
    );
    expect(resolveBrowseShortcut({ ...base, key: "i", code: "KeyI" })).toBe(
      "card-info",
    );
    expect(resolveBrowseShortcut({ ...base, key: "h", code: "KeyH" })).toBe(
      "help-guide",
    );
    expect(
      resolveBrowseShortcut({ ...base, key: "3", code: "Digit3" }),
    ).toBe("flag:3");
  });

  it("maps the focus shortcuts", () => {
    expect(
      resolveBrowseShortcut({
        ...base,
        key: "f",
        code: "KeyF",
        altKey: false,
      }),
    ).toBe("search-focus");
    expect(
      resolveBrowseShortcut({
        ...base,
        key: "f",
        code: "KeyF",
        altKey: false,
        shiftKey: true,
      }),
    ).toBe("go-filter");
    expect(
      resolveBrowseShortcut({
        ...base,
        key: "l",
        code: "KeyL",
        altKey: false,
        shiftKey: true,
      }),
    ).toBe("go-card-list");
  });

  it("ignores browser-reserved keys, editable targets, and repeats", () => {
    for (const key of ["w", "p", "n", "e", "j", "k", "d"]) {
      expect(
        resolveBrowseShortcut({
          ...base,
          key,
          code: `Key${key.toUpperCase()}`,
          altKey: false,
        }),
      ).toBeNull();
    }
    expect(
      resolveBrowseShortcut({ ...base, key: "1", code: "Digit1", altKey: false }),
    ).toBeNull();
    expect(
      resolveBrowseShortcut({
        ...base,
        target: ({ closest: () => ({}) } as unknown) as Element,
      }),
    ).toBeNull();
    expect(resolveBrowseShortcut({ ...base, repeat: true })).toBeNull();
    expect(resolveBrowseShortcut({ ...base, altGraph: true })).toBeNull();
    expect(resolveBrowseShortcut({ ...base, isComposing: true })).toBeNull();
  });

  it("publishes a shortcut table for the help dialog", () => {
    expect(BROWSE_SHORTCUT_ROWS.length).toBeGreaterThan(10);
    expect(
      BROWSE_SHORTCUT_ROWS.some((row) => row.keys.includes("Ctrl+Alt+S")),
    ).toBe(true);
  });
});

describe("browse view preferences", () => {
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

  it("defaults the filter sidebar on and round-trips the choice", () => {
    const storage = memoryStorage();
    expect(loadFiltersVisible(storage)).toBe(true);
    saveFiltersVisible(false, storage);
    expect(loadFiltersVisible(storage)).toBe(false);
    storage.setItem("fsrs-cards.browse.filters-visible.v1", "{bad json");
    expect(loadFiltersVisible(storage)).toBe(true);
    expect(normalizeFiltersVisible(undefined)).toBe(true);
    expect(normalizeFiltersVisible(false)).toBe(false);
  });
});
