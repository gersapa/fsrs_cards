import type {
  CsvImport,
  CsvInspectOut,
  FileInspectOut,
  FszcImportOptions,
  FszImportOptions,
  NoteTypeOut,
  SplitSet,
} from "@fsrs-cards/api-client";

import {
  mappingIsReady,
  parseRetention,
  splitTags,
  suggestedPositionalMapping,
  type ColumnMapping,
} from "../importMapping";

export const MAX_DISPLAY_COLUMNS = 200;

export type ExistingNotes = "update" | "preserve" | "duplicate";
export type MatchScope = "notetype" | "notetype_and_deck";
export type TagSeparator = "semicolon" | "whitespace";
export type HtmlMode = "auto" | "on" | "off";
export type ArchiveMode = "auto" | "restore" | "merge";
export type UpdateCondition = "newer" | "always" | "never";
export type UworldTypeMode = "embedded" | "existing";

export interface DetectedImport {
  kind: "csv" | "archive" | "fszc" | "unsupported";
  /** The archive subtype when kind is "archive". */
  archiveFormat?: "fsz" | "fszd";
  label: string;
  supported: boolean;
  reason: string | null;
  isSet: boolean;
}

const SUPPORTED_EXTENSIONS: Record<string, readonly string[]> = {
  csv: [".csv", ".tsv", ".txt"],
  fsz: [".fsz"],
  fszd: [".fszd"],
  fszc: [".fszc"],
  "library-json": [".json"],
};

const HEADER_LABELS = new Set([
  "front",
  "back",
  "text",
  "back extra",
  "extra",
  "notes",
  "question",
  "answer",
  "prompt",
  "response",
  "term",
  "definition",
  "word",
  "meaning",
  "sentence",
  "translation",
  "source",
  "explanation",
  "correct",
  "question id",
  "question_id",
  "note type",
  "notetype",
  "note_type",
  "type",
  "type name",
  "deck",
  "deck path",
  "deck_name",
  "deck_path",
  "tags",
  "tag",
  "guid",
  "note_guid",
  "note guid",
  "priority",
  "retention",
  "q",
  "a",
]);

