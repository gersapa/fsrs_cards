import type {
  CsvInspectOut,
  NoteTypeFieldOut,
} from "@fsrs-cards/api-client";

export interface ColumnMapping {
  fieldColumns: (number | null)[];
  guidColumn: number | null;
  tagsColumn: number | null;
  priorityColumn: number | null;
  retentionColumn: number | null;
}

const GUID_LABELS = ["guid", "note_guid", "note guid"];
const TAGS_LABELS = ["tags"];
const PRIORITY_LABELS = ["priority"];
const RETENTION_LABELS = ["retention"];
const RESERVED_LABELS = new Set([
  "note_id",
  "note_guid",
  "revision",
  "content_hash",
  "note_type",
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
  // Per-row note type/deck columns are not supported yet; keep them out of the
  // automatic field mapping so they are not silently imported as content.
  for (const index of [header?.notetype_column, header?.deck_column]) {
    if (
      index !== null &&
      index !== undefined &&
      index >= 0 &&
      index < columns.length
    ) {
      used.add(index);
      reserved.add(index);
    }
  }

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
    if (
      value === null ||
      value === undefined ||
      value < 0 ||
      value >= columns.length ||
      used.has(value)
    ) {
      return null;
    }
    used.add(value);
    return value;
  };

  const guidColumn =
    takeHeader(header?.guid_column) ?? takeNamed(GUID_LABELS);
  const tagsColumn =
    takeHeader(header?.tags_column) ?? takeNamed(TAGS_LABELS);
  const priorityColumn =
    takeHeader(header?.priority_column) ?? takeNamed(PRIORITY_LABELS);
  const retentionColumn =
    takeHeader(header?.retention_column) ?? takeNamed(RETENTION_LABELS);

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
    guidColumn,
    tagsColumn,
    priorityColumn,
    retentionColumn,
  };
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
  return mapping.fieldColumns.every(
    (value) => value === null || (value >= 0 && value < columnCount),
  );
}
