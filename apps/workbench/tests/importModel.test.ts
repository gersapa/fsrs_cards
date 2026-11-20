import type {
  CsvInspectOut,
  FileInspectOut,
  FszcInspectOut,
  FszInspectOut,
  NoteTypeOut,
} from "@fsrs-cards/api-client";
import { describe, expect, it } from "vitest";

import {
  archiveHasPresets,
  archiveOptionVisibility,
  buildArchiveOptions,
  buildCsvImport,
  buildFszcOptions,
  buildPreflightLines,
  csvHtmlDetected,
  csvTypePreview,
  detectImport,
  extensionMismatch,
  fieldLabelsFor,
  firstRowLooksLikeHeader,
  importBlockingReason,
  MAX_PREVIEW_TYPES,
  notesPreview,
  resolveHtmlOption,
  retentionProblem,
  setPartProblem,
  suggestCsvMapping,
  uworldHasSourceField,
  uworldTypeChoices,
  type ImportGateInput,
} from "../src/panels/transfer/import/importModel";
import type { ColumnMapping } from "../src/panels/transfer/importMapping";

const columns: CsvInspectOut["columns"] = [
  { index: 0, label: "Front", non_empty: 2, samples: ["Q"] },
  { index: 1, label: "Back", non_empty: 2, samples: ["A"] },
  { index: 2, label: "Tags", non_empty: 1, samples: ["t"] },
];

function csvInspection(
  overrides: Partial<CsvInspectOut> = {},
): CsvInspectOut {
  return {
    format: "csv",
    delimiter: ",",
    delimiter_guessed: true,
    has_header: true,
    column_count: columns.length,
    data_row_count: 2,
    blank_row_count: 0,
    columns,
    preview: [
      ["Q1", "<b>A1</b>", "one; two"],
      ["Q2", "A2", "three"],
    ],
    warnings: [],
    ...overrides,
  };
}

function fszInspection(
  overrides: Partial<FszInspectOut> = {},
): FszInspectOut {
  return {
    format: "fszd",
    format_version: 1,
    schema_version: 45,
    exported_at: "2026-11-19T00:00:00Z",
    mode: "full",
    kind: "deck",
    scope: null,
    counts: { notes: 3, cards: 4, note_types: 1, review_logs: 5 },
    media_included: true,
    media_count: 2,
    media_bytes: 2048,
    container_size: 4096,
    can_restore: true,
    sections: [
      { name: "presets", part: 1, parts: 1, records: 1, bytes: 10 },
    ],
    notes_preview: [
      {
        first_field: "Q1",
        deck: "Deck",
        note_type: "basic",
        tags: ["t"],
      },
    ],
    warnings: [],
    set: null,
    ...overrides,
  };
}

function fszcInspection(
  overrides: Partial<FszcInspectOut> = {},
): FszcInspectOut {
  return {
    format: "fszc",
    format_version: 2,
    container_size: 100,
    record_count: 4,
    media_count: 1,
    media_bytes: 1000,
    note_type_hint: "Uworld Qbank",
    note_type_name: "Uworld Qbank",
    note_type_fields: ["question_id", "front", "source"],
    matched_note_type_key: "uworld",
    field_names: ["question_id", "front"],
    note_types: [
      {
        key: "uworld",
        name: "Uworld Qbank",
        is_builtin: false,
        fields: ["question_id", "front", "source"],
        matches_hint: true,
      },
    ],
    qbank_id: "uworld_step1",
    year: "2026",
    deck_path: "UWorld::2026",
    source: "UWorld Step 1",
    records_without_source: 0,
    samples: [],
    warnings: [],
    errors: [],
    set: null,
    ...overrides,
  };
}

const sampleFields = [
  { name: "front" },
  { name: "back" },
] as unknown as NoteTypeOut["fields"];

const noteTypes = [
  {
    key: "basic",
    name: "Basic",
    kind: "basic",
    fields: sampleFields,
  },
  {
    key: "uworld",
    name: "Uworld Qbank",
    kind: "multiple_choice",
    fields: [
      { name: "question_id" },
      { name: "front" },
      { name: "source" },
    ],
  },
] as unknown as NoteTypeOut[];

