import { describe, expect, it } from "vitest";

import { TODAY_SEARCHES } from "../src/shell/todaySearches";
import {
  buildKnownValues,
  deckFacetValue,
  emptySelection,
  includeTargets,
  parseSidebarSelection,
  rangeInFacet,
  selectionState,
  serializeSidebarSelection,
  setFacetRange,
  tagFacetValue,
  toggleSelection,
  untaggedFacetValue,
  type FilterTarget,
  type KnownValues,
  type SidebarFacet,
  type SidebarSelection,
} from "../src/panels/browse/sidebarSelection";

const STATES = [
  { query: "is:new", countKey: "new" },
  { query: "is:learn", countKey: "learn" },
  { query: "is:review", countKey: "review" },
  { query: "is:suspended", countKey: "suspended" },
  { query: "is:buried", countKey: "buried" },
];

function known(): KnownValues {
  return buildKnownValues({
    deckPaths: ["Embryology", "Cardiology", "Parent", "Parent::Child", "My Deck"],
    noteTypes: [
      { name: "Basic", key: "basic" },
      { name: "Basic (and reversed card)", key: "basic-reversed" },
    ],
    tagNames: ["cardio", "geo", "geo::europe", "Parent::Child"],
    states: STATES,
    flags: [0, 1, 2, 3, 4, 5, 6],
    today: TODAY_SEARCHES,
  });
}

function keys(
  selection: SidebarSelection,
  facet: SidebarFacet,
  mode: "include" | "exclude",
): string[] {
  return selection[mode][facet].map((value) => value.key);
}

function parse(text: string): SidebarSelection {
  return parseSidebarSelection(text, known(), false);
}

function target(facet: SidebarFacet, value = deckFacetValue("Embryology")): FilterTarget {
  return { facet, value };
}

