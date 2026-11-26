import { describe, expect, it } from "vitest";

import {
  buildCardsTableRequest,
  buildNotesTableRequest,
  defaultExportOptions,
  exportBlockingReason,
  exportFileName,
  exportScopeLabel,
  exportStateFromIntent,
  exportSummaryLines,
  fszcAvailability,
  filenameFromDisposition,
  formatBytes,
  formatCount,
  normalizeScopeKind,
  resolveExportScope,
  scopeKindsFor,
  type ExportSummaryData,
} from "../src/panels/transfer/export/exportModel";

const TODAY = new Date(2026, 10, 19, 12, 0, 0);

describe("export formats and scopes", () => {
  it("filters the shared scope by format", () => {
    expect(scopeKindsFor("fsz")).toEqual(["collection"]);
    expect(scopeKindsFor("fszd")).toEqual(["deck", "deck_subtrees"]);
    expect(scopeKindsFor("notes")).toContain("browser_selection");
    expect(scopeKindsFor("cards")).toContain("saved_search");
    expect(scopeKindsFor("fszc")).toContain("notes");
  });

  it("normalizes a scope that the format does not accept", () => {
    expect(normalizeScopeKind("fsz", "deck")).toBe("collection");
    expect(normalizeScopeKind("fszd", "collection")).toBe("deck");
    expect(normalizeScopeKind("notes", "deck")).toBe("deck");
  });

  it("resolves every shared scope kind", () => {
    const base = {
      kind: "collection" as const,
      deckId: "deck-a",
      search: "tag:pharm",
      savedSearchQuery: "deck:Medicine",
      browseNoteIds: ["note-a", "note-b"],
      noteList: "guid-a, guid-b\nguid-a",
    };
    expect(resolveExportScope(base)).toEqual({ kind: "collection" });
    expect(resolveExportScope({ ...base, kind: "deck" })).toEqual({
      kind: "deck",
      deck_id: "deck-a",
      include_subdecks: false,
    });
    expect(resolveExportScope({ ...base, kind: "deck_subtrees" })).toEqual({
      kind: "deck",
      deck_id: "deck-a",
      include_subdecks: true,
    });
    expect(resolveExportScope({ ...base, kind: "search" })).toEqual({
      kind: "search",
      query: "tag:pharm",
    });
    expect(resolveExportScope({ ...base, kind: "saved_search" })).toEqual({
      kind: "search",
      query: "deck:Medicine",
    });
    expect(resolveExportScope({ ...base, kind: "browser_selection" })).toEqual({
      kind: "notes",
      note_ids: ["note-a", "note-b"],
    });
    expect(resolveExportScope({ ...base, kind: "notes" })).toEqual({
      kind: "notes",
      note_guids: ["guid-a", "guid-b"],
    });
  });

  it("carries a saved search's RSD scope read-only", () => {
    const rsd = {
      target_date: "2026-12-01",
      min: 0.4,
      max: 0.8,
      mode: "include" as const,
    };
    const base = {
      kind: "saved_search" as const,
      deckId: "",
      search: "",
      savedSearchQuery: "tag:boards",
      savedSearchRsd: rsd,
      browseNoteIds: [],
      noteList: "",
    };
    expect(resolveExportScope(base)).toEqual({
      kind: "search",
      query: "tag:boards",
      rsd,
    });
    expect(
      resolveExportScope({ ...base, savedSearchQuery: "" }),
    ).toEqual({ kind: "search", query: "", rsd });
    expect(
      resolveExportScope({ ...base, savedSearchQuery: null, savedSearchRsd: null }),
    ).toBeNull();
  });

  it("adds an RSD line to the summary", () => {
    const data: ExportSummaryData = {
      fsz: null,
      deckNotes: 12,
      notes: null,
      cards: null,
      fszc: null,
      mode: "full",
      rsd: "RSD 2026-12-01: 40%–80%",
    };
    expect(exportSummaryLines("fszd", data)).toEqual([
      "12 notes in scope",
      "Adds note types, decks, scheduling, history, and referenced media.",
      "Also filters by RSD 2026-12-01: 40%–80%.",
    ]);
  });

  it("returns null for an incomplete scope", () => {
    const empty = {
      kind: "deck" as const,
      deckId: "",
      search: "  ",
      savedSearchQuery: null,
      browseNoteIds: [],
      noteList: " ",
    };
    expect(resolveExportScope(empty)).toBeNull();
    expect(resolveExportScope({ ...empty, kind: "search" })).toBeNull();
    expect(resolveExportScope({ ...empty, kind: "saved_search" })).toBeNull();
    expect(
      resolveExportScope({ ...empty, kind: "browser_selection" }),
    ).toBeNull();
    expect(resolveExportScope({ ...empty, kind: "notes" })).toBeNull();
  });

  it("builds a readable filename base", () => {
    expect(
      exportScopeLabel({ kind: "deck", deckLabel: "Medicine::Cardiology" }),
    ).toBe("Medicine::Cardiology");
    expect(exportScopeLabel({ kind: "notes" })).toBe("note-list");
    expect(
      exportScopeLabel({ kind: "saved_search", savedSearchName: "Exam" }),
    ).toBe("Exam");
  });
});

