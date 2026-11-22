import { describe, expect, it } from "vitest";

import {
  buildFilterFragment,
  changeRowTerm,
  composeFilterFragment,
  countFilterRows,
  defaultFilterRows,
  describeFilterRows,
  duplicateIncludeRow,
  duplicateRowWarning,
  FILTER_STORAGE_KEY,
  termOptionDisabled,
  findFilterFragment,
  loadFilterRows,
  newFilterRow,
  orderDeckTreeForCurrent,
  parseDuration,
  parseFilterFragment,
  removeFilterFragment,
  resolveDefaultDeckPath,
  rowIsEffective,
  saveFilterRows,
  validateFilterRows,
  type FilterRow,
} from "../src/panels/browse/elementFilter";

function stripIds(rows: FilterRow[]): Array<Omit<FilterRow, "id">> {
  return rows.map(({ id: _id, ...row }) => row);
}

function row(term: FilterRow["term"], overrides: Partial<FilterRow> = {}): FilterRow {
  return { ...newFilterRow(term), ...overrides };
}

describe("filter rows", () => {
  it("builds one group per effective row and parses it back", () => {
    const rows: FilterRow[] = [
      row("deck", { values: ["Default", "Anatomy"], includeSubdecks: true }),
      row("state", { values: ["new", "learn"] }),
      row("suspended", { mode: "exclude" }),
      row("priority", { min: "3", max: "5" }),
      row("stability", { min: "14", max: "21" }),
      row("retention", { min: "85", max: "95" }),
      row("lastReview", { min: "7", max: "30" }),
      row("nextReview", {
        dateMode: "absolute",
        dateMin: "2026-01-01",
        dateMax: "2026-06-30",
      }),
    ];
    const fragment = buildFilterFragment(rows);
    expect(fragment).toBe(
      "((deck:Default or deck:Anatomy) (is:new or is:learn) " +
        "-(is:suspended) (prop:priority>=3 prop:priority<=5) " +
        "(prop:stability>=14 prop:stability<=21) " +
        "(prop:retention>=0.85 prop:retention<=0.95) " +
        "(prop:last_review>=7 prop:last_review<=30) " +
        "(prop:due_day>=2026-01-01 prop:due_day<=2026-06-30))",
    );
    expect(stripIds(parseFilterFragment(fragment)!)).toEqual(stripIds(rows));
  });

  it("skips blank and empty rows", () => {
    const rows = [
      newFilterRow(null),
      row("deck"),
      row("state"),
      row("priority"),
    ];
    expect(buildFilterFragment(rows)).toBe("");
    expect(countFilterRows(rows)).toBe(0);
    expect(rowIsEffective(rows[0]!)).toBe(false);
  });

  it("supports exact decks and multi-value note types", () => {
    const rows = [
      row("deck", { values: ["A"], includeSubdecks: false }),
      row("noteType", { values: ["Basic", "Cloze"] }),
    ];
    expect(buildFilterFragment(rows)).toBe(
      "((deckexact:A) (noteexact:Basic or noteexact:Cloze))",
    );
    expect(stripIds(parseFilterFragment(buildFilterFragment(rows))!)).toEqual(
      stripIds(rows),
    );
  });

  it("builds and parses child-tag and exact-tag rows", () => {
    const child = row("tag", {
      values: ["heart", "heart::failure"],
      includeChildren: true,
    });
    expect(buildFilterFragment([child])).toBe(
      "((tag:heart or tag:heart::failure))",
    );
    expect(stripIds(parseFilterFragment(buildFilterFragment([child]))!)).toEqual(
      stripIds([child]),
    );

    const exact = row("tag", { values: ["heart"], includeChildren: false });
    expect(buildFilterFragment([exact])).toBe("((tagexact:heart))");
    expect(stripIds(parseFilterFragment(buildFilterFragment([exact]))!)).toEqual(
      stripIds([exact]),
    );
    expect(describeFilterRows([exact])).toEqual(["Tag: heart (exact)"]);
    expect(termOptionDisabled([child], newFilterRow(null), "tag")).toBe(true);
    expect(
      duplicateRowWarning([
        child,
        row("tag", { values: ["cardiology"] }),
      ])?.label,
    ).toBe("Tag");
  });

  it("parses the first-version fragment shapes", () => {
    const rows = parseFilterFragment(
      "((prop:priority=5) (is:new or is:learn) (is:suspended))",
    );
    expect(rows).not.toBeNull();
    expect(rows!.map((item) => item.term)).toEqual([
      "priority",
      "state",
      "suspended",
    ]);
    expect(rows![0]!.min).toBe("5");
    expect(rows![0]!.max).toBe("5");
    expect(rows![1]!.values).toEqual(["new", "learn"]);
  });

  it("finds the outer fragment and preserves it through facet edits", () => {
    const fragment = "((deck:Anatomy) (prop:lapses>=2))";
    expect(findFilterFragment(fragment)?.fragment).toBe(fragment);
    expect(findFilterFragment(`${fragment} tag:geo`)?.fragment).toBe(fragment);
    expect(findFilterFragment(`(${fragment}) tag:geo`)?.fragment).toBe(fragment);
    expect(findFilterFragment(`${fragment} or tag:geo`)).toBeNull();
    expect(findFilterFragment(`-${fragment}`)).toBeNull();
  });

  it("removes and composes without disturbing typed text", () => {
    const fragment = "((prop:priority>=4))";
    const match = findFilterFragment(`${fragment} tag:geo`)!;
    expect(removeFilterFragment(`${fragment} tag:geo`, match)).toBe("tag:geo");
    expect(composeFilterFragment(fragment, "tag:geo")).toBe(
      `${fragment} (tag:geo)`,
    );
    expect(composeFilterFragment("", "tag:geo")).toBe("tag:geo");
    expect(composeFilterFragment(fragment, "")).toBe(fragment);
  });

  it("validates ranges, durations, retention, and dates", () => {
    expect(validateFilterRows(defaultFilterRows(null)).valid).toBe(true);

    const priority = row("priority", { min: "6" });
    expect(validateFilterRows([priority]).errors[priority.id]).toBe(
      "Maximum is 5.",
    );

    const reversed = row("lapses", { min: "5", max: "1" });
    expect(validateFilterRows([reversed]).errors[reversed.id]).toBe(
      "Minimum must be at most the maximum.",
    );

    const retention = row("retention", { min: "101" });
    expect(validateFilterRows([retention]).errors[retention.id]).toBe(
      "Use a percentage from 0 to 100.",
    );

    const duration = row("stability", { min: "fortnight" });
    expect(validateFilterRows([duration]).errors[duration.id]).toBe(
      "Use days, d, w, m, or y.",
    );

    const negative = row("lastReview", { min: "-1" });
    expect(validateFilterRows([negative]).errors[negative.id]).toBe(
      "Days ago cannot be negative.",
    );

    const date = row("nextReview", {
      dateMode: "absolute",
      dateMin: "2026-13-01",
    });
    expect(validateFilterRows([date]).errors[date.id]).toBe(
      "Start must be a date.",
    );

    const overdue = row("nextReview", { min: "-5" });
    expect(validateFilterRows([overdue]).valid).toBe(true);
  });

  it("parses duration short forms", () => {
    expect(parseDuration("14")).toBe(14);
    expect(parseDuration("2w")).toBe(14);
    expect(parseDuration("1m")).toBe(30);
    expect(parseDuration("1y")).toBe(365);
    expect(parseDuration("fortnight")).toBeNull();
  });

  it("warns for duplicate or contradictory rows", () => {
    expect(
      duplicateRowWarning([
        row("deck", { values: ["A"] }),
        row("deck", { values: ["B"] }),
      ])?.message,
    ).toContain("Remove one");
    expect(
      duplicateRowWarning([
        row("deck", { values: ["A"] }),
        row("deck", { values: ["B"], mode: "exclude" }),
      ]),
    ).toBeNull();
    expect(duplicateRowWarning([row("deck"), row("deck")])).toBeNull();
    expect(
      duplicateRowWarning([
        row("state", { values: ["new"] }),
        row("state", { values: ["review"] }),
      ])?.label,
    ).toBe("State");
    expect(
      duplicateRowWarning([row("noteType", { values: ["Basic"] })]),
    ).toBeNull();
    expect(
      duplicateRowWarning([
        row("priority", { min: "1" }),
        row("priority", { min: "2" }),
      ])?.message,
    ).toContain("one interval is enough");
    expect(
      duplicateRowWarning([
        row("priority", { min: "1" }),
        row("priority", { min: "2", mode: "exclude" }),
      ]),
    ).toBeNull();
    expect(
      duplicateRowWarning([row("suspended"), row("suspended")])?.message,
    ).toContain("already filtered");
    expect(
      duplicateRowWarning([row("suspended"), row("buried")]),
    ).toBeNull();
  });

  it("enforces one Include row per term", () => {
    const includedDeck = row("deck", { values: ["A"] });
    const excludedDeck = row("deck", { mode: "exclude", values: ["B"] });
    const blank = newFilterRow(null);
    expect(termOptionDisabled([includedDeck], blank, "deck")).toBe(true);
    expect(termOptionDisabled([includedDeck], includedDeck, "deck")).toBe(
      false,
    );
    expect(termOptionDisabled([includedDeck], excludedDeck, "deck")).toBe(
      false,
    );
    expect(termOptionDisabled([excludedDeck], blank, "deck")).toBe(false);
    expect(termOptionDisabled([row("priority", { min: "1" })], blank, "priority")).toBe(
      true,
    );
    expect(termOptionDisabled([row("suspended")], blank, "suspended")).toBe(
      true,
    );
    const suspended = row("suspended");
    expect(termOptionDisabled([suspended], suspended, "suspended")).toBe(
      false,
    );

    const first = row("priority", { min: "3" });
    const second = row("priority", { min: "4" });
    expect(duplicateIncludeRow([first, second], second)?.id).toBe(first.id);
    const excludedOnly = { ...second, mode: "exclude" as const };
    expect(duplicateIncludeRow([excludedOnly], excludedOnly)).toBeNull();
    expect(duplicateIncludeRow([first, excludedOnly], excludedOnly)?.id).toBe(
      first.id,
    );
  });

  it("describes active rows and counts them", () => {
    const rows = [
      row("deck", { values: ["A", "B"] }),
      row("suspended", { mode: "exclude" }),
      row("priority", { min: "3", max: "5" }),
    ];
    expect(describeFilterRows(rows)).toEqual([
      "Deck: A, B (subdecks)",
      "Not Suspended",
      "Card priority 3–5",
    ]);
    expect(countFilterRows(rows)).toBe(3);
    expect(
      describeFilterRows([row("nextReview", { min: "0", max: "7" })]),
    ).toEqual(["Due date 0–7 days"]);
  });

  it("changes term without losing the row identity or mode", () => {
    const original = row("deck", { mode: "exclude", values: ["A"] });
    const changed = changeRowTerm(original, "lapses", null);
    expect(changed.id).toBe(original.id);
    expect(changed.mode).toBe("exclude");
    expect(changed.term).toBe("lapses");
    expect(changed.values).toEqual([]);
  });

  it("resolves the current deck and orders the tree", () => {
    expect(
      resolveDefaultDeckPath({
        selectedDeck: "B",
        reviewDeck: "A",
        cardDeck: null,
        deckPaths: ["A", "B"],
      }),
    ).toBe("B");
    expect(
      resolveDefaultDeckPath({
        selectedDeck: null,
        reviewDeck: "A",
        cardDeck: null,
        deckPaths: ["A", "B"],
      }),
    ).toBeNull();
    expect(
      resolveDefaultDeckPath({
        selectedDeck: undefined,
        reviewDeck: "A",
        cardDeck: "B",
        deckPaths: ["A", "B"],
      }),
    ).toBe("A");

    const tree = [
      {
        path: "A",
        children: [{ path: "A::X", children: [] }, { path: "A::Y", children: [] }],
      },
      { path: "B", children: [] },
    ];
    expect(orderDeckTreeForCurrent(tree, "A::Y")).toEqual([
      {
        path: "A",
        children: [
          { path: "A::Y", children: [] },
          { path: "A::X", children: [] },
        ],
      },
      { path: "B", children: [] },
    ]);
  });

  it("round-trips the draft through profile storage", () => {
    const store = new Map<string, string>();
    const storage: Storage = {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (key) => store.get(key) ?? null,
      key: (index) => [...store.keys()][index] ?? null,
      removeItem: (key) => {
        store.delete(key);
      },
      setItem: (key, value) => {
        store.set(key, value);
      },
    };
    expect(loadFilterRows(storage)).toBeNull();
    const rows = defaultFilterRows("A");
    saveFilterRows(rows, storage);
    expect(store.has(FILTER_STORAGE_KEY)).toBe(true);
    expect(stripIds(loadFilterRows(storage)!)).toEqual(stripIds(rows));
  });
});