describe("sidebar selection parser", () => {
  it("returns an empty selection for an empty query", () => {
    const selection = parse("   ");
    expect(selection.include.decks).toEqual([]);
    expect(selection.opaque).toEqual([]);
  });

  it("maps deck and state terms", () => {
    const selection = parse("deck:Embryology is:review");
    expect(keys(selection, "decks", "include")).toEqual(["deck:Embryology"]);
    expect(keys(selection, "state", "include")).toEqual(["is:review"]);
    expect(selection.opaque).toEqual([]);
  });

  it("maps a same-facet OR group", () => {
    const selection = parse("(deck:Embryology or deck:Cardiology)");
    expect(keys(selection, "decks", "include")).toEqual([
      "deck:Embryology",
      "deck:Cardiology",
    ]);
  });

  it("maps negated terms to exclusions", () => {
    const selection = parse("deck:Embryology -is:suspended");
    expect(keys(selection, "decks", "include")).toEqual(["deck:Embryology"]);
    expect(keys(selection, "state", "exclude")).toEqual(["is:suspended"]);
  });

  it("maps negated same-facet groups to exclusions", () => {
    const selection = parse("-(is:learn or is:suspended)");
    expect(keys(selection, "state", "exclude")).toEqual([
      "is:learn",
      "is:suspended",
    ]);
  });

  it("unquotes deck, tag, and note-type values", () => {
    const selection = parse(
      'deck:"My Deck" tag:"Parent::Child" note:"Basic (and reversed card)"',
    );
    expect(keys(selection, "decks", "include")).toEqual(['deck:"My Deck"']);
    expect(keys(selection, "tags", "include")).toEqual(['tag:Parent::Child']);
    expect(keys(selection, "noteTypes", "include")).toEqual([
      'note:"Basic (and reversed card)"',
    ]);
  });

  it("maps note-type keys and legacy notetype: terms", () => {
    const byKey = parse("note:basic");
    const byAlias = parse("notetype:basic");
    expect(keys(byKey, "noteTypes", "include")).toEqual(["note:Basic"]);
    expect(keys(byAlias, "noteTypes", "include")).toEqual(["note:Basic"]);
  });

  it("maps the is:learning alias", () => {
    const selection = parse("is:learning");
    expect(keys(selection, "state", "include")).toEqual(["is:learn"]);
  });

  it("maps flags", () => {
    const selection = parse("flag:4");
    expect(keys(selection, "flags", "include")).toEqual(["flag:4"]);
  });

  it("maps Untagged with inverted polarity", () => {
    const included = parse("-tag:*");
    expect(keys(included, "tags", "include")).toEqual(["untagged"]);
    const excluded = parse("tag:*");
    expect(keys(excluded, "tags", "exclude")).toEqual(["untagged"]);
  });

  it("maps a real tag and a parent tag", () => {
    const selection = parse("tag:geo");
    expect(keys(selection, "tags", "include")).toEqual(["tag:geo"]);
  });

  it("maps a multi-term Today bucket before the individual terms", () => {
    const selection = parse(
      "prop:due<=0 -is:new -is:suspended -is:buried",
    );
    expect(keys(selection, "today", "include")).toEqual(["all_due"]);
    expect(selection.include.state).toEqual([]);
    expect(selection.exclude.state).toEqual([]);
  });

  it("maps single-token Today buckets and OR groups", () => {
    expect(keys(parse("added:2"), "today", "include")).toEqual(["added"]);
    const selection = parse("(added:2 or rated:2)");
    expect(keys(selection, "today", "include")).toEqual(["added", "studied"]);
  });

  it("keeps unknown terms opaque", () => {
    const bare = parse("flower");
    expect(bare.opaque).toEqual(["flower"]);
    expect(bare.include.decks).toEqual([]);

    const property = parse("prop:lapses>3");
    expect(property.opaque).toEqual(["prop:lapses>3"]);

    const unknownDeck = parse("deck:Unknown");
    expect(unknownDeck.opaque).toEqual(["deck:Unknown"]);
    expect(unknownDeck.include.decks).toEqual([]);

    const flagSeven = parse("flag:7");
    expect(flagSeven.opaque).toEqual(["flag:7"]);

    const due = parse("is:due");
    expect(due.opaque).toEqual(["is:due"]);
  });

  it("keeps a cross-facet OR opaque", () => {
    const selection = parse("(deck:Embryology or is:review)");
    expect(selection.include.decks).toEqual([]);
    expect(selection.include.state).toEqual([]);
    expect(selection.opaque).toEqual(["(deck:Embryology or is:review)"]);
  });

  it("keeps a mixed-polarity same-facet OR opaque", () => {
    const selection = parse("(is:new or -is:review)");
    expect(selection.include.state).toEqual([]);
    expect(selection.exclude.state).toEqual([]);
    expect(selection.opaque).toEqual(["(is:new or -is:review)"]);
  });

  it("flattens a parenthesized conjunction", () => {
    const selection = parse("(deck:Embryology is:review)");
    expect(keys(selection, "decks", "include")).toEqual(["deck:Embryology"]);
    expect(keys(selection, "state", "include")).toEqual(["is:review"]);
    expect(selection.opaque).toEqual([]);
  });

  it("preserves a nested structured group verbatim", () => {
    const fragment =
      "((prop:priority=5) (is:review) (deckexact:Embryology))";
    const selection = parse(`${fragment} tag:geo`);
    expect(selection.opaque).toEqual([fragment]);
    expect(keys(selection, "tags", "include")).toEqual(["tag:geo"]);

    const toggled = toggleSelection(selection, target("decks"), "include");
    const serialized = serializeSidebarSelection(toggled);
    expect(serialized).toContain(fragment);
    const reparsed = parse(serialized);
    expect(reparsed.opaque).toEqual([fragment]);
    expect(keys(reparsed, "decks", "include")).toEqual(["deck:Embryology"]);
  });

  it("treats nested groups as opaque even when their terms map to facets", () => {
    const selection = parse("((deck:Embryology))");
    expect(selection.include.decks).toEqual([]);
    expect(selection.opaque).toEqual(["((deck:Embryology))"]);
  });

  it("keeps a second positive same-facet clause opaque", () => {
    const selection = parse("deck:Embryology deck:Cardiology");
    expect(keys(selection, "decks", "include")).toEqual(["deck:Embryology"]);
    expect(selection.opaque).toEqual(["deck:Cardiology"]);
  });

  it("drops an exact duplicate positive clause", () => {
    const selection = parse("deck:Embryology deck:Embryology");
    expect(keys(selection, "decks", "include")).toEqual(["deck:Embryology"]);
    expect(selection.opaque).toEqual([]);
  });

  it("keeps mixed facet and opaque terms together", () => {
    const selection = parse("deck:Embryology flower");
    expect(keys(selection, "decks", "include")).toEqual(["deck:Embryology"]);
    expect(selection.opaque).toEqual(["flower"]);
  });

  it("treats an unbalanced quote as one opaque clause", () => {
    const selection = parse('deck:"My Deck');
    expect(selection.opaque).toEqual(['(deck:"My Deck)']);
  });

  it("is case-insensitive when Match case is off", () => {
    const selection = parseSidebarSelection(
      "deck:embryology",
      known(),
      false,
    );
    expect(keys(selection, "decks", "include")).toEqual(["deck:Embryology"]);
  });

  it("is case-sensitive when Match case is on", () => {
    const selection = parseSidebarSelection(
      "deck:embryology",
      known(),
      true,
    );
    expect(selection.include.decks).toEqual([]);
    expect(selection.opaque).toEqual(["deck:embryology"]);
  });

  it("prefers an exact case match and keeps a third casing opaque", () => {
    const index = buildKnownValues({
      deckPaths: ["Case", "case"],
      noteTypes: [],
      tagNames: [],
      states: STATES,
      flags: [],
      today: TODAY_SEARCHES,
    });
    expect(
      keys(
        parseSidebarSelection("deck:Case", index, false),
        "decks",
        "include",
      ),
    ).toEqual(["deck:Case"]);
    expect(
      keys(
        parseSidebarSelection("deck:case", index, false),
        "decks",
        "include",
      ),
    ).toEqual(["deck:case"]);
    const ambiguous = parseSidebarSelection("deck:CASE", index, false);
    expect(ambiguous.include.decks).toEqual([]);
    expect(ambiguous.opaque).toEqual(["deck:CASE"]);
  });
});

