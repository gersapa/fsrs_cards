import type {
  CsvInspectOut,
  NoteTypeFieldOut,
} from "@fsrs-cards/api-client";

export interface ColumnMapping {
  /** Shared positional field columns: entry N feeds field N of each row's type. */
  fieldColumns: (number | null)[];
  notetypeColumn: number | null;
  deckColumn: number | null;
  guidColumn: number | null;
  tagsColumn: number | null;
  priorityColumn: number | null;
  retentionColumn: number | null;
}

export const EMPTY_COLUMN_MAPPING: ColumnMapping = {
  fieldColumns: [],
  notetypeColumn: null,
  deckColumn: null,
  guidColumn: null,
  tagsColumn: null,
  priorityColumn: null,
  retentionColumn: null,
};

const NOTETYPE_LABELS = [
  "note type",
  "notetype",
  "note_type",
  "type name",
];
const DECK_LABELS = ["deck", "deck path", "deck_name", "deck_path"];
const GUID_LABELS = ["guid", "note_guid", "note guid"];
const TAGS_LABELS = ["tags", "tag"];
const PRIORITY_LABELS = ["priority"];
const RETENTION_LABELS = ["retention"];
const RESERVED_LABELS = new Set([
  "note_id",
  "note_guid",
  "revision",
  "content_hash",
  "note_type",
  "notetype",
  "type",
  "deck_id",
  "deck_name",
  "deck_path",
  "card_id",
  "state",
  "due",
  "reps",
  "lapses",
  "stability",
  "difficulty",
]);

export type MappingTarget =
  | { kind: "field"; index: number }
  | {
      kind:
        | "notetype"
        | "deck"
        | "guid"
        | "tags"
        | "priority"
        | "retention";
    };