const mapping: ColumnMapping = {
  fieldColumns: [2, 3],
  notetypeColumn: 0,
  deckColumn: 1,
  guidColumn: 5,
  tagsColumn: 4,
  priorityColumn: 6,
  retentionColumn: 7,
};

describe("import detection", () => {
  it("detects each supported file family", () => {
    expect(detectImport(csvInspection()).kind).toBe("csv");
    expect(detectImport(fszInspection()).kind).toBe("archive");
    expect(detectImport(fszInspection()).archiveFormat).toBe("fszd");
    expect(detectImport(fszcInspection()).kind).toBe("fszc");
  });

  it("rejects Library JSON and no file", () => {
    const library = {
      format: "library-json",
      can_restore: true,
      card_count: 1,
      deck_count: 1,
      format_version: 2,
      note_count: 1,
      note_type_count: 1,
      notes_preview: [],
      review_log_count: 0,
      schema_version: 45,
    } as unknown as FileInspectOut;
    expect(detectImport(null).supported).toBe(false);
    expect(detectImport(library).supported).toBe(false);
    expect(detectImport(library).reason).toContain("API-only");
  });

  it("treats the extension as a hint", () => {
    expect(extensionMismatch("notes.csv", csvInspection())).toBe(false);
    expect(extensionMismatch("notes.txt", csvInspection())).toBe(false);
    expect(extensionMismatch("notes.fszc", csvInspection())).toBe(true);
    expect(extensionMismatch("archive.fszd", fszInspection())).toBe(false);
    expect(extensionMismatch("archive-no-extension", fszInspection())).toBe(
      true,
    );
    expect(extensionMismatch("uworld.fszc", fszcInspection())).toBe(false);
  });

  it("detects split sets and requires part01", () => {
    const set = {
      set_id: "set-1",
      archive_name: "Cardiology",
      part: 1,
      part_count: 2,
      parts: [
        {
          name: "Cardiology.part01.fszd",
          size: 10,
          sha256: "a".repeat(64),
          notes: 1,
          cards: 1,
          media_count: 0,
          media_bytes: 0,
        },
        {
          name: "Cardiology.part02.fszd",
          size: 10,
          sha256: "b".repeat(64),
          notes: 1,
          cards: 1,
          media_count: 0,
          media_bytes: 0,
        },
      ],
    };
    expect(setPartProblem(fszInspection({ set }))).toBeNull();
    expect(
      setPartProblem(fszInspection({ set: { ...set, part: 2 } })),
    ).toContain("part01");
    expect(
      setPartProblem(fszInspection({ set: { ...set, parts: [] } })),
    ).toContain("parts table");
    const fszSet = fszInspection({
      format: "fsz",
      kind: "collection",
      set,
    });
    expect(setPartProblem(fszSet)).toContain("deck archives");
  });
});

