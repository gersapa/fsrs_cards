import type { BrowserRowOut } from "@fsrs-cards/api-client";

import { displayDeckPath } from "../../shell/deckPath";

export {
  deckSearch,
  noteTypeSearch,
  quoteValue,
  tagSearch,
} from "../../shell/searchSyntax";

export const FLAG_LABELS = [
  "No flag",
  "Red",
  "Orange",
  "Green",
  "Blue",
  "Yellow",
  "White",
] as const;

export function flagColor(flag: number): string | undefined {
  if (flag < 1 || flag > 6) {
    return undefined;
  }
  return `var(--flag-${flag})`;
}

export type FilterMode = "replace" | "and" | "or" | "not";

/** Anki's sidebar modifiers: Ctrl appends AND, Shift appends OR, Alt negates. */
export function filterModeFor(event: {
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): FilterMode {
  if (event.altKey) {
    return "not";
  }
  if (event.shiftKey) {
    return "or";
  }
  if (event.ctrlKey || event.metaKey) {
    return "and";
  }
  return "replace";
}

/** Negate a term, parenthesising a multi-term bucket so the whole set flips. */
function negateTerm(term: string): string {
  return /\s/.test(term) ? `-(${term})` : `-${term}`;
}

export function mergeFilter(
  query: string,
  term: string,
  mode: FilterMode,
): string {
  const current = query.trim();
  if (mode === "replace" || current === "") {
    return mode === "not" ? negateTerm(term) : term;
  }
  if (mode === "and") {
    return `${current} ${term}`;
  }
  if (mode === "or") {
    return `(${current} or ${term})`;
  }
  return `${current} ${negateTerm(term)}`;
}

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

const DAY_MS = 24 * 60 * 60 * 1000;

function formatDueDate(date: Date): string {
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** Anki-style due column: `New`, a time for learning, an interval for review. */
export function dueLabel(row: BrowserRowOut, now: Date = new Date()): string {
  if (row.state === 0) {
    return "New";
  }
  const due = new Date(row.due);
  if (row.state === 1 || row.state === 3) {
    return due.toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  const days = Math.ceil((due.getTime() - now.getTime()) / DAY_MS);
  if (days <= 0) {
    return "Today";
  }
  if (days < 31) {
    return `${days}d`;
  }
  if (days < 365) {
    return `${Math.round(days / 30.4)}mo`;
  }
  return `${(days / 365).toFixed(1)}y`;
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

export type BrowseColumnId =
  | "sort_field"
  | "answer"
  | "card"
  | "deck"
  | "due"
  | "state"
  | "tags"
  | "reps"
  | "lapses"
  | "difficulty"
  | "stability"
  | "priority"
  | "flag"
  | "added"
  | "edited";

export interface BrowseColumn {
  id: BrowseColumnId;
  label: string;
  numeric?: boolean;
  /** The API sort key used when the header is clicked; omit when unsortable. */
  sort?: string;
  required?: boolean;
}

export const BROWSE_COLUMNS: readonly BrowseColumn[] = [
  { id: "sort_field", label: "Sort Field", sort: "sort_field", required: true },
  { id: "answer", label: "Answer", sort: "answer" },
  { id: "card", label: "Card", sort: "card" },
  { id: "deck", label: "Deck", sort: "deck" },
  { id: "due", label: "Due", sort: "due" },
  { id: "state", label: "State", sort: "state" },
  { id: "tags", label: "Tags", sort: "tags" },
  { id: "reps", label: "Reps", sort: "reps", numeric: true },
  { id: "lapses", label: "Lapses", sort: "lapses", numeric: true },
  { id: "difficulty", label: "Difficulty", sort: "difficulty", numeric: true },
  { id: "stability", label: "Stability", sort: "stability", numeric: true },
  { id: "priority", label: "Priority", sort: "priority", numeric: true },
  { id: "flag", label: "Flag", sort: "flag" },
  { id: "added", label: "Added", sort: "added" },
  { id: "edited", label: "Edited", sort: "edited" },
];

export const DEFAULT_VISIBLE_COLUMNS: BrowseColumnId[] = [
  "sort_field",
  "answer",
  "card",
  "deck",
  "due",
];

export function visibleColumns(ids: BrowseColumnId[]): BrowseColumn[] {
  const wanted = new Set<BrowseColumnId>([...ids, "sort_field"]);
  return BROWSE_COLUMNS.filter((column) => wanted.has(column.id));
}

export function cellText(row: BrowserRowOut, column: BrowseColumnId): string {
  switch (column) {
    case "sort_field":
      return row.sort_field;
    case "answer":
      return row.answer;
    case "card":
      return cardLabel(row);
    case "deck":
      return displayDeckPath(row.deck_path);
    case "due":
      return dueLabel(row);
    case "state":
      return stateLabel(row.state);
    case "tags":
      return row.tags.join(", ");
    case "reps":
      return String(row.reps);
    case "lapses":
      return String(row.lapses);
    case "difficulty":
      return row.difficulty === null ? "—" : row.difficulty.toFixed(2);
    case "stability":
      return row.stability === null ? "—" : `${row.stability.toFixed(1)}d`;
    case "priority":
      return String(row.priority);
    case "flag":
      return row.flag === 0 ? "—" : FLAG_LABELS[row.flag] ?? String(row.flag);
    case "added":
      return formatTimestamp(row.created_at);
    case "edited":
      return formatTimestamp(row.updated_at);
    default:
      return "";
  }
}