describe("table export requests", () => {
  const scope = {
    kind: "deck" as const,
    deck_id: "deck-a",
    include_subdecks: true,
  };

  it("forces the note-type column for mixed types", () => {
    const options = defaultExportOptions();
    const body = buildNotesTableRequest(
      { ...options, noteType: "", includeNoteType: false },
      scope,
    );
    expect(body.scope).toEqual(scope);
    expect(body.note_type).toBeNull();
    expect(body.include_note_type).toBe(true);
    expect(body.delimiter).toBe("\t");
  });

  it("keeps the choice for one note type and passes every column", () => {
    const options = {
      ...defaultExportOptions("|"),
      noteType: "basic",
      includeNoteType: true,
      includeDeck: true,
      includeTags: false,
      includeGuid: false,
      includeImportance: true,
      includeRetention: true,
      html: false,
    };
    const body = buildNotesTableRequest(options, scope);
    expect(body.note_type).toBe("basic");
    expect(body.include_note_type).toBe(true);
    expect(body.include_deck).toBe(true);
    expect(body.include_tags).toBe(false);
    expect(body.include_guid).toBe(false);
    expect(body.include_importance).toBe(true);
    expect(body.include_retention).toBe(true);
    expect(body.html).toBe(false);
    expect(body.delimiter).toBe("|");
  });

  it("builds a cards table with only the render options", () => {
    expect(
      buildCardsTableRequest({ delimiter: "|", html: false }, scope),
    ).toEqual({ scope, delimiter: "|", html: false });
  });
});

describe("UWorld export gate", () => {
  const noteTypes = [
    { name: "Basic", kind: "basic" },
    { name: "UWorld Step 1", kind: "multiple_choice" },
  ];

  it("requires a one-type Multiple Choice scope", () => {
    expect(fszcAvailability(null, noteTypes).available).toBe(false);
    expect(
      fszcAvailability({ records: 0, note_type: "UWorld Step 1" }, noteTypes)
        .available,
    ).toBe(false);
    expect(
      fszcAvailability({ records: 4, note_type: null }, noteTypes).available,
    ).toBe(false);
    expect(
      fszcAvailability({ records: 4, note_type: "Basic" }, noteTypes).available,
    ).toBe(false);
    expect(
      fszcAvailability(
        { records: 4, note_type: "UWorld Step 1" },
        noteTypes,
      ),
    ).toEqual({ available: true, reason: null });
  });

  it("blocks the export with an actionable reason", () => {
    const options = defaultExportOptions();
    const base = {
      format: "fszc" as const,
      scope: { kind: "deck" as const, deck_id: "deck-a", include_subdecks: true },
      scopeKind: "deck" as const,
      noteTypes,
    };
    expect(
      exportBlockingReason({
        ...base,
        options: { ...options, qbankId: "uworld_step1", year: "2026" },
        fszc: { records: 4, note_type: "UWorld Step 1" },
      }),
    ).toBeNull();
    expect(
      exportBlockingReason({
        ...base,
        options: { ...options, qbankId: "", year: "2026" },
        fszc: { records: 4, note_type: "UWorld Step 1" },
      }),
    ).toContain("qbank id");
    expect(
      exportBlockingReason({
        ...base,
        options: { ...options, qbankId: "uworld_step1", year: "26" },
        fszc: { records: 4, note_type: "UWorld Step 1" },
      }),
    ).toContain("four digits");
    expect(
      exportBlockingReason({
        ...base,
        options: { ...options, qbankId: "uworld_step1", year: "2026" },
        fszc: { records: 4, note_type: null },
      }),
    ).toContain("one note type");
    expect(
      exportBlockingReason({
        ...base,
        options: { ...options, qbankId: "uworld_step1", year: "2026" },
        fszc: { records: 4, note_type: "Basic" },
      }),
    ).toContain("Multiple Choice");
  });

  it("blocks archive formats when the scope is incomplete or wrong", () => {
    const options = defaultExportOptions();
    expect(
      exportBlockingReason({
        format: "fszd",
        scope: null,
        scopeKind: "deck",
        options,
        fszc: null,
        noteTypes: [],
      }),
    ).toBe("Choose a deck to export.");
    expect(
      exportBlockingReason({
        format: "fszd",
        scope: { kind: "collection" },
        scopeKind: "deck",
        options,
        fszc: null,
        noteTypes: [],
      }),
    ).toContain("deck archive");
  });
});