export function normalizeLabel(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export function fieldLabel(name: string): string {
  if (name === "front") {
    return "Front (question)";
  }
  if (name === "correct") {
    return "Correct answer — e.g. (c) or (b)(c), up to (l)";
  }
  const choice = /^choice_(1[0-2]|[1-9])$/.exec(name);
  if (choice) {
    return `Choice ${String.fromCharCode(64 + Number(choice[1]))} (${name})`;
  }
  return name;
}

function isHeaderColumn(
  value: number | null | undefined,
  columnCount: number,
): value is number {
  return (
    value !== null &&
    value !== undefined &&
    value >= 0 &&
    value < columnCount
  );
}

/**
 * Suggest a mapping from column labels first, then position.
 *
 * The optional file header block is the stronger hint: a declared special
 * column stays assigned to its special target, and the user can still
 * override every slot.
 */
export function suggestedMapping(
  columns: CsvInspectOut["columns"],
  fields: NoteTypeFieldOut[],
  header?: CsvInspectOut["header"],
): ColumnMapping {
  const labels = columns.map((column) => normalizeLabel(column.label));
  const used = new Set<number>();
  const reserved = new Set<number>(
    labels
      .map((label, index) => (RESERVED_LABELS.has(label) ? index : -1))
      .filter((index) => index >= 0),
  );

  const takeNamed = (names: string[]): number | null => {
    for (let index = 0; index < labels.length; index += 1) {
      if (!used.has(index) && names.includes(labels[index] ?? "")) {
        used.add(index);
        return index;
      }
    }
    return null;
  };

  const takeHeader = (value: number | null | undefined): number | null => {
    if (!isHeaderColumn(value, columns.length) || used.has(value)) {
      return null;
    }
    used.add(value);
    return value;
  };

  const notetypeColumn =
    takeHeader(header?.notetype_column) ?? takeNamed(NOTETYPE_LABELS);
  const deckColumn =
    takeHeader(header?.deck_column) ?? takeNamed(DECK_LABELS);
  const guidColumn =
    takeHeader(header?.guid_column) ?? takeNamed(GUID_LABELS);
  const tagsColumn =
    takeHeader(header?.tags_column) ?? takeNamed(TAGS_LABELS);
  const priorityColumn =
    takeHeader(header?.priority_column) ?? takeNamed(PRIORITY_LABELS);
  const retentionColumn =
    takeHeader(header?.retention_column) ?? takeNamed(RETENTION_LABELS);
  for (const index of [
    notetypeColumn,
    deckColumn,
    guidColumn,
    tagsColumn,
    priorityColumn,
    retentionColumn,
  ]) {
    if (index !== null) {
      reserved.add(index);
    }
  }

  const fieldColumns = fields.map((field, position) => {
    const named = takeNamed([normalizeLabel(field.name)]);
    if (named !== null) {
      return named;
    }
    if (
      position < labels.length &&
      !used.has(position) &&
      !reserved.has(position)
    ) {
      used.add(position);
      return position;
    }
    for (let index = 0; index < labels.length; index += 1) {
      if (!used.has(index) && !reserved.has(index)) {
        used.add(index);
        return index;
      }
    }
    return null;
  });

  return {
    fieldColumns,
    notetypeColumn,
    deckColumn,
    guidColumn,
    tagsColumn,
    priorityColumn,
    retentionColumn,
  };
}

export interface PositionalMappingOptions {
  /** Field labels, one per positional slot. Mixed types use "Field N". */
  fieldLabels: string[];
  header?: CsvInspectOut["header"];
  /** Mixed note types never try label matching; they map sequentially. */
  mixed?: boolean;
}

/**
 * Shared positional mapping for every note type in the file.
 *
 * Special columns (note type, deck, tags, GUID, priority, retention) are
 * excluded from the regular field slots. A single note type may auto-map by
 * header name; mixed types fall back to sequential regular columns.
 */
export function suggestedPositionalMapping(
  columns: CsvInspectOut["columns"],
  options: PositionalMappingOptions,
): ColumnMapping {
  const labels = columns.map((column) => normalizeLabel(column.label));
  const used = new Set<number>();
  const reserved = new Set<number>(
    labels
      .map((label, index) => (RESERVED_LABELS.has(label) ? index : -1))
      .filter((index) => index >= 0),
  );

  const takeHeader = (value: number | null | undefined): number | null => {
    if (!isHeaderColumn(value, columns.length) || used.has(value)) {
      return null;
    }
    used.add(value);
    reserved.add(value);
    return value;
  };

  const takeNamed = (names: string[]): number | null => {
    for (let index = 0; index < labels.length; index += 1) {
      if (!used.has(index) && names.includes(labels[index] ?? "")) {
        used.add(index);
        reserved.add(index);
        return index;
      }
    }
    return null;
  };

  const header = options.header;
  const notetypeColumn =
    takeHeader(header?.notetype_column) ?? takeNamed(NOTETYPE_LABELS);
  const deckColumn =
    takeHeader(header?.deck_column) ?? takeNamed(DECK_LABELS);
  const guidColumn =
    takeHeader(header?.guid_column) ?? takeNamed(GUID_LABELS);
  const tagsColumn =
    takeHeader(header?.tags_column) ?? takeNamed(TAGS_LABELS);
  const priorityColumn =
    takeHeader(header?.priority_column) ?? takeNamed(PRIORITY_LABELS);
  const retentionColumn =
    takeHeader(header?.retention_column) ?? takeNamed(RETENTION_LABELS);

  const nextRegular = (): number | null => {
    for (let index = 0; index < labels.length; index += 1) {
      if (!used.has(index) && !reserved.has(index)) {
        used.add(index);
        return index;
      }
    }
    return null;
  };

  const fieldColumns = options.fieldLabels.map((label, position) => {
    if (!options.mixed) {
      const name = normalizeLabel(label.replace(/\s*\(question\)$/, ""));
      const named = takeNamed([name]);
      if (named !== null) {
        return named;
      }
      // Positional fallback first keeps an ordinary header-less file stable.
      if (
        position < labels.length &&
        !used.has(position) &&
        !reserved.has(position)
      ) {
        used.add(position);
        return position;
      }
    }
    return nextRegular();
  });

  return {
    fieldColumns,
    notetypeColumn,
    deckColumn,
    guidColumn,
    tagsColumn,
    priorityColumn,
    retentionColumn,
  };
}

/** Clear one column from every target so a column belongs to at most one. */
function clearColumn(mapping: ColumnMapping, column: number): ColumnMapping {
  return {
    ...mapping,
    fieldColumns: mapping.fieldColumns.map((value) =>
      value === column ? null : value,
    ),
    notetypeColumn:
      mapping.notetypeColumn === column ? null : mapping.notetypeColumn,
    deckColumn: mapping.deckColumn === column ? null : mapping.deckColumn,
    guidColumn: mapping.guidColumn === column ? null : mapping.guidColumn,
    tagsColumn: mapping.tagsColumn === column ? null : mapping.tagsColumn,
    priorityColumn:
      mapping.priorityColumn === column ? null : mapping.priorityColumn,
    retentionColumn:
      mapping.retentionColumn === column ? null : mapping.retentionColumn,
  };
}

/** Assign a column to one target, removing it from every other target. */
export function assignMappingColumn(
  mapping: ColumnMapping,
  target: MappingTarget,
  column: number | null,
): ColumnMapping {
  let next: ColumnMapping = clearColumn(
    {
      ...mapping,
      fieldColumns: [...mapping.fieldColumns],
    },
    column ?? -1,
  );
  if (target.kind === "field") {
    const fieldColumns = [...next.fieldColumns];
    fieldColumns[target.index] = column;
    next = { ...next, fieldColumns };
    return next;
  }
  switch (target.kind) {
    case "notetype":
      return { ...next, notetypeColumn: column };
    case "deck":
      return { ...next, deckColumn: column };
    case "guid":
      return { ...next, guidColumn: column };
    case "tags":
      return { ...next, tagsColumn: column };
    case "priority":
      return { ...next, priorityColumn: column };
    case "retention":
      return { ...next, retentionColumn: column };
  }
}

/** Every column already assigned to some target. */
export function assignedColumns(mapping: ColumnMapping): Set<number> {
  const assigned = new Set<number>();
  for (const value of mapping.fieldColumns) {
    if (value !== null) {
      assigned.add(value);
    }
  }
  for (const value of [
    mapping.notetypeColumn,
    mapping.deckColumn,
    mapping.guidColumn,
    mapping.tagsColumn,
    mapping.priorityColumn,
    mapping.retentionColumn,
  ]) {
    if (value !== null) {
      assigned.add(value);
    }
  }
  return assigned;
}

export function splitTags(value: string): string[] {
  return value
    .split(/[;,]/)
    .map((tag) => tag.trim())
    .filter(Boolean);
}

export function parseRetention(value: string): number | null {
  const raw = value.trim();
  if (!raw) {
    return null;
  }
  const number = raw.endsWith("%")
    ? Number(raw.slice(0, -1)) / 100
    : Number(raw);
  if (!Number.isFinite(number)) {
    return null;
  }
  return number > 1 ? number / 100 : number;
}

export function mappingIsReady(
  mapping: ColumnMapping,
  columnCount: number,
): boolean {
  if (mapping.fieldColumns.length === 0) {
    return false;
  }
  if (mapping.fieldColumns[0] === null) {
    return false;
  }
  const inRange = (value: number | null): boolean =>
    value === null || (value >= 0 && value < columnCount);
  return (
    mapping.fieldColumns.every(inRange) &&
    inRange(mapping.notetypeColumn) &&
    inRange(mapping.deckColumn) &&
    inRange(mapping.guidColumn) &&
    inRange(mapping.tagsColumn) &&
    inRange(mapping.priorityColumn) &&
    inRange(mapping.retentionColumn)
  );
}