describe("csvTypePreview", () => {
  it("uses the real field names when every row has one type", () => {
    const preview = csvTypePreview(
      csvInspection({
        preview: [["Basic", "question", "answer"]],
        data_row_count: 3,
        profiles: [
          {
            column: 0,
            values: [
              {
                value: "Basic",
                count: 3,
                samples: [["Basic", "question", "answer"]],
              },
            ],
            total: 1,
            truncated: false,
            blank_count: 0,
          },
        ],
      }),
      noteTypes,
      "basic",
      0,
    );
    expect(preview.mixed).toBe(false);
    expect(preview.fieldLabels).toEqual(["front", "back"]);
    expect(preview.groups).toHaveLength(1);
    expect(preview.groups[0]?.label).toBe("Basic");
  });

  it("groups rows by type and shares the ten-row budget", () => {
    const basicRows = Array.from({ length: 5 }, (_, index) => [
      "Basic",
      `q${index}`,
      `a${index}`,
    ]);
    const uworldRows = Array.from({ length: 5 }, (_, index) => [
      "Uworld Qbank",
      `u${index}`,
      `s${index}`,
    ]);
    const preview = csvTypePreview(
      csvInspection({
        preview: [...basicRows, ...uworldRows],
        profiles: [
          {
            column: 0,
            values: [
              { value: "Basic", count: 5, samples: basicRows },
              { value: "Uworld Qbank", count: 5, samples: uworldRows },
            ],
            total: 2,
            truncated: false,
            blank_count: 0,
          },
        ],
      }),
      noteTypes,
      "basic",
      0,
    );
    expect(preview.mixed).toBe(true);
    expect(preview.groups).toHaveLength(2);
    expect(preview.groups.map((group) => group.rows.length)).toEqual([5, 5]);
    expect(preview.fieldLabels).toEqual(["Field 1", "Field 2", "Field 3"]);
  });

  it("caps the preview at thirty types and reports truncation", () => {
    const values = Array.from({ length: 31 }, (_, index) => ({
      value: `type${index}`,
      count: 1,
      samples: [[`type${index}`, "q", "a"]],
    }));
    const preview = csvTypePreview(
      csvInspection({
        preview: [["type0", "q", "a"]],
        profiles: [
          {
            column: 0,
            values,
            total: 31,
            truncated: true,
            blank_count: 0,
          },
        ],
      }),
      noteTypes,
      "basic",
      0,
    );
    expect(preview.groups).toHaveLength(MAX_PREVIEW_TYPES);
    expect(preview.totalTypes).toBe(31);
    expect(preview.truncated).toBe(true);
  });

  it("treats an all-blank note-type column as the selected type", () => {
    const preview = csvTypePreview(
      csvInspection({
        preview: [["", "q1", "a1"]],
        profiles: [
          {
            column: 0,
            values: [],
            total: 0,
            truncated: false,
            blank_count: 3,
          },
        ],
      }),
      noteTypes,
      "basic",
      0,
    );
    expect(preview.mixed).toBe(false);
    expect(preview.fieldLabels).toEqual(["front", "back"]);
    expect(preview.groups).toHaveLength(1);
    expect(preview.groups[0]?.count).toBe(3);
  });

  it("resolves an earlier imported copy by its original name", () => {
    const wideFields = [
      "front",
      "stem_media",
      ...Array.from({ length: 12 }, (_, index) => `choice_${index + 1}`),
      "correct",
      "explanation",
      "explanation_media",
      "source",
      "question_id",
      "user_notes",
      "agent_notes",
    ];
    const imported = {
      key: "uworld_imported",
      name: "Uworld Qbank (imported)",
      kind: "multiple_choice",
      fields: wideFields.map((name) => ({ name })),
    } as unknown as NoteTypeOut;
    const preview = csvTypePreview(
      csvInspection({
        preview: [["Uworld Qbank", "q", "a"]],
        profiles: [
          {
            column: 0,
            values: [
              {
                value: "Uworld Qbank",
                count: 1,
                samples: [["Uworld Qbank", "q", "a"]],
              },
            ],
            total: 1,
            truncated: false,
            blank_count: 0,
          },
        ],
      }),
      [noteTypes[0]!, imported],
      "basic",
      0,
    );
    expect(preview.mixed).toBe(false);
    expect(preview.fieldLabels).toHaveLength(21);
    expect(preview.fieldLabels[0]).toBe("front");
  });

  it("resolves the base of an old generated key", () => {
    const preview = csvTypePreview(
      csvInspection({
        preview: [["basic_7c4b5651", "q", "a"]],
        profiles: [
          {
            column: 0,
            values: [
              {
                value: "basic_7c4b5651",
                count: 1,
                samples: [["basic_7c4b5651", "q", "a"]],
              },
            ],
            total: 1,
            truncated: false,
            blank_count: 0,
          },
        ],
      }),
      [noteTypes[0]!],
      "basic",
      0,
    );
    expect(preview.mixed).toBe(false);
    expect(preview.fieldLabels).toEqual(["front", "back"]);
  });

  it("merges blank cells into the selected note type", () => {
    const preview = csvTypePreview(
      csvInspection({
        preview: [["", "q1", "a1"]],
        profiles: [
          {
            column: 0,
            values: [
              {
                value: "Basic",
                count: 2,
                samples: [["Basic", "q2", "a2"]],
              },
            ],
            total: 1,
            truncated: false,
            blank_count: 1,
          },
        ],
      }),
      noteTypes,
      "basic",
      0,
    );
    expect(preview.mixed).toBe(false);
    expect(preview.groups).toHaveLength(1);
    expect(preview.groups[0]?.count).toBe(3);
    expect(preview.groups[0]?.rows).toHaveLength(1);
  });
});

