import type { BrowserRowOut, BrowserSort } from "@fsrs-cards/api-client";

import { fieldDisplayText } from "../../noteTypes/fieldText";
import {
  noteFieldRole,
  type NoteFieldRole,
} from "../../noteTypes/noteFields";
import { displayDeckPath } from "../../shell/deckPath";
import type { DueDisplay } from "./dueDisplay";
import type { ImportanceDisplay } from "./importanceDisplay";
import { FLAG_LABELS, flagColor, flagLabel } from "../../shell/flags";

export {
  deckSearch,
  noteTypeSearch,
  quoteValue,
  tagSearch,
} from "../../shell/searchSyntax";

export { FLAG_LABELS, flagColor, flagLabel };

/** AND two complete expressions without letting `or`/negation leak across them. */
export function combineFilters(scope: string, text: string): string {
  const pinned = scope.trim();
  const typed = text.trim();
  if (pinned === "") {
    return typed;
  }
  if (typed === "") {
    return pinned;
  }
  return `(${pinned}) (${typed})`;
}

/** Row accent color, in Anki's precedence: flag, suspended, marked. */
export function rowAccent(row: {
  flag: number;
  suspended: boolean;
  marked: boolean;
}): string | undefined {
  if (row.flag > 0) {
    return flagColor(row.flag);
  }
  if (row.suspended) {
    return "var(--warning)";
  }
  if (row.marked) {
    return "var(--flag-7)";
  }
  return undefined;
}

export function stateLabel(state: number): string {
  switch (state) {
    case 0:
      return "New";
    case 1:
      return "Learning";
    case 2:
      return "Review";
    case 3:
      return "Relearning";
    default:
      return "Unknown";
  }
}

export function cardLabel(row: BrowserRowOut): string {
  return row.template_ordinal > 0
    ? `${row.template_name} ${row.template_ordinal + 1}`
    : row.template_name;
}