describe("export filenames", () => {
  const base = {
    scopeLabel: "Medicine::Cardiology",
    mode: "full" as const,
    qbankId: "uworld_step1",
    year: "2026",
    delimiter: "\t",
    now: TODAY,
  };

  it("uses readable scope names and YYYYMMDD", () => {
    expect(exportFileName({ ...base, format: "fsz" })).toBe(
      "fsrs-cards-collection-20261119.fsz",
    );
    expect(exportFileName({ ...base, format: "fsz", mode: "fresh" })).toBe(
      "fsrs-cards-fresh-20261119.fsz",
    );
    expect(exportFileName({ ...base, format: "fszd" })).toBe(
      "Medicine-Cardiology-20261119.fszd",
    );
    expect(exportFileName({ ...base, format: "notes" })).toBe(
      "Medicine-Cardiology-notes-20261119.tsv",
    );
    expect(
      exportFileName({ ...base, format: "cards", delimiter: "|" }),
    ).toBe("Medicine-Cardiology-cards-20261119.txt");
    expect(exportFileName({ ...base, format: "fszc" })).toBe(
      "uworld_step1_2026_20261119.fszc",
    );
  });

  it("reads the server filename when present", () => {
    expect(
      filenameFromDisposition(
        'attachment; filename="fsrs-cards-deck-20261119.fszd"',
        "fallback.fszd",
      ),
    ).toBe("fsrs-cards-deck-20261119.fszd");
    expect(filenameFromDisposition(null, "fallback.fsz")).toBe("fallback.fsz");
  });
});

describe("summary lines", () => {
  const empty: ExportSummaryData = {
    fsz: null,
    deckNotes: null,
    notes: null,
    cards: null,
    fszc: null,
    mode: "full",
  };

  it("describes each format", () => {
    expect(
      exportSummaryLines("fsz", {
        ...empty,
        fsz: {
          notes: 1200,
          cards: 1500,
          review_logs: 9000,
          media: 3,
          media_bytes: 2048,
        },
      }),
    ).toEqual([
      "1,200 notes · 1,500 cards",
      "9,000 review logs",
      "3 media (2.0 KB)",
    ]);
    expect(
      exportSummaryLines("fsz", {
        ...empty,
        mode: "fresh",
        fsz: {
          notes: 1,
          cards: 1,
          review_logs: 10,
          media: 0,
          media_bytes: 0,
        },
      })[1],
    ).toBe("No review history");
    expect(exportSummaryLines("fszd", { ...empty, deckNotes: 42 })[0]).toBe(
      "42 notes in scope",
    );
    expect(
      exportSummaryLines("notes", {
        ...empty,
        notes: { rows: 12, columns: 7 },
      }),
    ).toContain("12 notes");
    expect(
      exportSummaryLines("cards", {
        ...empty,
        cards: { rows: 18, columns: 2 },
      }),
    ).toContain("18 rows");
    expect(
      exportSummaryLines("fszc", {
        ...empty,
        fszc: { records: 9, note_type: "UWorld Step 1", media_count: 2 },
      }),
    ).toEqual(["9 records", "UWorld Step 1", "2 referenced media"]);
    expect(
      exportSummaryLines("fszc", {
        ...empty,
        fszc: { records: 9, note_type: null, media_count: 0 },
      })[1],
    ).toBe("Mixed note types");
  });

  it("formats counts and bytes", () => {
    expect(formatCount(1500)).toBe("1,500");
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
  });
});

describe("export intents", () => {
  it("maps the pre-redesign json and csv intents", () => {
    expect(
      exportStateFromIntent({
        format: "json",
        scopeKind: "collection",
      }),
    ).toEqual({ format: "fsz", scopeKind: "collection", deckId: undefined });
    expect(
      exportStateFromIntent({
        format: "json",
        scopeKind: "deck_subtrees",
        deckId: "deck-a",
      }),
    ).toEqual({
      format: "fszd",
      scopeKind: "deck_subtrees",
      deckId: "deck-a",
    });
    expect(
      exportStateFromIntent({ format: "csv", sourceKind: "notes" }),
    ).toEqual({ format: "notes", scopeKind: "notes" });
  });

  it("maps the unified scope intent and clamps unsupported kinds", () => {
    expect(
      exportStateFromIntent({
        format: "notes",
        scope: { kind: "deck", deck_id: "deck-a", include_subdecks: true },
      }),
    ).toEqual({
      format: "notes",
      scopeKind: "deck_subtrees",
      deckId: "deck-a",
      mode: undefined,
    });
    expect(
      exportStateFromIntent({
        format: "fsz",
        scope: { kind: "search", query: "tag:x" },
        mode: "fresh",
      }),
    ).toEqual({
      format: "fsz",
      scopeKind: "collection",
      search: "tag:x",
      mode: "fresh",
    });
    expect(
      exportStateFromIntent({
        format: "fszc",
        scope: { kind: "notes", note_ids: ["note-a"] },
      }),
    ).toEqual({
      format: "fszc",
      scopeKind: "browser_selection",
      noteIds: ["note-a"],
      mode: undefined,
    });
  });
});