function normalizeHeaderCell(value: string): string {
  return value
    .trim()
    .replace(/^"(.*)"$/, "$1")
    .replace(/""/g, '"')
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function splitHeaderRow(line: string): {
  cells: string[];
  delimiter: string | null;
} {
  const delimiters = ["\t", ",", ";", "|", ":"];
  let delimiter: string | null = null;
  let best = 0;
  for (const candidate of delimiters) {
    const count = line.split(candidate).length - 1;
    if (count > best) {
      best = count;
      delimiter = candidate;
    }
  }
  return {
    cells: (delimiter === null ? [line] : line.split(delimiter)).map(
      normalizeHeaderCell,
    ),
    delimiter,
  };
}

function firstContentLine(text: string): string | null {
  return (
    text
      .split(/\r\n|\n|\r/)
      .find(
        (line) =>
          line.trim() !== "" && !line.trimStart().startsWith("#"),
      ) ?? null
  );
}

/**
 * Best-effort header detection for a text table. The first non-blank,
 * non-comment row is a header when at least half of its cells are known field
 * names or table labels. A blank first line and a question-like first row are
 * data, which is the common "paste Q&A" case.
 */
export function firstRowLooksLikeHeader(
  text: string,
  fieldNames: readonly string[],
): boolean {
  const first = firstContentLine(text);
  if (!first) {
    return false;
  }
  const { cells: rawCells } = splitHeaderRow(first);
  const cells = rawCells.filter(Boolean);
  if (cells.length === 0) {
    return false;
  }
  const known = new Set(fieldNames.map(normalizeHeaderCell));
  for (const label of HEADER_LABELS) {
    known.add(label);
  }
  const matches = cells.filter(
    (cell) => known.has(cell) || /^field \d+$/.test(cell),
  ).length;
  if (cells.length === 1) {
    return matches === 1;
  }
  return matches > 0 && matches >= Math.ceil(cells.length / 2);
}

/** The most frequent table delimiter on the first content line, if any. */
export function detectTextDelimiter(text: string): string | null {
  const first = firstContentLine(text);
  return first === null ? null : splitHeaderRow(first).delimiter;
}

export function formatLabel(inspection: FileInspectOut | null): string {  if (!inspection) {
    return "No file";
  }
  switch (inspection.format) {
    case "csv":
      return "CSV / TSV";
    case "fsz":
      return "Collection archive (.fsz)";
    case "fszd":
      return "Deck archive (.fszd)";
    case "fszc":
      return "UWorld container (.fszc)";
    case "library-json":
      return "Library JSON";
  }
}

export function detectImport(
  inspection: FileInspectOut | null,
): DetectedImport {
  if (!inspection) {
    return {
      kind: "unsupported",
      label: "No file",
      supported: false,
      reason: "Choose a file first.",
      isSet: false,
    };
  }
  const set =
    inspection.format === "fsz" ||
    inspection.format === "fszd" ||
    inspection.format === "fszc"
      ? inspection.set ?? null
      : null;
  switch (inspection.format) {
    case "csv":
      return {
        kind: "csv",
        label: formatLabel(inspection),
        supported: true,
        reason: null,
        isSet: false,
      };
    case "fsz":
    case "fszd":
      return {
        kind: "archive",
        archiveFormat: inspection.format,
        label: formatLabel(inspection),
        supported: true,
        reason: null,
        isSet: set !== null,
      };
    case "fszc":
      return {
        kind: "fszc",
        label: formatLabel(inspection),
        supported: true,
        reason: null,
        isSet: set !== null,
      };
    case "library-json":
      return {
        kind: "unsupported",
        label: formatLabel(inspection),
        supported: false,
        reason:
          "Library JSON is API-only. Choose a CSV, archive, or UWorld container.",
        isSet: false,
      };
  }
}

export function expectedExtensions(
  inspection: FileInspectOut | null,
): readonly string[] {
  if (!inspection) {
    return [];
  }
  return SUPPORTED_EXTENSIONS[inspection.format] ?? [];
}

/**
 * The extension is only a hint. A mismatch warns and requires confirmation;
 * the manifest or the parsed content always decides the format.
 */
export function extensionMismatch(
  filename: string,
  inspection: FileInspectOut | null,
): boolean {
  if (!inspection) {
    return false;
  }
  const dot = filename.lastIndexOf(".");
  const extension = dot >= 0 ? filename.slice(dot).toLowerCase() : "";
  const accepted = expectedExtensions(inspection);
  return accepted.length > 0 && !accepted.includes(extension);
}

export function splitSetOf(
  inspection: FileInspectOut | null,
): SplitSet | null {
  if (!inspection) {
    return null;
  }
  if (
    inspection.format === "fsz" ||
    inspection.format === "fszd" ||
    inspection.format === "fszc"
  ) {
    return inspection.set ?? null;
  }
  return null;
}

/**
 * A set is selected by its part01 parent. Other parts and a missing parts
 * table stop before import.
 */
export function setPartProblem(
  inspection: FileInspectOut | null,
): string | null {
  const set = splitSetOf(inspection);
  if (!set) {
    return null;
  }
  if (inspection?.format === "fsz") {
    return "Split sets are supported for deck archives (.fszd) and UWorld containers (.fszc).";
  }
  if (set.part !== 1) {
    return "Select part01 of the split set; the other parts are resolved automatically.";
  }
  if (!set.parts || set.parts.length === 0) {
    return "part01 does not contain the set's parts table.";
  }
  return null;
}

export function displayColumns(
  inspection: CsvInspectOut,
): CsvInspectOut["columns"] {
  return inspection.columns.slice(0, MAX_DISPLAY_COLUMNS);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  if (bytes < 1000) {
    return `${bytes} B`;
  }
  if (bytes < 1_000_000) {
    return `${(bytes / 1000).toFixed(1)} KB`;
  }
  if (bytes < 1_000_000_000) {
    return `${(bytes / 1_000_000).toFixed(1)} MB`;
  }
  return `${(bytes / 1_000_000_000).toFixed(2)} GB`;
}

export interface PreflightLine {
  label: string;
  value: string;
}

export function buildPreflightLines(
  inspection: FileInspectOut,
): PreflightLine[] {
  switch (inspection.format) {
    case "csv": {
      const lines: PreflightLine[] = [
        {
          label: "Shape",
          value: `${inspection.column_count} column${
            inspection.column_count === 1 ? "" : "s"
          } · ${inspection.data_row_count} row${
            inspection.data_row_count === 1 ? "" : "s"
          }`,
        },
        {
          label: "Separator",
          value: inspection.delimiter_guessed
            ? `${delimiterLabel(inspection.delimiter)} (guessed)`
            : delimiterLabel(inspection.delimiter),
        },
      ];
      if (inspection.blank_row_count > 0) {
        lines.push({
          label: "Blank rows",
          value: String(inspection.blank_row_count),
        });
      }
      return lines;
    }
    case "fsz":
    case "fszd": {
      const counts = inspection.counts ?? {};
      return [
        {
          label: "Contents",
          value: `${counts.notes ?? 0} notes · ${counts.cards ?? 0} cards · ${
            counts.note_types ?? 0
          } note types · ${counts.review_logs ?? 0} review logs`,
        },
        {
          label: "Media",
          value: `${inspection.media_count} item${
            inspection.media_count === 1 ? "" : "s"
          } (${formatBytes(inspection.media_bytes)})${
            inspection.media_included ? "" : ", bytes excluded"
          }`,
        },
        {
          label: "Archive",
          value: `${inspection.mode === "fresh" ? "Fresh copy" : "Full fidelity"} · schema ${inspection.schema_version}`,
        },
        {
          label: "Destination",
          value: inspection.can_restore
            ? "This library is empty, so Restore is available."
            : "This library already has content; use Merge.",
        },
      ];
    }
    case "fszc":
      return [
        {
          label: "Contents",
          value: `${inspection.record_count} record${
            inspection.record_count === 1 ? "" : "s"
          } · ${inspection.media_count} media item${
            inspection.media_count === 1 ? "" : "s"
          } (${formatBytes(inspection.media_bytes)})`,
        },
        {
          label: "Qbank",
          value: `${inspection.qbank_id || "—"} · year ${inspection.year || "—"}`,
        },
        {
          label: "Note type",
          value:
            inspection.note_type_name ||
            inspection.note_type_hint ||
            "Embedded type",
        },
      ];
    case "library-json":
      return [
        {
          label: "Contents",
          value: `${inspection.note_count} notes · ${inspection.card_count} cards`,
        },
      ];
  }
}

export function delimiterLabel(delimiter: string): string {
  switch (delimiter) {
    case ",":
      return "Comma";
    case "\t":
      return "Tab";
    case ";":
      return "Semicolon";
    case "|":
      return "Pipe";
    case ":":
      return "Colon";
    case " ":
      return "Space";
    default:
      return delimiter || "Guessed";
  }
}

export function archiveHasPresets(
  inspection: FileInspectOut | null,
): boolean {
  if (
    !inspection ||
    (inspection.format !== "fsz" && inspection.format !== "fszd")
  ) {
    return false;
  }
  return (inspection.sections ?? []).some(
    (section) => section.name === "presets",
  );
}

export function notesPreview(
  inspection: FileInspectOut | null,
): { firstField: string; deck: string | null; noteType: string | null }[] {
  if (
    !inspection ||
    (inspection.format !== "fsz" &&
      inspection.format !== "fszd" &&
      inspection.format !== "library-json")
  ) {
    return [];
  }
  return (inspection.notes_preview ?? []).slice(0, 5).map((note) => ({
    firstField: note.first_field,
    deck: note.deck ?? null,
    noteType: note.note_type ?? null,
  }));
}

export function csvHtmlDetected(inspection: CsvInspectOut | null): boolean {
  if (!inspection) {
    return false;
  }
  const sample = inspection.preview
    .slice(0, 5)
    .flat()
    .join(" ");
  return /<\s*[a-z][\s\S]*?>/i.test(sample);
}

/** `null` lets the backend auto-detect HTML. */
export function resolveHtmlOption(mode: HtmlMode): boolean | null {
  if (mode === "auto") {
    return null;
  }
  return mode === "on";
}

export function retentionProblem(value: string): string | null {
  if (!value.trim()) {
    return null;
  }
  const parsed = parseRetention(value);
  if (parsed === null) {
    return "Retention must be 90, 90%, or 0.90.";
  }
  if (parsed < 0.8 || parsed > 0.97) {
    return "Retention must be between 80% and 97%.";
  }
  return null;
}

export function fieldLabelsFor(
  noteTypes: NoteTypeOut[],
  fallbackKey: string,
  mixed: boolean,
): string[] {
  if (mixed) {
    const maxFields = Math.max(
      ...noteTypes.map((type) => type.fields.length),
      0,
    );
    return Array.from({ length: maxFields }, (_, index) => `Field ${index + 1}`);
  }
  const type = noteTypes.find((entry) => entry.key === fallbackKey);
  return type?.fields.map((field) => field.name) ?? [];
}

export interface TypePreviewGroup {
  label: string;
  noteTypeKey: string | null;
  count: number | null;
  rows: string[][];
}

export interface CsvTypePreview {
  groups: TypePreviewGroup[];
  totalTypes: number;
  mixed: boolean;
  fieldLabels: string[];
  truncated: boolean;
  partial: boolean;
  singleTypeLabel: string | null;
  singleTypeKnown: boolean;
}

/** The preview shows up to ten rows in total, grouped by note type. */
export const PREVIEW_ROW_BUDGET = 10;
/** The hard cap for distinct note types shown in the preview. */
export const MAX_PREVIEW_TYPES = 30;

function normalizedTypeName(value: string): string {
  return value
    .replace(/[_-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const GENERATED_KEY = /^(.+)_(?:import)?[0-9a-f]{8,}$/;

/**
 * Mirror the importer's note-type resolution: key, name, an earlier
 * ``Name (imported)`` copy, then the base of an old generated key.
 */
function findNoteType(
  noteTypes: NoteTypeOut[],
  value: string,
): NoteTypeOut | null {
  const raw = value.trim();
  if (!raw) {
    return null;
  }
  const byKey = noteTypes.find((type) => type.key === raw);
  if (byKey) {
    return byKey;
  }
  const exact = noteTypes.filter((type) => type.name === raw);
  if (exact.length === 1) {
    return exact[0] ?? null;
  }
  if (exact.length > 1) {
    return null;
  }
  const imported = noteTypes.filter((type) =>
    type.name.startsWith(`${raw} (imported`),
  );
  if (imported.length === 1) {
    return imported[0] ?? null;
  }
  if (imported.length > 1) {
    return null;
  }
  const generated = GENERATED_KEY.exec(raw);
  const base = generated?.[1];
  if (!base) {
    return null;
  }
  const byBaseKey = noteTypes.find((type) => type.key === base);
  if (byBaseKey) {
    return byBaseKey;
  }
  const baseName = normalizedTypeName(base);
  const byBaseName = noteTypes.filter(
    (type) =>
      normalizedTypeName(type.name) === baseName ||
      normalizedTypeName(type.name).startsWith(`${baseName} (imported`),
  );
  return byBaseName.length === 1 ? (byBaseName[0] ?? null) : null;
}

function positionalFieldLabels(
  noteTypes: NoteTypeOut[],
  present: NoteTypeOut[],
): string[] {
  const widths = present.map((type) => type.fields.length);
  const widest = widths.length
    ? Math.max(...widths)
    : Math.max(0, ...noteTypes.map((type) => type.fields.length));
  return Array.from({ length: widest }, (_, index) => `Field ${index + 1}`);
}

function fieldLabelsForGroups(
  noteTypes: NoteTypeOut[],
  groups: TypePreviewGroup[],
  single: boolean,
): string[] {
  const only = groups.length === 1 ? groups[0] : undefined;
  if (single && only) {
    const type =
      (only.noteTypeKey
        ? noteTypes.find((entry) => entry.key === only.noteTypeKey)
        : null) ?? findNoteType(noteTypes, only.label);
    if (type) {
      return type.fields.map((field) => field.name);
    }
    return positionalFieldLabels(noteTypes, []);
  }
  const present = groups
    .map((group) =>
      group.noteTypeKey
        ? noteTypes.find((entry) => entry.key === group.noteTypeKey)
        : findNoteType(noteTypes, group.label),
    )
    .filter((type): type is NoteTypeOut => type !== null && type !== undefined);
  return positionalFieldLabels(noteTypes, present);
}

/**
 * Group the preview rows by note type.
 *
 * The inspect response profiles low-cardinality columns; the profile of the
 * mapped note-type column supplies one sample row per type without a second
 * upload. A column without a profile falls back to the sample rows and is
 * marked partial.
 */
export function csvTypePreview(
  inspection: CsvInspectOut,
  noteTypes: NoteTypeOut[],
  defaultNoteType: string,
  notetypeColumn: number | null,
): CsvTypePreview {
  const defaultType =
    noteTypes.find((type) => type.key === defaultNoteType) ?? null;
  const column =
    notetypeColumn !== null &&
    notetypeColumn >= 0 &&
    notetypeColumn < inspection.column_count
      ? notetypeColumn
      : null;

  if (column === null) {
    const rows = inspection.preview.slice(0, PREVIEW_ROW_BUDGET);
    const label = defaultType?.name ?? "Selected note type";
    return {
      groups: [
        {
          label,
          noteTypeKey: defaultType?.key ?? null,
          count: inspection.data_row_count,
          rows,
        },
      ],
      totalTypes: 1,
      mixed: false,
      fieldLabels: defaultType?.fields.map((field) => field.name) ?? [],
      truncated: false,
      partial: false,
      singleTypeLabel: defaultType?.name ?? null,
      singleTypeKnown: defaultType !== null,
    };
  }

  const profile = (inspection.profiles ?? []).find(
    (entry) => entry.column === column,
  );
  if (!profile) {
    return sampleTypePreview(inspection, noteTypes, defaultType, column);
  }

  const groups: TypePreviewGroup[] = [];
  const byKey = new Map<string, TypePreviewGroup>();
  for (const value of profile.values) {
    const type = findNoteType(noteTypes, value.value);
    const key = type
      ? `type:${type.key}`
      : `name:${value.value.toLowerCase()}`;
    let group = byKey.get(key);
    if (!group) {
      group = {
        label: type?.name ?? value.value,
        noteTypeKey: type?.key ?? null,
        count: 0,
        rows: [],
      };
      byKey.set(key, group);
      groups.push(group);
    }
    group.count = (group.count ?? 0) + value.count;
    group.rows.push(...value.samples);
  }
  if (profile.blank_count > 0) {
    const key = defaultType
      ? `type:${defaultType.key}`
      : "name:selected note type";
    let group = byKey.get(key);
    if (!group) {
      group = {
        label: defaultType?.name ?? "Selected note type",
        noteTypeKey: defaultType?.key ?? null,
        count: 0,
        rows: [],
      };
      byKey.set(key, group);
      groups.push(group);
    }
    group.count = (group.count ?? 0) + profile.blank_count;
    for (const row of inspection.preview) {
      const cell = (row[column] ?? "").trim();
      if (cell === "") {
        group.rows.push([...row]);
      }
      if (group.rows.length >= PREVIEW_ROW_BUDGET) {
        break;
      }
    }
  }

  const resolvedTypes = groups.length;
  const totalTypes = profile.truncated
    ? Math.max(profile.total, resolvedTypes)
    : resolvedTypes;
  const mixed = resolvedTypes > 1;
  if (mixed) {
    const visible = Math.min(groups.length, MAX_PREVIEW_TYPES);
    const perType = Math.max(1, Math.floor(PREVIEW_ROW_BUDGET / visible));
    for (const group of groups.slice(0, visible)) {
      group.rows = group.rows.slice(0, perType);
    }
    groups.length = visible;
  } else {
    const group = groups[0];
    if (group && inspection.preview.length > 0) {
      group.rows = inspection.preview.slice(0, PREVIEW_ROW_BUDGET);
    }
  }

  const single = !mixed;
  const singleGroup = single ? groups[0] : undefined;
  return {
    groups,
    totalTypes,
    mixed,
    fieldLabels: fieldLabelsForGroups(noteTypes, groups, single),
    truncated: resolvedTypes > MAX_PREVIEW_TYPES,
    partial: false,
    singleTypeLabel: singleGroup?.label ?? null,
    singleTypeKnown: Boolean(singleGroup?.noteTypeKey),
  };
}

function sampleTypePreview(
  inspection: CsvInspectOut,
  noteTypes: NoteTypeOut[],
  defaultType: NoteTypeOut | null,
  column: number,
): CsvTypePreview {
  const byKey = new Map<string, TypePreviewGroup>();
  const groups: TypePreviewGroup[] = [];
  for (const row of inspection.preview) {
    const cell = (row[column] ?? "").trim();
    const type = cell ? findNoteType(noteTypes, cell) : defaultType;
    const key = type
      ? `type:${type.key}`
      : `name:${(cell || defaultType?.name || "").toLowerCase()}`;
    let group = byKey.get(key);
    if (!group) {
      group = {
        label: type?.name ?? (cell || defaultType?.name || "Unknown type"),
        noteTypeKey: type?.key ?? null,
        count: null,
        rows: [],
      };
      byKey.set(key, group);
      groups.push(group);
    }
    group.rows.push([...row]);
  }
  const mixed = true;
  const visible = Math.min(groups.length, MAX_PREVIEW_TYPES);
  groups.length = visible;
  return {
    groups,
    totalTypes: groups.length,
    mixed,
    fieldLabels: fieldLabelsForGroups(noteTypes, groups, false),
    truncated: false,
    partial: true,
    singleTypeLabel: null,
    singleTypeKnown: false,
  };
}

export interface CsvMappingSuggestion {
  mapping: ColumnMapping;
  mixed: boolean;
  fieldLabels: string[];
}

/**
 * Suggest a shared positional mapping. A detected note-type column means the
 * file is mixed, so field labels become generic and mapping is sequential.
 */
export function suggestCsvMapping(
  inspection: CsvInspectOut,
  noteTypes: NoteTypeOut[],
  defaultNoteType: string,
): CsvMappingSuggestion {
  const baseLabels = fieldLabelsFor(noteTypes, defaultNoteType, false);
  const probe = suggestedPositionalMapping(inspection.columns, {
    fieldLabels: baseLabels,
    header: inspection.header,
  });
  if (probe.notetypeColumn === null) {
    return { mapping: probe, mixed: false, fieldLabels: baseLabels };
  }
  const mixedLabels = fieldLabelsFor(noteTypes, defaultNoteType, true);
  return {
    mapping: suggestedPositionalMapping(inspection.columns, {
      fieldLabels: mixedLabels,
      header: inspection.header,
      mixed: true,
    }),
    mixed: true,
    fieldLabels: mixedLabels,
  };
}

export interface CsvImportSettings {
  defaultNoteType: string;
  deckId: string;
  createMissingDecks: boolean;
  firstRowHeader: boolean;
  delimiter: string | null;
  tagSeparator: TagSeparator;
  html: boolean | null;
  existingNotes: ExistingNotes;
  matchScope: MatchScope;
  tagAll: string;
  tagUpdated: string;
  defaultPriority: number;
  defaultRetention: string;
}

export function buildCsvImport(
  content: string,
  mapping: ColumnMapping,
  settings: CsvImportSettings,
): CsvImport {
  return {
    content,
    note_type: settings.defaultNoteType,
    deck_id: settings.deckId,
    create_missing_decks: settings.createMissingDecks,
    field_columns: mapping.fieldColumns,
    delimiter: settings.delimiter,
    has_header: settings.firstRowHeader,
    first_row_header: settings.firstRowHeader,
    guid_column: mapping.guidColumn,
    tags_column: mapping.tagsColumn,
    priority_column: mapping.priorityColumn,
    retention_column: mapping.retentionColumn,
    notetype_column: mapping.notetypeColumn,
    deck_column: mapping.deckColumn,
    tag_separator: settings.tagSeparator,
    html: settings.html,
    existing_notes: settings.existingNotes,
    match_scope: settings.matchScope,
    tag_all: splitTags(settings.tagAll),
    tag_updated: splitTags(settings.tagUpdated),
    default_priority: settings.defaultPriority,
    default_retention: parseRetention(settings.defaultRetention),
    single_transaction: true,
  };
}

export interface ArchiveSettings {
  mode: ArchiveMode;
  includeLearningProgress: boolean;
  notesUpdate: UpdateCondition;
  noteTypesUpdate: UpdateCondition;
  existingNotes: ExistingNotes;
  matchScope: MatchScope;
  tagAll: string;
  tagUpdated: string;
}

export function buildArchiveOptions(
  settings: ArchiveSettings,
): FszImportOptions {
  return {
    mode: settings.mode,
    // "preserve" is the UI word for keeping the local row; imports normalize
    // it to "ignore".
    existing_notes:
      settings.existingNotes === "preserve"
        ? "ignore"
        : settings.existingNotes,
    match_scope: settings.matchScope,
    tag_all: splitTags(settings.tagAll),
    tag_updated: splitTags(settings.tagUpdated),
    include_learning_progress: settings.includeLearningProgress,
    notes_update: settings.notesUpdate,
    note_types_update: settings.noteTypesUpdate,
  };
}

export interface ArchiveOptionVisibility {
  showRestore: boolean;
  restoreDisabled: boolean;
  showLearningProgress: boolean;
  showMergeConditions: boolean;
}

export function archiveOptionVisibility(
  mode: ArchiveMode,
  canRestore: boolean,
): ArchiveOptionVisibility {
  return {
    showRestore: true,
    restoreDisabled: !canRestore,
    // Learning progress is a Restore concern; keep it visible while Auto can
    // still resolve to Restore.
    showLearningProgress: mode !== "merge" && canRestore,
    // Merge conditions only matter when Merge can run.
    showMergeConditions: mode !== "restore",
  };
}

export interface UworldChoice {
  value: string;
  label: string;
}

export function uworldTypeChoices(
  inspection: FileInspectOut | null,
): UworldChoice[] {
  if (!inspection || inspection.format !== "fszc") {
    return [];
  }
  const embeddedName =
    inspection.note_type_name ||
    inspection.note_type_hint ||
    "embedded note type";
  return [
    {
      value: "embedded",
      label: `Embedded note type (${embeddedName})`,
    },
    ...(inspection.note_types ?? []).map((type) => ({
      value: type.key,
      label: `${type.name}${type.matches_hint ? " (suggested)" : ""}`,
    })),
  ];
}

export function uworldHasSourceField(
  inspection: FileInspectOut | null,
  noteTypeKey: string,
  noteTypes: NoteTypeOut[],
): boolean {
  if (!inspection || inspection.format !== "fszc") {
    return false;
  }
  if (!noteTypeKey) {
    return (inspection.note_type_fields ?? []).includes("source");
  }
  return (
    noteTypes
      .find((type) => type.key === noteTypeKey)
      ?.fields.some((field) => field.name === "source") ?? false
  );
}

export interface FszcSettings {
  noteTypeMode: UworldTypeMode;
  noteTypeKey: string;
  deckId: string;
  deckPath: string;
  existingNotes: ExistingNotes;
  matchScope: MatchScope;
  tagAll: string;
  defaultPriority: number;
  defaultRetention: string;
  source: string;
  replaceExistingSource: boolean;
  hasSourceField: boolean;
}

/**
 * The hand-written client alias omits `deck_path`, but the API and schema
 * accept it. Keep the extension local so the generated contract is untouched.
 */
export type FszcImportOptionsWithDeck = FszcImportOptions & {
  deck_path?: string | null;
};

export function buildFszcOptions(
  settings: FszcSettings,
): FszcImportOptionsWithDeck {
  return {
    note_type:
      settings.noteTypeMode === "existing" ? settings.noteTypeKey : "",
    deck_id: settings.deckId,
    deck_path: settings.deckPath.trim() || null,
    existing_notes:
      settings.existingNotes === "preserve"
        ? "ignore"
        : settings.existingNotes,
    match_scope: settings.matchScope,
    tag_all: splitTags(settings.tagAll),
    tag_updated: [],
    default_priority: settings.defaultPriority,
    default_retention: parseRetention(settings.defaultRetention),
    source: settings.hasSourceField
      ? settings.source.trim() || null
      : null,
    replace_existing_source:
      settings.hasSourceField && settings.replaceExistingSource,
  };
}

export interface ImportGateInput {
  inspecting: boolean;
  inspection: FileInspectOut | null;
  detection: DetectedImport;
  mismatch: boolean;
  mismatchConfirmed: boolean;
  csv: {
    deckId: string;
    defaultNoteType: string;
    mapping: ColumnMapping;
    columnCount: number;
    defaultRetention: string;
  } | null;
  archive: {
    mode: ArchiveMode;
    canRestore: boolean;
  } | null;
  fszc: {
    noteTypeMode: UworldTypeMode;
    noteTypeKey: string;
    deckId: string;
    deckPath: string;
  } | null;
}

/** The single reason Import is disabled, or null when it may run. */
export function importBlockingReason(input: ImportGateInput): string | null {
  if (input.inspecting) {
    return "Reading the file…";
  }
  if (!input.inspection) {
    return "Choose a file first.";
  }
  const setProblem = setPartProblem(input.inspection);
  if (!input.detection.supported) {
    return input.detection.reason ?? "This file format is not supported.";
  }
  if (setProblem) {
    return setProblem;
  }
  if (input.mismatch && !input.mismatchConfirmed) {
    return "Confirm the file type mismatch before importing.";
  }
  if (input.csv) {
    if (!input.csv.defaultNoteType) {
      return "Choose a note type for rows without a note-type column.";
    }
    if (!input.csv.deckId) {
      return "Choose a deck for imported notes.";
    }
    if (!mappingIsReady(input.csv.mapping, input.csv.columnCount)) {
      return "Map the first note-type field to a regular column.";
    }
    const retention = retentionProblem(input.csv.defaultRetention);
    if (retention) {
      return retention;
    }
  }
  if (input.archive) {
    if (input.archive.mode === "restore" && !input.archive.canRestore) {
      return "Restore is available only when the library is empty.";
    }
  }
  if (input.fszc) {
    if (
      input.fszc.noteTypeMode === "existing" &&
      !input.fszc.noteTypeKey
    ) {
      return "Choose an existing Multiple Choice note type.";
    }
    if (!input.fszc.deckPath.trim() && !input.fszc.deckId) {
      return "Choose a destination deck.";
    }
  }
  return null;
}

export function setFormatOf(
  inspection: FileInspectOut | null,
): "fszc" | "fszd" | null {
  if (!inspection || !splitSetOf(inspection)) {
    return null;
  }
  if (inspection.format === "fszc") {
    return "fszc";
  }
  if (inspection.format === "fszd") {
    return "fszd";
  }
  return null;
}