export function formatTimestamp(value: string | null): string {
  if (!value) {
    return "—";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Row day fields the Browser filter uses; optional for older API responses. */
type BrowserRowWithStudyDays = BrowserRowOut & {
  created_day?: string;
  updated_day?: string;
};

/** Format an ISO study day without shifting it through the viewer's timezone. */
export function formatStudyDay(value: string | null | undefined): string {
  if (!value) {
    return "—";
  }
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/**
 * The Added/Edited cells show the same study day the filter uses, so a
 * selected date always matches what the column displays.
 */
export function rowStudyDay(
  row: BrowserRowOut,
  kind: "created" | "edited",
): string {
  const days = row as BrowserRowWithStudyDays;
  const day = kind === "created" ? days.created_day : days.updated_day;
  return day === undefined || day === null
    ? formatTimestamp(kind === "created" ? row.created_at : row.updated_at)
    : formatStudyDay(day);
}

export type BrowseColumnId =
  | "sort_field"
  | "deck"
  | "importance"
  | "retention"
  | "due"
  | "interval"
  | "last_review"
  | "first_review"
  | "reps"
  | "reviews"
  | "lapses"
  | "postponed"
  | "retrievability"
  | "difficulty"
  | "easyness"
  | "stability"
  | "answer"
  | "card"
  | "card_type"
  | "note_type"
  | "guid"
  | "card_id"
  | "state"
  | "tags"
  | "flag"
  | "added"
  | "edited"
  | "time_average"
  | "rsd";

export type BrowseFieldColumnId = `field:${string}`;
export type BrowseColumnKey = BrowseColumnId | BrowseFieldColumnId;

export interface BrowseColumn {
  id: BrowseColumnKey;
  /** Narrow header text. The selector and tooltip use the full label. */
  heading: string;
  label: string;
  description: string;
  defaultVisible: boolean;
  numeric?: boolean;
  /** The API sort key; omit when the column is display-only. */
  sort?: BrowserSort;
  /** Character-based floor for the width, before the 8px side padding. */
  minChars: number;
  /** A field column whose name marks it as a user note or AI note. */
  noteRole?: NoteFieldRole;
}

export const BROWSE_COLUMNS: readonly BrowseColumn[] = [
  {
    id: "sort_field",
    heading: "Sort Field",
    label: "Sort Field",
    description:
      "The note type's configured sort/front field, shown as plain text.",
    defaultVisible: true,
    sort: "sort_field",
    minChars: 12,
  },
  {
    id: "deck",
    heading: "Decks",
    label: "Decks",
    description: "The card's deck path.",
    defaultVisible: true,
    sort: "deck",
    minChars: 6,
  },
  {
    id: "importance",
    heading: "Imp",
    label: "Importance",
    description:
      "The card's importance tier and label, or the nearest label for a note average. Values are available from the column menu.",
    defaultVisible: true,
    numeric: true,
    sort: "importance",
    minChars: 3,
  },
  {
    id: "retention",
    heading: "DR",
    label: "Desired Retention",
    description: "Effective desired retention (card, deck, then preset).",
    defaultVisible: true,
    numeric: true,
    sort: "retention",
    minChars: 3,
  },
  {
    id: "due",
    heading: "Due",
    label: "Next Repetition (Due)",
    description:
      "The next due date and the relative time until it; new cards show —. Colored by state: learning, relearning, due today, or overdue.",
    defaultVisible: true,
    sort: "due",
    minChars: 6,
  },
  {
    id: "interval",
    heading: "Int",
    label: "Interval",
    description: "Days from the last repetition to the current next due date.",
    defaultVisible: true,
    numeric: true,
    sort: "interval",
    minChars: 3,
  },
  {
    id: "last_review",
    heading: "NR",
    label: "Last Repetition",
    description: "The study day of the most recent repetition.",
    defaultVisible: true,
    sort: "last_review",
    minChars: 6,
  },
  {
    id: "first_review",
    heading: "1R",
    label: "First Repetition",
    description: "The study day of the first real repetition.",
    defaultVisible: true,
    sort: "first_review",
    minChars: 6,
  },
  {
    id: "reps",
    heading: "Rep",
    label: "Repetitions",
    description: "All repetitions, including learning and relearning.",
    defaultVisible: true,
    numeric: true,
    sort: "reps",
    minChars: 3,
  },
  {
    id: "reviews",
    heading: "Rev",
    label: "Reviews",
    description:
      "Review-phase and relearning repetitions, excluding learning (estimated from review logs).",
    defaultVisible: true,
    numeric: true,
    sort: "reviews",
    minChars: 3,
  },
  {
    id: "lapses",
    heading: "Lap",
    label: "Lapses",
    description: "Number of times the card was forgotten from review.",
    defaultVisible: true,
    numeric: true,
    sort: "lapses",
    minChars: 3,
  },
  {
    id: "postponed",
    heading: "Pos",
    label: "Postponed",
    description: "How many times the card was postponed.",
    defaultVisible: true,
    numeric: true,
    sort: "postponed",
    minChars: 3,
  },
  {
    id: "retrievability",
    heading: "Ret",
    label: "Retrievability",
    description:
      "Current FSRS retrievability. Time-dependent, so this column is display-only.",
    defaultVisible: true,
    numeric: true,
    minChars: 3,
  },
  {
    id: "rsd",
    heading: "RSD",
    label: "RSD (Recall at date)",
    description:
      "Predicted recall on the applied RSD date. Show it, then sort it from its header while a date is applied.",
    defaultVisible: false,
    numeric: true,
    minChars: 4,
  },
  {
    id: "difficulty",
    heading: "Dif",
    label: "Difficulty",
    description: "FSRS difficulty on its native 1–10 scale, up to one decimal.",
    defaultVisible: true,
    numeric: true,
    sort: "difficulty",
    minChars: 3,
  },
  {
    id: "easyness",
    heading: "ED",
    label: "Easyness derived",
    description:
      "Experimental: interval ÷ stability × 10, one decimal (relative ED).",
    defaultVisible: false,
    numeric: true,
    sort: "easyness",
    minChars: 4,
  },
  {
    id: "stability",
    heading: "Sta",
    label: "Stability",
    description: "FSRS stability in days, shown in days, months, or years.",
    defaultVisible: true,
    numeric: true,
    sort: "stability",
    minChars: 3,
  },
  {
    id: "answer",
    heading: "Back",
    label: "Back",
    description: "The answer field source, shown as plain text.",
    defaultVisible: false,
    sort: "answer",
    minChars: 6,
  },
  {
    id: "card",
    heading: "Card",
    label: "Card",
    description: "The card template name and ordinal.",
    defaultVisible: false,
    sort: "card",
    minChars: 6,
  },
  {
    id: "card_type",
    heading: "Type",
    label: "Card Type",
    description: "The card template name.",
    defaultVisible: false,
    sort: "card_type",
    minChars: 6,
  },
  {
    id: "note_type",
    heading: "Note",
    label: "Note Type",
    description: "The note type name.",
    defaultVisible: false,
    sort: "note_type",
    minChars: 6,
  },
  {
    id: "guid",
    heading: "GUID",
    label: "Note GUID",
    description:
      "The note's stable identity, shared by every card generated from that note.",
    defaultVisible: false,
    minChars: 12,
  },
  {
    id: "card_id",
    heading: "Card ID",
    label: "Card ID",
    description: "The card's own UUID, unique to this browser row.",
    defaultVisible: false,
    minChars: 12,
  },
  {
    id: "state",
    heading: "State",
    label: "State",
    description: "New, learning, review, or relearning.",
    defaultVisible: false,
    sort: "state",
    minChars: 6,
  },
  {
    id: "tags",
    heading: "Tags",
    label: "Tags",
    description: "The note's tags.",
    defaultVisible: false,
    sort: "tags",
    minChars: 20,
  },
  {
    id: "flag",
    heading: "Flag",
    label: "Flag",
    description: "The card's flag.",
    defaultVisible: false,
    sort: "flag",
    minChars: 6,
  },
  {
    id: "added",
    heading: "Added",
    label: "Added",
    description: "When the note was created.",
    defaultVisible: false,
    sort: "added",
    minChars: 6,
  },
  {
    id: "edited",
    heading: "Edited",
    label: "Edited",
    description: "When the note was last edited.",
    defaultVisible: false,
    sort: "edited",
    minChars: 6,
  },
  {
    id: "time_average",
    heading: "Time",
    label: "Time average",
    description: "Mean review duration for this card, in seconds.",
    defaultVisible: false,
    numeric: true,
    sort: "time_average",
    minChars: 4,
  },
];

export const DEFAULT_VISIBLE_COLUMNS: BrowseColumnKey[] = BROWSE_COLUMNS
  .filter((column) => column.defaultVisible)
  .map((column) => column.id);

export const FIELD_COLUMN_PREFIX = "field:";

export function fieldColumnId(name: string): BrowseFieldColumnId {
  return `${FIELD_COLUMN_PREFIX}${name}`;
}

/** Note GUID and card ID cells use a monospace face for easier matching. */
export function isIdentifierColumn(id: BrowseColumnKey | string): boolean {
  return id === "guid" || id === "card_id";
}

export function isFieldColumnId(
  id: BrowseColumnKey | string,
): id is BrowseFieldColumnId {
  return (
    id.startsWith(FIELD_COLUMN_PREFIX) &&
    id.length > FIELD_COLUMN_PREFIX.length
  );
}

export function fieldNameOf(id: BrowseFieldColumnId): string {
  return id.slice(FIELD_COLUMN_PREFIX.length);
}

export function fieldColumn(name: string): BrowseColumn {
  return {
    id: fieldColumnId(name),
    heading: name,
    label: name,
    description: `Note field “${name}”, shown as plain text.`,
    defaultVisible: false,
    sort: fieldColumnId(name),
    minChars: 20,
    noteRole: noteFieldRole(name) ?? undefined,
  };
}

export function browserColumn(
  id: BrowseColumnKey,
): BrowseColumn | undefined {
  if (isFieldColumnId(id)) {
    return fieldColumn(fieldNameOf(id));
  }
  return BROWSE_COLUMNS.find((column) => column.id === id);
}

export function visibleColumns(
  ids: BrowseColumnKey[],
  fieldOrder: readonly string[] = [],
): BrowseColumn[] {
  const wanted = new Set<BrowseColumnKey>(ids);
  const fixed = BROWSE_COLUMNS.filter((column) => wanted.has(column.id));
  const names = [
    ...new Set(
      ids.filter(isFieldColumnId).map((id) => fieldNameOf(id)),
    ),
  ];
  if (names.length === 0) {
    return fixed;
  }
  const order = new Map(fieldOrder.map((name, index) => [name, index]));
  names.sort((left, right) => {
    const leftOrder = order.get(left) ?? Number.MAX_SAFE_INTEGER;
    const rightOrder = order.get(right) ?? Number.MAX_SAFE_INTEGER;
    return leftOrder === rightOrder
      ? left.localeCompare(right)
      : leftOrder - rightOrder;
  });
  const fields = names.map(fieldColumn);
  const sortIndex = fixed.findIndex(
    (column) => column.id === "sort_field",
  );
  const insertAt = sortIndex >= 0 ? sortIndex + 1 : 0;
  return [
    ...fixed.slice(0, insertAt),
    ...fields,
    ...fixed.slice(insertAt),
  ];
}

function oneDecimal(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** A locale short date from an ISO study day (`YYYY-MM-DD`). */
export function formatShortDay(day: string | null | undefined): string {
  if (!day) {
    return "—";
  }
  const date = new Date(`${day}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

/** Relative due time in days, months, or years (no weeks), one decimal. */
export function formatRelativeDays(days: number): string {
  if (days === 0) {
    return "0 d";
  }
  const sign = days < 0 ? "-" : "";
  const absolute = Math.abs(days);
  if (absolute < 30) {
    return `${sign}${oneDecimal(absolute)} d`;
  }
  if (absolute < 365) {
    return `${sign}${oneDecimal(absolute / 30.4)} mo`;
  }
  return `${sign}${oneDecimal(absolute / 365)} y`;
}

function formatDueTime(value: string): string {
  const due = new Date(value);
  if (Number.isNaN(due.getTime())) {
    return "—";
  }
  return due.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Anki-style due cell. A new card has never been studied, so its stored due
 * instant is only its creation time: it has no scheduled due and reads "—".
 * Learning and relearning keep their minute-level time; a step that crossed a
 * study-day boundary also shows the day.
 */
export function formatDueCell(row: BrowserRowOut): string {
  if (row.state === 0) {
    return "—";
  }
  const relative = `(${formatRelativeDays(row.days_until_due)})`;
  if (row.state === 1 || row.state === 3) {
    const time = formatDueTime(row.due);
    return row.days_until_due === 0
      ? `${time} ${relative}`
      : `${formatShortDay(row.due_day)} ${time} ${relative}`;
  }
  return `${formatShortDay(row.due_day)} ${relative}`;
}

/** The Card info Due fact: the grid cell plus the absolute instant, except NEW. */
export function formatDueFact(row: BrowserRowOut): string {
  return row.state === 0
    ? "—"
    : `${formatDueCell(row)} · ${formatTimestamp(row.due)}`;
}

/**
 * The Due cell in the chosen display mode. `date` shows the calendar day for
 * every state except learning/relearning due today, which need the
 * minute-level clock time. `days` shows only the relative offset. New cards
 * read "—" in both modes. The exact instant is in `dueCellTitle`.
 */
export function formatDueDisplay(
  row: BrowserRowOut,
  display: DueDisplay,
): string {
  if (row.state === 0) {
    return "—";
  }
  if (display === "days") {
    return formatRelativeDays(row.days_until_due);
  }
  if (row.state === 1 || row.state === 3) {
    return row.days_until_due === 0
      ? formatDueTime(row.due)
      : formatShortDay(row.due_day);
  }
  return formatShortDay(row.due_day);
}

/**
 * The Due cell tooltip: the exact local date and time, which the one-line
 * cell omits. A new card has no scheduled due, so it explains the dash.
 */
export function dueCellTitle(row: BrowserRowOut): string {
  return row.state === 0
    ? "New card — no scheduled due yet"
    : formatTimestamp(row.due);
}

export type DueCellTone =
  | "learning"
  | "relearning"
  | "due"
  | "overdue"
  | null;

/**
 * The Due cell's legend tone. New cards have no scheduled due and stay
 * uncolored; suspended/buried cards stay muted. Learning and relearning follow
 * their state color. A review card is light red/pink on its due day and red
 * once that day has passed; future review cards keep the normal color.
 */
export function dueCellTone(row: BrowserRowOut): DueCellTone {
  if (row.state === 0 || row.suspended || row.buried) {
    return null;
  }
  if (row.state === 1) {
    return "learning";
  }
  if (row.state === 3) {
    return "relearning";
  }
  if (row.state !== 2) {
    return null;
  }
  if (row.days_until_due < 0) {
    return "overdue";
  }
  if (row.days_until_due === 0) {
    return "due";
  }
  return null;
}

export function formatIntervalDays(days: number | null): string {
  if (days === null) {
    return "—";
  }
  if (days < 0.1) {
    return "<0.1 d";
  }
  if (days < 10) {
    return `${oneDecimal(days)} d`;
  }
  return `${Math.round(days)} d`;
}

export function formatStability(days: number | null): string {
  if (days === null) {
    return "—";
  }
  if (days < 30) {
    return `${oneDecimal(days)} d`;
  }
  if (days < 365) {
    return `${oneDecimal(days / 30.4)} mo`;
  }
  return `${oneDecimal(days / 365)} y`;
}

export function formatPercent(fraction: number | null): string {
  return fraction === null ? "—" : `${Math.round(fraction * 100)}%`;
}

/** RSD cells show two decimal percentage places, or an em dash for no estimate. */
export function rsdCell(row: BrowserRowOut): string {
  return row.rsd === null || row.rsd === undefined
    ? "—"
    : `${(row.rsd * 100).toFixed(2)}%`;
}

/** The exact value plus the target date and the no-reviews caveat. */
export function rsdCellTitle(
  row: BrowserRowOut,
  targetDate: string | null,
): string | undefined {
  if (targetDate === null) {
    return undefined;
  }
  if (row.rsd === null || row.rsd === undefined) {
    return `No RSD estimate for ${targetDate} (no review history).`;
  }
  return `${(row.rsd * 100).toFixed(4)}% on ${targetDate}; assumes no reviews before this date.`;
}

export function formatTimeAverage(seconds: number | null): string {
  return seconds === null ? "—" : `${seconds.toFixed(1)} s`;
}

export interface ImportanceLabelLike {
  tier: "a" | "b" | "c";
  label: string;
  value: number;
}

export const IMPORTANCE_SOURCE_LABELS: Record<string, string> = {
  card: "card override",
  note: "note",
  default: "default",
};

/** The configured label closest to an importance value; ties prefer the higher value. */
export function nearestImportanceLabel(
  value: number,
  labels: readonly ImportanceLabelLike[],
): string | null {
  let best: ImportanceLabelLike | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const label of labels) {
    const distance = Math.abs(label.value - value);
    if (
      distance < bestDistance ||
      (distance === bestDistance &&
        best !== null &&
        label.value > best.value)
    ) {
      best = label;
      bestDistance = distance;
    }
  }
  return best?.label ?? null;
}

/** The numeric cell: the card's own value, or the note average. */
function importanceNumber(row: BrowserRowOut): string {
  return row.importance_breakdown.length <= 1
    ? oneDecimal(row.importance_value)
    : oneDecimal(row.importance_average);
}

export function importanceCell(
  row: BrowserRowOut,
  display: ImportanceDisplay = "values",
  labels: readonly ImportanceLabelLike[] = [],
): string {
  if (display !== "labels") {
    return importanceNumber(row);
  }
  if (row.importance_breakdown.length <= 1) {
    return (
      row.importance_label ||
      nearestImportanceLabel(row.importance_value, labels) ||
      importanceNumber(row)
    );
  }
  return (
    nearestImportanceLabel(row.importance_average, labels) ??
    importanceNumber(row)
  );
}

export function importanceTitle(
  row: BrowserRowOut,
  labels: readonly ImportanceLabelLike[] = [],
): string {
  if (row.importance_breakdown.length <= 1) {
    const label =
      row.importance_label ||
      nearestImportanceLabel(row.importance_value, labels) ||
      oneDecimal(row.importance_value);
    const source =
      IMPORTANCE_SOURCE_LABELS[row.importance_source] ??
      row.importance_source;
    return `Importance ${label} (${oneDecimal(
      row.importance_value,
    )}, ${source})`;
  }
  const lines = row.importance_breakdown.map((item) => {
    const ordinal = item.ordinal > 0 ? ` ${item.ordinal + 1}` : "";
    const label =
      item.importance_label ||
      nearestImportanceLabel(item.importance_value, labels) ||
      oneDecimal(item.importance_value);
    return `${item.template_name}${ordinal}: ${label} (${oneDecimal(
      item.importance_value,
    )})`;
  });
  const averageLabel = nearestImportanceLabel(row.importance_average, labels);
  const average = oneDecimal(row.importance_average);
  return [
    `Importance ${
      averageLabel === null ? average : `${averageLabel} ${average}`
    } (note average)`,
    ...lines,
  ].join("\n");
}

export function easynessCell(row: BrowserRowOut): string {
  if (
    row.interval_days === null ||
    row.stability === null ||
    row.stability <= 0
  ) {
    return "—";
  }
  return oneDecimal((row.interval_days / row.stability) * 10);
}

export function cellText(
  row: BrowserRowOut,
  column: BrowseColumnKey,
): string {
  if (isFieldColumnId(column)) {
    const value = row.fields[fieldNameOf(column)];
    return value === undefined ? "—" : fieldDisplayText(value);
  }
  switch (column) {
    case "sort_field":
      return fieldDisplayText(row.sort_field);
    case "answer":
      return fieldDisplayText(row.answer);
    case "card":
      return cardLabel(row);
    case "card_type":
      return row.template_name;
    case "note_type":
      return row.note_type_name;
    case "guid":
      return row.guid;
    case "card_id":
      return row.card_id;
    case "deck":
      return displayDeckPath(row.deck_path);
    case "importance":
      return importanceCell(row);
    case "retention":
      return formatPercent(row.retention);
    case "due":
      return formatDueCell(row);
    case "interval":
      return formatIntervalDays(row.interval_days);
    case "last_review":
      return formatShortDay(row.last_review_day);
    case "first_review":
      return formatShortDay(row.first_review_day);
    case "reps":
      return String(row.reps);
    case "reviews":
      return String(row.review_count);
    case "lapses":
      return String(row.lapses);
    case "postponed":
      return String(row.postponed_count);
    case "retrievability":
      return formatPercent(row.retrievability);
    case "rsd":
      return rsdCell(row);
    case "difficulty":
      return row.difficulty === null ? "—" : oneDecimal(row.difficulty);
    case "easyness":
      return easynessCell(row);
    case "stability":
      return formatStability(row.stability);
    case "state":
      return stateLabel(row.state);
    case "tags":
      return row.tags.join(", ");
    case "flag":
      return row.flag === 0 ? "—" : FLAG_LABELS[row.flag] ?? String(row.flag);
    case "added":
      return rowStudyDay(row, "created");
    case "edited":
      return rowStudyDay(row, "edited");
    case "time_average":
      return formatTimeAverage(row.time_average_seconds);
    default:
      return "";
  }
}
