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
  normalizeFilterRows,
  orderDeckTreeForCurrent,
  parseDuration,
  parseFilterFragment,
  removeFilterFragment,
  resolveDefaultDeckPath,
  rowIsEffective,
  rowsWithRsd,
  rsdFromRows,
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
      row("importance", { min: "3", max: "5", unit: "value" }),
      row("stability", { min: "14", max: "21" }),
      row("retention", { min: "85", max: "95" }),
      row("lastReview", { min: "7", max: "30" }),
      row("nextReview", {
        dateMode: "absolute",
        dateMin: "2026-01-01",
        dateMax: "2026-06-30",
      }),
      row("added", {
        dateMin: "2025-01-01",
        dateMax: "2025-12-31",
      }),
    ];
    const fragment = buildFilterFragment(rows);
    expect(fragment).toBe(
      "((deck:Default or deck:Anatomy) (is:new or is:learn) " +
        "-(is:suspended) (prop:importance>=3 prop:importance<=5) " +
        "(prop:stability>=14 prop:stability<=21) " +
        "(prop:retention>=0.85 prop:retention<=0.95) " +
        "(prop:last_review>=7 prop:last_review<=30) " +
        "(prop:due_day>=2026-01-01 prop:due_day<=2026-06-30) " +
        "(prop:added_day>=2025-01-01 prop:added_day<=2025-12-31))",
    );
    expect(stripIds(parseFilterFragment(fragment)!)).toEqual(stripIds(rows));
  });

  it("filters added cards by date or last-N days", () => {
    expect(newFilterRow("added").dateMode).toBe("absolute");

    const both = row("added", {
      dateMin: "2026-01-01",
      dateMax: "2026-06-30",
    });
    const fragment = buildFilterFragment([both]);
    expect(fragment).toBe(
      "((prop:added_day>=2026-01-01 prop:added_day<=2026-06-30))",
    );
    expect(stripIds(parseFilterFragment(fragment)!)).toEqual(stripIds([both]));
    expect(describeFilterRows([both])).toEqual([
      "Added: 2026-01-01 – 2026-06-30",
    ]);
    expect(findFilterFragment(`${fragment} tag:geo`)?.fragment).toBe(fragment);
    expect(composeFilterFragment(fragment, "tag:geo")).toBe(
      `${fragment} (tag:geo)`,
    );

    const oneSided = row("added", { dateMin: "2026-01-01" });
    expect(buildFilterFragment([oneSided])).toBe(
      "((prop:added_day>=2026-01-01))",
    );
    const parsedOneSided = parseFilterFragment(
      "((prop:added_day<=2026-06-30))",
    )!;
    expect(parsedOneSided[0]!.term).toBe("added");
    expect(parsedOneSided[0]!.dateMode).toBe("absolute");
    expect(parsedOneSided[0]!.dateMax).toBe("2026-06-30");

    const relative = row("added", { dateMode: "relative", min: "7" });
    const relativeFragment = buildFilterFragment([relative]);
    expect(relativeFragment).toBe("((added:7))");
    const parsedRelative = parseFilterFragment(relativeFragment)![0]!;
    expect(parsedRelative.term).toBe("added");
    expect(parsedRelative.dateMode).toBe("relative");
    expect(parsedRelative.min).toBe("7");
    expect(describeFilterRows([relative])).toEqual(["Added: last 7 days"]);

    const restored = normalizeFilterRows([
      { ...newFilterRow("added"), dateMode: "relative", min: "1" },
    ])!;
    expect(restored[0]!.dateMode).toBe("relative");
    expect(restored[0]!.min).toBe("1");

    expect(changeRowTerm(row("lastReview"), "added", null).dateMode).toBe(
      "absolute",
    );
    expect(changeRowTerm(row("added"), "nextReview", null).dateMode).toBe(
      "relative",
    );
  });

  it("skips blank and empty rows", () => {
    const rows = [
      newFilterRow(null),
      row("deck"),
      row("state"),
      row("importance"),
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
      "importance",
      "state",
      "suspended",
    ]);
    expect(rows![0]!.min).toBe("5");
    expect(rows![0]!.max).toBe("5");
    expect(rows![0]!.unit).toBe("value");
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

    const importance = row("importance", { min: "10", unit: "value" });
    expect(validateFilterRows([importance]).errors[importance.id]).toBe(
      "Maximum is 9.9.",
    );

    const tier = row("importance", { min: "b", max: "b", unit: "tier" });
    expect(validateFilterRows([tier]).valid).toBe(true);
    expect(buildFilterFragment([tier])).toBe("((prop:importance=b))");
    expect(
      stripIds(parseFilterFragment(buildFilterFragment([tier]))!),
    ).toEqual(stripIds([tier]));
    expect(describeFilterRows([tier])).toEqual(["Importance = B"]);
    const badTier = row("importance", { min: "d", max: "d", unit: "tier" });
    expect(validateFilterRows([badTier]).errors[badTier.id]).toBe(
      "Use a, b, or c.",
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

    const addedDate = row("added", { dateMax: "not-a-date" });
    expect(validateFilterRows([addedDate]).errors[addedDate.id]).toBe(
      "End must be a date.",
    );

    const addedReversed = row("added", {
      dateMin: "2026-06-30",
      dateMax: "2026-01-01",
    });
    expect(validateFilterRows([addedReversed]).errors[addedReversed.id]).toBe(
      "Start must be on or before the end.",
    );

    const addedOneSided = row("added", { dateMin: "2026-01-01" });
    expect(validateFilterRows([addedOneSided]).valid).toBe(true);
    expect(rowIsEffective(addedOneSided)).toBe(true);

    const addedDays = row("added", { dateMode: "relative", min: "0" });
    expect(validateFilterRows([addedDays]).errors[addedDays.id]).toBe(
      "Use a whole number of days, at least 1.",
    );

    const addedDaysValid = row("added", { dateMode: "relative", min: "7" });
    expect(validateFilterRows([addedDaysValid]).valid).toBe(true);
    expect(rowIsEffective(addedDaysValid)).toBe(true);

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
        row("importance", { min: "1", unit: "value" }),
        row("importance", { min: "2", unit: "value" }),
      ])?.message,
    ).toContain("one interval is enough");
    expect(
      duplicateRowWarning([
        row("importance", { min: "1", unit: "value" }),
        row("importance", { min: "2", unit: "value", mode: "exclude" }),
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
    expect(
      termOptionDisabled(
        [row("importance", { min: "1", unit: "value" })],
        blank,
        "importance",
      ),
    ).toBe(true);
    expect(termOptionDisabled([row("suspended")], blank, "suspended")).toBe(
      true,
    );
    const suspended = row("suspended");
    expect(termOptionDisabled([suspended], suspended, "suspended")).toBe(
      false,
    );

    const first = row("importance", { min: "3", unit: "value" });
    const second = row("importance", { min: "4", unit: "value" });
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
      row("importance", { min: "3", max: "5", unit: "value" }),
    ];
    expect(describeFilterRows(rows)).toEqual([
      "Deck: A, B (subdecks)",
      "Not Suspended",
      "Importance 3–5",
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

  it("keeps an explicitly empty draft empty", () => {
    expect(normalizeFilterRows({ version: 1, rows: [] })).toEqual([]);
    expect(normalizeFilterRows([])).toEqual([]);
  });

  it("regenerates duplicate and missing row ids", () => {
    const rows = normalizeFilterRows({
      version: 1,
      rows: [
        { id: "dup", term: "state", values: ["review"] },
        { id: "dup", term: "reps", min: "1" },
        { term: "tag", values: ["x"] },
      ],
    });
    expect(rows).not.toBeNull();
    const ids = rows!.map((item) => item.id);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    expect(ids.filter((id) => id === "dup")).toHaveLength(1);
    expect(ids.filter((id) => id.startsWith("filter-row-"))).toHaveLength(2);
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

describe("RSD filter row", () => {
  it("is never emitted into the search grammar", () => {
    const rows: FilterRow[] = [
      row("deck", { values: ["Default"] }),
      row("rsd", {
        rsdDate: "2026-12-01",
        min: "40",
        max: "60",
      }),
    ];
    expect(buildFilterFragment(rows)).toBe("((deck:Default))");
  });

  it("validates the target date and at least one bound", () => {
    const noDate = row("rsd", { min: "40" });
    expect(validateFilterRows([noDate]).errors[noDate.id]).toBe(
      "Choose a target date.",
    );

    const noBound = row("rsd", { rsdDate: "2026-12-01" });
    expect(validateFilterRows([noBound]).errors[noBound.id]).toBe(
      "Set at least one bound.",
    );

    const outOfRange = row("rsd", {
      rsdDate: "2026-12-01",
      min: "120",
    });
    expect(validateFilterRows([outOfRange]).errors[outOfRange.id]).toBe(
      "Use a percentage from 0 to 100.",
    );

    const inverted = row("rsd", {
      rsdDate: "2026-12-01",
      min: "80",
      max: "20",
    });
    expect(validateFilterRows([inverted]).errors[inverted.id]).toBe(
      "Minimum must be at most the maximum.",
    );

    const valid = row("rsd", {
      rsdDate: "2026-12-01",
      min: "40",
      max: "60",
    });
    expect(validateFilterRows([valid]).valid).toBe(true);
  });

  it("converts the row into a fraction condition", () => {
    const rows: FilterRow[] = [
      row("rsd", {
        rsdDate: "2026-12-01",
        min: "40",
        max: "60",
        mode: "exclude",
      }),
    ];
    expect(rsdFromRows(rows)).toEqual({
      targetDate: "2026-12-01",
      min: 0.4,
      max: 0.6,
      mode: "exclude",
    });
  });

  it("restores a condition into rows and clears it", () => {
    const rows = rowsWithRsd([row("deck", { values: ["Default"] })], {
      targetDate: "2026-12-01",
      min: 0.4,
      max: null,
      mode: "include",
    });
    const rsdRow = rows.find((item) => item.term === "rsd");
    expect(rsdRow?.rsdDate).toBe("2026-12-01");
    expect(rsdRow?.min).toBe("40");
    expect(rsdRow?.max).toBe("");
    expect(rowsWithRsd(rows, null).some((item) => item.term === "rsd")).toBe(
      false,
    );
  });

  it("appears in the chip summary", () => {
    const rows = [
      row("rsd", { rsdDate: "2026-12-01", min: "40", max: "60" }),
    ];
    expect(describeFilterRows(rows)).toEqual([
      "RSD 2026-12-01: 40%–60%",
    ]);
  });

  it("allows only one RSD row", () => {
    const first = row("rsd", { rsdDate: "2026-12-01", min: "40" });
    const second = row("rsd", { rsdDate: "2026-12-02", min: "50" });
    expect(countFilterRows([first, second])).toBe(2);
    expect(termOptionDisabled([first], second, "rsd")).toBe(true);
    expect(duplicateRowWarning([first, second])?.term).toBe("rsd");
  });

  it("persists the date in the draft", () => {
    const store = new Map<string, string>();
    const storage = {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (key: string) => store.get(key) ?? null,
      key: (index: number) => [...store.keys()][index] ?? null,
      removeItem: (key: string) => {
        store.delete(key);
      },
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };
    const rows = [
      row("rsd", { rsdDate: "2026-12-01", min: "40", max: "60" }),
    ];
    saveFilterRows(rows, storage);
    const restored = loadFilterRows(storage);
    expect(restored?.[0]?.rsdDate).toBe("2026-12-01");
    expect(restored?.[0]?.min).toBe("40");
  });
});