describe("preflight and preview", () => {
  it("builds compact preflight lines per format", () => {
    const csvLines = buildPreflightLines(csvInspection({ blank_row_count: 1 }));
    expect(csvLines.map((line) => line.label)).toContain("Shape");
    expect(csvLines.map((line) => line.label)).toContain("Blank rows");
    const archiveLines = buildPreflightLines(fszInspection());
    expect(archiveLines[0]?.value).toContain("3 notes");
    expect(archiveLines[1]?.value).toContain("2 items");
    const containerLines = buildPreflightLines(fszcInspection());
    expect(containerLines[1]?.value).toContain("uworld_step1");
    expect(containerLines[2]?.value).toContain("Uworld Qbank");
  });

  it("detects HTML and resolves the editable toggle", () => {
    expect(csvHtmlDetected(csvInspection())).toBe(true);
    expect(
      csvHtmlDetected(
        csvInspection({ preview: [["plain", "text"]] }),
      ),
    ).toBe(false);
    expect(resolveHtmlOption("auto")).toBeNull();
    expect(resolveHtmlOption("on")).toBe(true);
    expect(resolveHtmlOption("off")).toBe(false);
  });

  it("reads archive samples and preset information", () => {
    const inspection = fszInspection();
    expect(archiveHasPresets(inspection)).toBe(true);
    expect(notesPreview(inspection)).toHaveLength(1);
    expect(
      archiveHasPresets(
        fszInspection({ sections: [] }),
      ),
    ).toBe(false);
  });

  it("validates retention formats and ranges", () => {
    expect(retentionProblem("")).toBeNull();
    expect(retentionProblem("90")).toBeNull();
    expect(retentionProblem("90%")).toBeNull();
    expect(retentionProblem("0.90")).toBeNull();
    expect(retentionProblem("abc")).toContain("90");
    expect(retentionProblem("70%")).toContain("between");
    expect(retentionProblem("120")).toContain("between");
  });
});

describe("CSV mapping and options", () => {
  it("builds a shared positional mapping for a single type", () => {
    const suggestion = suggestCsvMapping(
      csvInspection(),
      noteTypes,
      "basic",
    );
    expect(suggestion.mixed).toBe(false);
    expect(suggestion.fieldLabels).toEqual(["front", "back"]);
    expect(suggestion.mapping.fieldColumns).toEqual([0, 1]);
    expect(suggestion.mapping.tagsColumn).toBe(2);
  });

  it("switches to Field N labels when a note-type column exists", () => {
    const inspection = csvInspection({
      columns: [
        { index: 0, label: "Note Type", non_empty: 2, samples: ["Basic"] },
        { index: 1, label: "Front", non_empty: 2, samples: ["Q"] },
        { index: 2, label: "Back", non_empty: 2, samples: ["A"] },
      ],
      column_count: 3,
    });
    const suggestion = suggestCsvMapping(inspection, noteTypes, "basic");
    expect(suggestion.mixed).toBe(true);
    expect(suggestion.fieldLabels).toEqual([
      "Field 1",
      "Field 2",
      "Field 3",
    ]);
    expect(suggestion.mapping.notetypeColumn).toBe(0);
    expect(suggestion.mapping.fieldColumns).toEqual([1, 2, null]);
  });

  it("builds the import body with header, separator, priority, retention", () => {
    const body = buildCsvImport("Q,A\n", mapping, {
      defaultNoteType: "basic",
      deckId: "deck-1",
      createMissingDecks: false,
      firstRowHeader: false,
      delimiter: "\t",
      tagSeparator: "whitespace",
      html: null,
      existingNotes: "duplicate",
      matchScope: "notetype_and_deck",
      tagAll: "one; two",
      tagUpdated: "updated",
      defaultPriority: 4,
      defaultRetention: "90%",
    });
    expect(body.first_row_header).toBe(false);
    expect(body.has_header).toBe(false);
    expect(body.tag_separator).toBe("whitespace");
    expect(body.existing_notes).toBe("duplicate");
    expect(body.match_scope).toBe("notetype_and_deck");
    expect(body.notetype_column).toBe(0);
    expect(body.deck_column).toBe(1);
    expect(body.field_columns).toEqual([2, 3]);
    expect(body.tag_all).toEqual(["one", "two"]);
    expect(body.default_priority).toBe(4);
    expect(body.default_retention).toBe(0.9);
    expect(body.single_transaction).toBe(true);
  });

  it("passes Preserve through the CSV contract", () => {
    const body = buildCsvImport("Q,A\n", mapping, {
      defaultNoteType: "basic",
      deckId: "deck-1",
      createMissingDecks: true,
      firstRowHeader: true,
      delimiter: null,
      tagSeparator: "semicolon",
      html: true,
      existingNotes: "preserve",
      matchScope: "notetype",
      tagAll: "",
      tagUpdated: "",
      defaultPriority: 3,
      defaultRetention: "",
    });
    expect(body.existing_notes).toBe("preserve");
    expect(body.html).toBe(true);
  });
});

