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

/**
 * Suggest a mapping from column labels first, then positionally.
 *
 * Labels are only a convenience: the import request always sends column
 * indices, so the user can rearrange everything.
 */
export function suggestedMapping(
  columns: CsvInspectOut["columns"],
  fields: NoteTypeFieldOut[],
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

  const guidColumn = takeNamed(GUID_LABELS);
  const tagsColumn = takeNamed(TAGS_LABELS);
  const priorityColumn = takeNamed(PRIORITY_LABELS);
  const retentionColumn = takeNamed(RETENTION_LABELS);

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