describe("sidebar selection editing", () => {
  it("adds same-facet values with OR and removes a toggled value", () => {
    let selection = emptySelection();
    const embryology = target("decks");
    const cardiology = target("decks", deckFacetValue("Cardiology"));
    selection = toggleSelection(selection, embryology, "include");
    selection = toggleSelection(selection, cardiology, "include");
    expect(keys(selection, "decks", "include")).toEqual([
      "deck:Embryology",
      "deck:Cardiology",
    ]);
    selection = toggleSelection(selection, embryology, "include");
    expect(keys(selection, "decks", "include")).toEqual(["deck:Cardiology"]);
  });

  it("moves values between included and excluded", () => {
    const embryology = target("decks");
    let selection = toggleSelection(emptySelection(), embryology, "include");
    selection = toggleSelection(selection, embryology, "exclude");
    expect(keys(selection, "decks", "include")).toEqual([]);
    expect(keys(selection, "decks", "exclude")).toEqual(["deck:Embryology"]);

    selection = toggleSelection(selection, embryology, "include");
    expect(keys(selection, "decks", "include")).toEqual(["deck:Embryology"]);
    expect(keys(selection, "decks", "exclude")).toEqual([]);
  });

  it("removes an excluded value with another Alt toggle", () => {
    const embryology = target("decks");
    let selection = toggleSelection(emptySelection(), embryology, "exclude");
    selection = toggleSelection(selection, embryology, "exclude");
    expect(keys(selection, "decks", "exclude")).toEqual([]);
  });

  it("preserves opaque clauses while toggling", () => {
    const selection = toggleSelection(
      parse("flower"),
      target("decks"),
      "include",
    );
    expect(keys(selection, "decks", "include")).toEqual(["deck:Embryology"]);
    expect(selection.opaque).toEqual(["flower"]);
  });

  it("includes a range without toggling an already included value off", () => {
    const embryology = target("decks");
    const cardiology = target("decks", deckFacetValue("Cardiology"));
    const selection = includeTargets(
      toggleSelection(emptySelection(), embryology, "include"),
      [embryology, cardiology],
    );
    expect(keys(selection, "decks", "include")).toEqual([
      "deck:Embryology",
      "deck:Cardiology",
    ]);
  });

  it("replaces one facet with a Shift range and keeps other facets", () => {
    const embryology = target("decks");
    const cardiology = target("decks", deckFacetValue("Cardiology"));
    let selection = toggleSelection(emptySelection(), embryology, "include");
    selection = toggleSelection(
      selection,
      target("state", {
        key: "is:review",
        include: "is:review",
        exclude: "-is:review",
      }),
      "include",
    );
    selection = toggleSelection(selection, cardiology, "exclude");
    selection = setFacetRange(selection, "decks", [
      deckFacetValue("Cardiology"),
      deckFacetValue("Embryology"),
    ]);
    expect(keys(selection, "decks", "include")).toEqual([
      "deck:Cardiology",
      "deck:Embryology",
    ]);
    expect(keys(selection, "decks", "exclude")).toEqual([]);
    expect(keys(selection, "state", "include")).toEqual(["is:review"]);
  });

  it("reports included, excluded, and neutral states", () => {
    let selection = toggleSelection(
      emptySelection(),
      target("decks"),
      "include",
    );
    expect(selectionState(selection, "decks", "deck:Embryology")).toBe(
      "included",
    );
    selection = toggleSelection(selection, target("decks"), "exclude");
    expect(selectionState(selection, "decks", "deck:Embryology")).toBe(
      "excluded",
    );
    expect(selectionState(selection, "decks", "deck:Cardiology")).toBe(null);
  });

  it("handles the Untagged value with its inverted terms", () => {
    const untagged = target("tags", untaggedFacetValue());
    const included = toggleSelection(emptySelection(), untagged, "include");
    expect(keys(included, "tags", "include")).toEqual(["untagged"]);
    expect(serializeSidebarSelection(included)).toBe("-tag:*");
    const excluded = toggleSelection(emptySelection(), untagged, "exclude");
    expect(keys(excluded, "tags", "exclude")).toEqual(["untagged"]);
    expect(serializeSidebarSelection(excluded)).toBe("tag:*");
  });
});