describe("archive and UWorld options", () => {
  it("applies merge update conditions and preserve mapping", () => {
    const options = buildArchiveOptions({
      mode: "merge",
      includeLearningProgress: true,
      notesUpdate: "always",
      noteTypesUpdate: "never",
      existingNotes: "preserve",
      matchScope: "notetype",
      tagAll: "a",
      tagUpdated: "",
    });
    expect(options.mode).toBe("merge");
    expect(options.existing_notes).toBe("ignore");
    expect(options.notes_update).toBe("always");
    expect(options.note_types_update).toBe("never");
  });

  it("shows learning progress only while Restore is possible", () => {
    expect(archiveOptionVisibility("restore", true)).toMatchObject({
      showLearningProgress: true,
      showMergeConditions: false,
      restoreDisabled: false,
    });
    expect(archiveOptionVisibility("auto", true)).toMatchObject({
      showLearningProgress: true,
      showMergeConditions: true,
    });
    expect(archiveOptionVisibility("auto", false)).toMatchObject({
      showLearningProgress: false,
      showMergeConditions: true,
      restoreDisabled: true,
    });
  });

  it("offers the embedded type by default and the existing types", () => {
    const choices = uworldTypeChoices(fszcInspection());
    expect(choices[0]?.value).toBe("embedded");
    expect(choices[0]?.label).toContain("Uworld Qbank");
    expect(choices[1]?.value).toBe("uworld");
    expect(choices[1]?.label).toContain("suggested");
    expect(uworldTypeChoices(csvInspection())).toEqual([]);
  });

  it("detects the source field for embedded and existing types", () => {
    const inspection = fszcInspection();
    expect(uworldHasSourceField(inspection, "", noteTypes)).toBe(true);
    expect(uworldHasSourceField(inspection, "uworld", noteTypes)).toBe(true);
    expect(uworldHasSourceField(inspection, "basic", noteTypes)).toBe(false);
  });

  it("builds embedded and existing container options", () => {
    const embedded = buildFszcOptions({
      noteTypeMode: "embedded",
      noteTypeKey: "",
      deckId: "deck-1",
      deckPath: "UWorld::2026",
      existingNotes: "preserve",
      matchScope: "notetype",
      tagAll: "qbank; imported",
      defaultPriority: 3,
      defaultRetention: "90",
      source: "UWorld Step 1",
      replaceExistingSource: true,
      hasSourceField: true,
    });
    expect(embedded.note_type).toBe("");
    expect(embedded.existing_notes).toBe("ignore");
    expect(embedded.deck_path).toBe("UWorld::2026");
    expect(embedded.default_retention).toBe(0.9);
    expect(embedded.source).toBe("UWorld Step 1");
    expect(embedded.replace_existing_source).toBe(true);

    const existing = buildFszcOptions({
      noteTypeMode: "existing",
      noteTypeKey: "uworld",
      deckId: "deck-1",
      deckPath: "",
      existingNotes: "update",
      matchScope: "notetype",
      tagAll: "",
      defaultPriority: 3,
      defaultRetention: "",
      source: "ignored",
      replaceExistingSource: true,
      hasSourceField: false,
    });
    expect(existing.note_type).toBe("uworld");
    expect(existing.deck_path).toBeNull();
    expect(existing.source).toBeNull();
    expect(existing.replace_existing_source).toBe(false);
  });

  it("computes field labels for mixed types", () => {
    expect(fieldLabelsFor(noteTypes, "basic", false)).toEqual([
      "front",
      "back",
    ]);
    expect(fieldLabelsFor(noteTypes, "basic", true)).toEqual([
      "Field 1",
      "Field 2",
      "Field 3",
    ]);
  });
});

describe("import gate", () => {
  const base: ImportGateInput = {
    inspecting: false,
    inspection: csvInspection(),
    detection: detectImport(csvInspection()),
    mismatch: false,
    mismatchConfirmed: false,
    csv: {
      deckId: "deck-1",
      defaultNoteType: "basic",
      mapping: {
        fieldColumns: [0, 1],
        notetypeColumn: null,
        deckColumn: null,
        guidColumn: null,
        tagsColumn: null,
        priorityColumn: null,
        retentionColumn: null,
      },
      columnCount: 3,
      defaultRetention: "",
    },
    archive: null,
    fszc: null,
  };

  it("allows a ready generic CSV import", () => {
    expect(importBlockingReason(base)).toBeNull();
  });

  it("blocks while reading and before a file", () => {
    expect(importBlockingReason({ ...base, inspecting: true })).toContain(
      "Reading",
    );
    expect(
      importBlockingReason({
        ...base,
        inspection: null,
        detection: detectImport(null),
        csv: null,
      }),
    ).toContain("Choose a file");
  });

  it("requires an extension-mismatch confirmation", () => {
    expect(
      importBlockingReason({
        ...base,
        mismatch: true,
        mismatchConfirmed: false,
      }),
    ).toContain("mismatch");
    expect(
      importBlockingReason({
        ...base,
        mismatch: true,
        mismatchConfirmed: true,
      }),
    ).toBeNull();
  });

  it("blocks restore when the library is not empty", () => {
    const archive = fszInspection();
    expect(
      importBlockingReason({
        ...base,
        inspection: archive,
        detection: detectImport(archive),
        csv: null,
        archive: { mode: "restore", canRestore: false },
      }),
    ).toContain("empty");
  });

  it("requires an existing type and a destination for UWorld", () => {
    const container = fszcInspection();
    const gate = {
      ...base,
      inspection: container,
      detection: detectImport(container),
      csv: null,
      fszc: {
        noteTypeMode: "existing" as const,
        noteTypeKey: "",
        deckId: "deck-1",
        deckPath: "",
      },
    };
    expect(importBlockingReason(gate)).toContain("Multiple Choice");
    expect(
      importBlockingReason({
        ...gate,
        fszc: {
          noteTypeMode: "embedded",
          noteTypeKey: "",
          deckId: "",
          deckPath: "",
        },
      }),
    ).toContain("destination deck");
  });
});

describe("first-row header detection", () => {
  const fields = ["front", "back", "tags", "priority"];

  it("treats a leading blank line and a Q&A row as data", () => {
    expect(
      firstRowLooksLikeHeader(
        "\r\nWhat is the basic structural and functional unit of life?\tThe cell.\r\nWhich organelle produces most ATP?\tThe mitochondrion.\r\n",
        fields,
      ),
    ).toBe(false);
  });

  it("recognizes common column names and special columns", () => {
    expect(firstRowLooksLikeHeader("front\tback\tnote_type", fields)).toBe(
      true,
    );
    expect(firstRowLooksLikeHeader("Question,Answer", fields)).toBe(true);
    expect(
      firstRowLooksLikeHeader("Field 1\tField 2\tnote_type\ttags", fields),
    ).toBe(true);
  });

  it("skips comment header lines before judging the first row", () => {
    expect(
      firstRowLooksLikeHeader(
        "#separator:Tab\n#html:true\nfront\tback\nQ\tA\n",
        fields,
      ),
    ).toBe(true);
  });

  it("treats a single-column question row as data", () => {
    expect(firstRowLooksLikeHeader("What is osmosis?", fields)).toBe(false);
    expect(firstRowLooksLikeHeader("front", fields)).toBe(true);
  });
});