describe("sidebar selection serialization", () => {
  it("ORs same-facet values and ANDs facets", () => {
    let selection = emptySelection();
    selection = toggleSelection(selection, target("decks"), "include");
    selection = toggleSelection(
      selection,
      target("decks", deckFacetValue("Cardiology")),
      "include",
    );
    selection = toggleSelection(
      selection,
      target("state", {
        key: "is:review",
        include: "is:review",
        exclude: "-is:review",
      }),
      "include",
    );
    selection = toggleSelection(
      selection,
      target("state", {
        key: "is:suspended",
        include: "is:suspended",
        exclude: "-is:suspended",
      }),
      "exclude",
    );
    expect(serializeSidebarSelection(selection)).toBe(
      "is:review -is:suspended (deck:Embryology or deck:Cardiology)",
    );
  });

  it("wraps multi-term Today buckets in an OR group", () => {
    let selection = emptySelection();
    for (const entry of TODAY_SEARCHES.slice(0, 2)) {
      selection = toggleSelection(
        selection,
        {
          facet: "today",
          value: {
            key: entry.countKey,
            include: entry.query,
            exclude: `-(${entry.query})`,
          },
        },
        "include",
      );
    }
    expect(serializeSidebarSelection(selection)).toBe(
      "((prop:due<=0 -is:new -is:suspended -is:buried) or " +
        "(prop:due=0 -is:new -is:suspended -is:buried))",
    );
  });

  it("keeps opaque clauses last so the first facet value stays first", () => {
    const selection = toggleSelection(
      parse("flower"),
      target("decks"),
      "include",
    );
    expect(serializeSidebarSelection(selection)).toBe(
      "deck:Embryology flower",
    );
  });

  it("keeps the checked facet value stable across a rewrite", () => {
    const original = parse("deck:Embryology deck:Cardiology");
    const reparsed = parse(serializeSidebarSelection(original));
    expect(keys(reparsed, "decks", "include")).toEqual(["deck:Embryology"]);
    expect(reparsed.opaque).toEqual(["deck:Cardiology"]);
  });

  it("round-trips a mixed selection", () => {
    const original = parse(
      "deck:Embryology (is:learn or is:review) -is:suspended " +
        "prop:lapses>3 flower",
    );
    const serialized = serializeSidebarSelection(original);
    const reparsed = parse(serialized);
    expect(keys(reparsed, "decks", "include")).toEqual(
      keys(original, "decks", "include"),
    );
    expect(keys(reparsed, "state", "include").sort()).toEqual(
      keys(original, "state", "include").sort(),
    );
    expect(keys(reparsed, "state", "exclude")).toEqual(
      keys(original, "state", "exclude"),
    );
    // The whole expression is opaque because of the cross-facet trailing text?
    // No: the facet terms resolve and the two unknown terms stay opaque.
    expect(original.opaque).toEqual(["prop:lapses>3", "flower"]);
    expect(reparsed.opaque).toEqual(original.opaque);
  });
});

describe("sidebar selection ranges", () => {
  const rows = [
    { facet: "decks" as const, key: "deck:A" },
    { facet: "decks" as const, key: "deck:B" },
    { facet: "decks" as const, key: "deck:C" },
    { facet: "state" as const, key: "is:new" },
  ];

  it("returns the contiguous same-facet range", () => {
    expect(
      rangeInFacet(rows, rows[0]!, rows[2]!).rows.map((row) => row.key),
    ).toEqual(["deck:A", "deck:B", "deck:C"]);
    expect(rangeInFacet(rows, rows[0]!, rows[2]!).usedAnchor).toBe(true);
  });

  it("handles a reversed range", () => {
    expect(
      rangeInFacet(rows, rows[2]!, rows[0]!).rows.map((row) => row.key),
    ).toEqual(["deck:A", "deck:B", "deck:C"]);
  });

  it("falls back to the target across sections", () => {
    const result = rangeInFacet(rows, rows[0]!, rows[3]!);
    expect(result.rows).toEqual([rows[3]]);
    expect(result.usedAnchor).toBe(false);
  });

  it("falls back when the anchor is no longer rendered", () => {
    const result = rangeInFacet(
      rows,
      { facet: "decks", key: "deck:Missing" },
      rows[2]!,
    );
    expect(result.rows).toEqual([rows[2]]);
    expect(result.usedAnchor).toBe(false);
  });
});
