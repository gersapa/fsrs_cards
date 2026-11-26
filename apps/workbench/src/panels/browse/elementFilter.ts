/**
 * The Browse filter strip's row model and grammar serializer.
 *
 * Rows are the unit of authoring: each row becomes one parenthesized grammar
 * group, rows combine with AND, and Exclude prefixes a row with `-`. Categorical
 * values inside a row are ORed. The generated fragment is ordinary search
 * grammar, so saved searches, export scopes, the pin, and the sidebar keep
 * working without a second filter model.
 */

import { profileStorage } from "../../shell/profileStorage";
import {
  describeRsd,
  normalizeRsd,
  type RsdCondition,
} from "../../shell/rsd";
import { quoteValue } from "../../shell/searchSyntax";

export const FILTER_STORAGE_KEY = "fsrs-cards.browse.filter-draft.v1";

export const FILTER_STATES = ["new", "learn", "review"] as const;
export type FilterState = (typeof FILTER_STATES)[number];

export const FILTER_STATE_LABELS: Record<FilterState, string> = {
  new: "New",
  learn: "Learning",
  review: "Review",
};

export const FILTER_TERM_KEYS = [
  "deck",
  "tag",
  "state",
  "noteType",
  "suspended",
  "buried",
  "importance",
  "retention",
  "stability",
  "difficulty",
  "interval",
  "reps",
  "lapses",
  "postpones",
  "lastReview",
  "nextReview",
  "added",
  "rsd",
] as const;

export type FilterTerm = (typeof FILTER_TERM_KEYS)[number];
export type FilterMode = "include" | "exclude";
export type FilterTermGroup =
  | "Categorical"
  | "Availability"
  | "Ranges"
  | "Dates";

export interface FilterTermSpec {
  key: FilterTerm;
  label: string;
  group: FilterTermGroup;
}

export const FILTER_TERMS: readonly FilterTermSpec[] = [
  { key: "deck", label: "Deck", group: "Categorical" },
  { key: "tag", label: "Tag", group: "Categorical" },
  { key: "state", label: "State", group: "Categorical" },
  { key: "noteType", label: "Note type", group: "Categorical" },
  { key: "suspended", label: "Suspended", group: "Availability" },
  { key: "buried", label: "Buried", group: "Availability" },
  { key: "importance", label: "Importance", group: "Ranges" },
  { key: "retention", label: "Retention", group: "Ranges" },
  { key: "stability", label: "Stability", group: "Ranges" },
  { key: "difficulty", label: "Difficulty", group: "Ranges" },
  { key: "interval", label: "Interval", group: "Ranges" },
  { key: "reps", label: "Reps", group: "Ranges" },
  { key: "lapses", label: "Lapses", group: "Ranges" },
  { key: "postpones", label: "Postpones", group: "Ranges" },
  { key: "lastReview", label: "Last review", group: "Dates" },
  { key: "nextReview", label: "Due date", group: "Dates" },
  { key: "added", label: "Added", group: "Dates" },
  { key: "rsd", label: "RSD (Recall at date)", group: "Dates" },
];

const TERM_BY_KEY = new Map<FilterTerm, FilterTermSpec>(
  FILTER_TERMS.map((term) => [term.key, term]),
);

export function filterTermLabel(term: FilterTerm | null): string {
  return term === null ? "Choose term…" : (TERM_BY_KEY.get(term)?.label ?? term);
}

export function isCategoricalTerm(term: FilterTerm | null): boolean {
  return (
    term === "deck" ||
    term === "tag" ||
    term === "state" ||
    term === "noteType"
  );
}

export function isBooleanTerm(term: FilterTerm | null): boolean {
  return term === "suspended" || term === "buried";
}

export function isRangeTerm(term: FilterTerm | null): boolean {
  return (
    term === "importance" ||
    term === "retention" ||
    term === "stability" ||
    term === "difficulty" ||
    term === "interval" ||
    term === "reps" ||
    term === "lapses" ||
    term === "postpones"
  );
}

export function isDateTerm(term: FilterTerm | null): boolean {
  return term === "lastReview" || term === "nextReview" || term === "added";
}

/** Added's relative mode is a single "last N days" value, not a range. */
export function isAddedDateTerm(term: FilterTerm | null): boolean {
  return term === "added";
}

export function isRsdTerm(term: FilterTerm | null): boolean {
  return term === "rsd";
}

export function isDurationTerm(term: FilterTerm | null): boolean {
  return term === "stability" || term === "interval";
}

export interface FilterRow {
  id: string;
  mode: FilterMode;
  term: FilterTerm | null;
  values: string[];
  min: string;
  max: string;
  includeSubdecks: boolean;
  includeChildren: boolean;
  dateMode: "relative" | "absolute";
  dateMin: string;
  dateMax: string;
  /** Retention units, plus the importance filter's tier/value comparison. */
  unit: "percent" | "fraction" | "tier" | "value";
  /** RSD target study day, `YYYY-MM-DD`; unused by other terms. */
  rsdDate: string;
}

let rowSequence = 0;
function newRowId(): string {
  rowSequence += 1;
  const unique =
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${rowSequence}`;
  return `filter-row-${unique}`;
}

export function newFilterRow(
  term: FilterTerm | null = null,
  currentDeckPath: string | null = null,
): FilterRow {
  return {
    id: newRowId(),
    mode: "include",
    term,
    values:
      term === "deck" && currentDeckPath !== null ? [currentDeckPath] : [],
    min: "",
    max: "",
    includeSubdecks: true,
    includeChildren: true,
    dateMode: isAddedDateTerm(term) ? "absolute" : "relative",
    dateMin: "",
    dateMax: "",
    unit: term === "importance" ? "tier" : "percent",
    rsdDate: "",
  };
}

export function defaultFilterRows(
  currentDeckPath: string | null,
): FilterRow[] {
  return [
    newFilterRow("deck", currentDeckPath),
    newFilterRow("state"),
    newFilterRow("importance"),
  ];
}

export function changeRowTerm(
  row: FilterRow,
  term: FilterTerm | null,
  currentDeckPath: string | null,
): FilterRow {
  return {
    ...newFilterRow(term, term === "deck" ? currentDeckPath : null),
    id: row.id,
    mode: row.mode,
  };
}

export function rowIsEffective(row: FilterRow): boolean {
  if (row.term === null) {
    return false;
  }
  if (isCategoricalTerm(row.term)) {
    return row.values.length > 0;
  }
  if (isBooleanTerm(row.term)) {
    return true;
  }
  if (isRangeTerm(row.term)) {
    return row.min.trim() !== "" || row.max.trim() !== "";
  }
  if (isDateTerm(row.term)) {
    if (isAddedDateTerm(row.term) && row.dateMode === "relative") {
      return row.min.trim() !== "";
    }
    return row.dateMode === "absolute"
      ? row.dateMin.trim() !== "" || row.dateMax.trim() !== ""
      : row.min.trim() !== "" || row.max.trim() !== "";
  }
  if (isRsdTerm(row.term)) {
    return (
      isIsoDate(row.rsdDate.trim()) &&
      (row.min.trim() !== "" || row.max.trim() !== "")
    );
  }
  return false;
}

// --- durations ---------------------------------------------------------------

const DURATION_DAYS: Record<string, number> = {
  d: 1,
  w: 7,
  m: 30,
  y: 365,
};

/** Accepts `14`, `2w`, `1m`, `1y`; returns days or null. */
export function parseDuration(value: string): number | null {
  const trimmed = value.trim().toLowerCase();
  if (trimmed === "") {
    return null;
  }
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return Number(trimmed);
  }
  const match = /^(\d+(?:\.\d+)?)\s*([dwmy])$/.exec(trimmed);
  if (match === null) {
    return null;
  }
  return Number(match[1]) * DURATION_DAYS[match[2]!]!;
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) {
    return "";
  }
  return String(Number(value.toFixed(4)));
}

function parseNumber(value: string): number | null {
  if (value.trim() === "") {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

// --- validation --------------------------------------------------------------

export interface FilterRowValidation {
  valid: boolean;
  errors: Record<string, string>;
}

interface RangeSpec {
  integer?: boolean;
  min?: number;
  max?: number;
  duration?: boolean;
  retention?: boolean;
}

const IMPORTANCE_TIERS = ["a", "b", "c"] as const;

const RANGE_SPECS: Partial<Record<FilterTerm, RangeSpec>> = {
  importance: { min: 1, max: 9.9 },
  retention: { retention: true },
  stability: { duration: true, min: 0 },
  difficulty: { min: 1, max: 10 },
  interval: { duration: true, min: 0 },
  reps: { integer: true, min: 0 },
  lapses: { integer: true, min: 0 },
  postpones: { integer: true, min: 0 },
};

function validateRangeRow(row: FilterRow): string | null {
  if (row.term === null || !isRangeTerm(row.term)) {
    return null;
  }
  if (row.term === "importance" && row.unit === "tier") {
    const bad = (value: string): boolean =>
      value.trim() !== "" &&
      !IMPORTANCE_TIERS.includes(
        value.trim().toLowerCase() as (typeof IMPORTANCE_TIERS)[number],
      );
    if (bad(row.min) || bad(row.max)) {
      return "Use a, b, or c.";
    }
    return null;
  }
  const spec = RANGE_SPECS[row.term];
  if (spec === undefined) {
    return null;
  }
  const read = (raw: string): number | null => {
    if (raw.trim() === "") {
      return null;
    }
    if (spec.duration) {
      return parseDuration(raw);
    }
    return parseNumber(raw);
  };
  const min = read(row.min);
  const max = read(row.max);
  if (row.min.trim() !== "" && min === null) {
    return spec.duration ? "Use days, d, w, m, or y." : "Enter a number.";
  }
  if (row.max.trim() !== "" && max === null) {
    return spec.duration ? "Use days, d, w, m, or y." : "Enter a number.";
  }
  if (
    (min !== null && spec.integer && !Number.isInteger(min)) ||
    (max !== null && spec.integer && !Number.isInteger(max))
  ) {
    return "Use a whole number.";
  }
  if (spec.retention) {
    const limit = row.unit === "percent" ? 100 : 1;
    if (min !== null && (min < 0 || min > limit)) {
      return row.unit === "percent"
        ? "Use a percentage from 0 to 100."
        : "Use a fraction from 0 to 1.";
    }
    if (max !== null && (max < 0 || max > limit)) {
      return row.unit === "percent"
        ? "Use a percentage from 0 to 100."
        : "Use a fraction from 0 to 1.";
    }
  }
  if (min !== null && spec.min !== undefined && min < spec.min) {
    return `Minimum is ${spec.min}.`;
  }
  if (max !== null && spec.max !== undefined && max > spec.max) {
    return `Maximum is ${spec.max}.`;
  }
  if (min !== null && spec.max !== undefined && min > spec.max) {
    return `Maximum is ${spec.max}.`;
  }
  if (max !== null && spec.min !== undefined && max < spec.min) {
    return `Minimum is ${spec.min}.`;
  }
  if (min !== null && max !== null && min > max) {
    return "Minimum must be at most the maximum.";
  }
  return null;
}

function validateDateRow(row: FilterRow): string | null {
  if (row.term === null || !isDateTerm(row.term)) {
    return null;
  }
  if (isAddedDateTerm(row.term) && row.dateMode === "relative") {
    if (row.min.trim() === "") {
      return null;
    }
    const days = parseNumber(row.min);
    if (days === null || !Number.isInteger(days) || days < 1) {
      return "Use a whole number of days, at least 1.";
    }
    return null;
  }
  if (row.dateMode === "absolute") {
    if (row.dateMin.trim() !== "" && !isIsoDate(row.dateMin.trim())) {
      return "Start must be a date.";
    }
    if (row.dateMax.trim() !== "" && !isIsoDate(row.dateMax.trim())) {
      return "End must be a date.";
    }
    if (
      row.dateMin.trim() !== "" &&
      row.dateMax.trim() !== "" &&
      row.dateMin.trim() > row.dateMax.trim()
    ) {
      return "Start must be on or before the end.";
    }
    return null;
  }
  const min = parseNumber(row.min);
  const max = parseNumber(row.max);
  if (row.min.trim() !== "" && (min === null || !Number.isInteger(min))) {
    return "Use a whole number of days.";
  }
  if (row.max.trim() !== "" && (max === null || !Number.isInteger(max))) {
    return "Use a whole number of days.";
  }
  if (row.term === "lastReview") {
    if (min !== null && min < 0) {
      return "Days ago cannot be negative.";
    }
    if (max !== null && max < 0) {
      return "Days ago cannot be negative.";
    }
  }
  if (min !== null && max !== null && min > max) {
    return "Minimum must be at most the maximum.";
  }
  return null;
}

export function validateFilterRows(rows: FilterRow[]): FilterRowValidation {
  const errors: Record<string, string> = {};
  for (const row of rows) {
    const error =
      validateRangeRow(row) ??
      validateDateRow(row) ??
      validateRsdRow(row);
    if (error !== null) {
      errors[row.id] = error;
    }
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

function rsdFraction(row: FilterRow, raw: string): number | null {
  const parsed = parseNumber(raw);
  if (parsed === null) {
    return null;
  }
  return row.unit === "percent" ? parsed / 100 : parsed;
}

function validateRsdRow(row: FilterRow): string | null {
  if (row.term !== "rsd") {
    return null;
  }
  if (!isIsoDate(row.rsdDate.trim())) {
    return "Choose a target date.";
  }
  const min = row.min.trim() === "" ? null : rsdFraction(row, row.min);
  const max = row.max.trim() === "" ? null : rsdFraction(row, row.max);
  if (row.min.trim() !== "" && min === null) {
    return "Enter a number.";
  }
  if (row.max.trim() !== "" && max === null) {
    return "Enter a number.";
  }
  if (min === null && max === null) {
    return "Set at least one bound.";
  }
  if (min !== null && (min < 0 || min > 1)) {
    return row.unit === "percent"
      ? "Use a percentage from 0 to 100."
      : "Use a fraction from 0 to 1.";
  }
  if (max !== null && (max < 0 || max > 1)) {
    return row.unit === "percent"
      ? "Use a percentage from 0 to 100."
      : "Use a fraction from 0 to 1.";
  }
  if (min !== null && max !== null && min > max) {
    return "Minimum must be at most the maximum.";
  }
  return null;
}

export interface FilterRowWarning {
  term: FilterTerm;
  label: string;
  message: string;
}

export function duplicateRowWarning(
  rows: FilterRow[],
): FilterRowWarning | null {
  for (const term of ["deck", "tag", "state", "noteType"] as const) {
    const count = rows.filter(
      (row) =>
        row.mode === "include" &&
        row.term === term &&
        row.values.length > 0,
    ).length;
    if (count > 1) {
      return {
        term,
        label: filterTermLabel(term),
        message:
          `Two Include ${filterTermLabel(term)} rows intersect. ` +
          "Remove one and put all values in the other.",
      };
    }
  }
  for (const term of FILTER_TERMS.map((item) => item.key)) {
    if (!isRangeTerm(term) && !isDateTerm(term)) {
      continue;
    }
    const count = rows.filter(
      (row) =>
        row.mode === "include" &&
        row.term === term &&
        rowIsEffective(row),
    ).length;
    if (count > 1) {
      return {
        term,
        label: filterTermLabel(term),
        message:
          `Two Include ${filterTermLabel(term)} rows intersect. ` +
          "Remove one; one interval is enough.",
      };
    }
  }
  for (const term of ["suspended", "buried", "rsd"] as const) {
    const count = rows.filter((row) => row.term === term).length;
    if (count > 1) {
      return {
        term,
        label: filterTermLabel(term),
        message: `${filterTermLabel(term)} is already filtered. Remove one row.`,
      };
    }
  }
  return null;
}

/**
 * One Include row per term. Categorical, range, and date terms may still have
 * one Exclude row for a donut; boolean terms are one row total.
 */
export function termOptionDisabled(
  rows: FilterRow[],
  row: FilterRow,
  term: FilterTerm,
): boolean {
  if (isBooleanTerm(term) || isRsdTerm(term)) {
    return rows.some(
      (other) => other.id !== row.id && other.term === term,
    );
  }
  if (row.mode !== "include") {
    return false;
  }
  return rows.some(
    (other) =>
      other.id !== row.id &&
      other.mode === "include" &&
      other.term === term,
  );
}

export function duplicateIncludeRow(
  rows: FilterRow[],
  row: FilterRow,
): FilterRow | null {
  if (row.term === null || isBooleanTerm(row.term)) {
    return null;
  }
  return (
    rows.find(
      (other) =>
        other.id !== row.id &&
        other.mode === "include" &&
        other.term === row.term,
    ) ?? null
  );
}

// --- building ----------------------------------------------------------------

function quoteTerm(key: string, value: string): string {
  return `${key}:${quoteValue(value)}`;
}

function compareClauses(
  prop: string,
  min: string,
  max: string,
): string[] {
  const clauses: string[] = [];
  if (min.trim() !== "") {
    clauses.push(`prop:${prop}>=${min}`);
  }
  if (max.trim() !== "") {
    clauses.push(`prop:${prop}<=${max}`);
  }
  return clauses;
}

function rangeRowPart(row: FilterRow): string | null {
  if (row.term === null || !isRangeTerm(row.term)) {
    return null;
  }
  if (row.term === "importance" && row.unit === "tier") {
    const tier = row.min.trim().toLowerCase();
    return tier === "" ? null : `(prop:importance=${tier})`;
  }
  const prop =
    row.term === "importance"
      ? "importance"
      : row.term === "retention"
        ? "retention"
        : row.term;
  let min = row.min.trim();
  let max = row.max.trim();
  if (row.term === "retention") {
    const convert = (raw: string): string => {
      const parsed = parseNumber(raw);
      if (parsed === null) {
        return "";
      }
      return formatNumber(row.unit === "percent" ? parsed / 100 : parsed);
    };
    min = convert(min);
    max = convert(max);
  } else if (isDurationTerm(row.term)) {
    const convert = (raw: string): string => {
      const parsed = parseDuration(raw);
      return parsed === null ? "" : formatNumber(parsed);
    };
    min = convert(min);
    max = convert(max);
  }
  if (min !== "" && max !== "" && min === max) {
    return `(prop:${prop}=${min})`;
  }
  const clauses = compareClauses(prop, min, max);
  return clauses.length === 0 ? null : `(${clauses.join(" ")})`;
}

function dateRowPart(row: FilterRow): string | null {
  if (row.term === null || !isDateTerm(row.term)) {
    return null;
  }
  if (isAddedDateTerm(row.term) && row.dateMode === "relative") {
    const days = row.min.trim();
    return days === "" ? null : `(added:${days})`;
  }
  if (row.dateMode === "absolute") {
    const prop =
      row.term === "lastReview"
        ? "last_day"
        : row.term === "added"
          ? "added_day"
          : "due_day";
    const clauses: string[] = [];
    if (row.dateMin.trim() !== "") {
      clauses.push(`prop:${prop}>=${row.dateMin.trim()}`);
    }
    if (row.dateMax.trim() !== "") {
      clauses.push(`prop:${prop}<=${row.dateMax.trim()}`);
    }
    return clauses.length === 0 ? null : `(${clauses.join(" ")})`;
  }
  const prop = row.term === "lastReview" ? "last_review" : "due";
  const clauses = compareClauses(prop, row.min.trim(), row.max.trim());
  return clauses.length === 0 ? null : `(${clauses.join(" ")})`;
}

function categoricalPart(row: FilterRow): string | null {
  if (row.term === null) {
    return null;
  }
  if (row.term === "deck") {
    if (row.values.length === 0) {
      return null;
    }
    const key = row.includeSubdecks ? "deck" : "deckexact";
    return `(${row.values.map((value) => quoteTerm(key, value)).join(" or ")})`;
  }
  if (row.term === "tag") {
    if (row.values.length === 0) {
      return null;
    }
    const key = row.includeChildren ? "tag" : "tagexact";
    return `(${row.values.map((value) => quoteTerm(key, value)).join(" or ")})`;
  }
  if (row.term === "state") {
    if (row.values.length === 0) {
      return null;
    }
    const ordered = FILTER_STATES.filter((state) =>
      row.values.includes(state),
    );
    return `(${ordered.map((state) => `is:${state}`).join(" or ")})`;
  }
  if (row.term === "noteType") {
    if (row.values.length === 0) {
      return null;
    }
    return `(${row.values
      .map((value) => quoteTerm("noteexact", value))
      .join(" or ")})`;
  }
  return null;
}

function booleanPart(row: FilterRow): string | null {
  if (row.term === "suspended") {
    return "(is:suspended)";
  }
  if (row.term === "buried") {
    return "(is:buried)";
  }
  return null;
}

export function buildFilterFragment(rows: FilterRow[]): string {
  const parts: string[] = [];
  for (const row of rows) {
    if (!rowIsEffective(row)) {
      continue;
    }
    const part =
      categoricalPart(row) ??
      booleanPart(row) ??
      rangeRowPart(row) ??
      dateRowPart(row);
    if (part === null) {
      continue;
    }
    parts.push(row.mode === "exclude" ? `-${part}` : part);
  }
  return parts.length === 0 ? "" : `(${parts.join(" ")})`;
}

// --- parsing -----------------------------------------------------------------

const TOKEN =
  /\s*(\(|\)|(?:[^\s()"']|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')+)/y;

function tokenize(text: string): string[] | null {
  const tokens: string[] = [];
  let position = 0;
  while (position < text.length) {
    TOKEN.lastIndex = position;
    const match = TOKEN.exec(text);
    if (match === null) {
      break;
    }
    tokens.push(match[1]!);
    position = TOKEN.lastIndex;
  }
  return text.slice(position).trim() === "" ? tokens : null;
}

function unquote(token: string): string {
  if (
    token.length >= 2 &&
    token[0] === token[token.length - 1] &&
    (token[0] === '"' || token[0] === "'")
  ) {
    return token.slice(1, -1).replace(/\\(.)/g, "$1");
  }
  return token;
}

interface OuterRow {
  negated: boolean;
  inner: string[];
}

function splitOuterRows(tokens: string[]): OuterRow[] | null {
  const rows: OuterRow[] = [];
  let index = 0;
  while (index < tokens.length) {
    let negated = false;
    if (tokens[index] === "-") {
      negated = true;
      index += 1;
    }
    if (tokens[index] !== "(") {
      return null;
    }
    index += 1;
    let depth = 1;
    const inner: string[] = [];
    while (index < tokens.length && depth > 0) {
      const token = tokens[index]!;
      if (token === "(") {
        depth += 1;
        inner.push(token);
      } else if (token === ")") {
        depth -= 1;
        if (depth > 0) {
          inner.push(token);
        }
      } else {
        inner.push(token);
      }
      index += 1;
    }
    if (depth !== 0) {
      return null;
    }
    rows.push({ negated, inner });
  }
  return rows.length === 0 ? null : rows;
}

const PROP = /^prop:([A-Za-z_]+)(!=|>=|<=|=|<|>)(.+)$/;

interface ParsedProp {
  name: string;
  op: string;
  value: string;
}

function parseProp(token: string): ParsedProp | null {
  const match = PROP.exec(token);
  if (match === null) {
    return null;
  }
  return {
    name: match[1]!.toLowerCase(),
    op: match[2]!,
    value: unquote(match[3]!),
  };
}

function assignBounds(
  min: string,
  max: string,
  prop: ParsedProp,
): { min: string; max: string } | null {
  if (prop.op === "=") {
    if (min !== "" || max !== "") {
      return null;
    }
    return { min: prop.value, max: prop.value };
  }
  if (prop.op === ">=") {
    if (min !== "") {
      return null;
    }
    return { min: prop.value, max };
  }
  if (prop.op === "<=") {
    if (max !== "") {
      return null;
    }
    return { min, max: prop.value };
  }
  return null;
}

function parseOrTerms(tokens: string[]): string[] | null {
  if (tokens.length === 0 || tokens.length % 2 === 0) {
    return null;
  }
  const terms: string[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!;
    if (index % 2 === 1) {
      if (token.toLowerCase() !== "or") {
        return null;
      }
      continue;
    }
    terms.push(token);
  }
  return terms;
}

function parseRow(inner: string[], negated: boolean): FilterRow | null {
  if (inner.length === 0 || inner.some((token) => token === "(" || token === ")")) {
    return null;
  }
  const mode: FilterMode = negated ? "exclude" : "include";
  if (inner.length === 1) {
    const added = /^added:(\d+)$/i.exec(inner[0]!);
    if (added !== null) {
      const row = newFilterRow("added");
      row.mode = mode;
      row.dateMode = "relative";
      row.min = added[1]!;
      return row;
    }
  }
  const propTokens = inner.map(parseProp);
  if (propTokens.every((prop) => prop !== null)) {
    const props = propTokens as ParsedProp[];
    const name = props[0]!.name;
    if (props.some((prop) => prop.name !== name) || props.length > 2) {
      return null;
    }
    const term = termForProperty(name);
    if (term === null) {
      return null;
    }
    let min = "";
    let max = "";
    for (const prop of props) {
      const assigned = assignBounds(min, max, prop);
      if (assigned === null) {
        return null;
      }
      min = assigned.min;
      max = assigned.max;
    }
    const row = newFilterRow(term);
    row.mode = mode;
    if (isDateTerm(term)) {
      if (
        name === "last_day" ||
        name === "due_day" ||
        name === "added_day"
      ) {
        row.dateMode = "absolute";
        row.dateMin = min;
        row.dateMax = max;
      } else {
        row.min = min;
        row.max = max;
      }
    } else if (term === "retention") {
      const convert = (raw: string): string => {
        const parsed = parseNumber(raw);
        return parsed === null ? "" : formatNumber(parsed * 100);
      };
      row.unit = "percent";
      row.min = convert(min);
      row.max = convert(max);
    } else if (term === "importance") {
      const tier = (raw: string): boolean =>
        raw !== "" &&
        IMPORTANCE_TIERS.includes(
          raw.toLowerCase() as (typeof IMPORTANCE_TIERS)[number],
        );
      row.unit = tier(min) || tier(max) ? "tier" : "value";
      row.min = min.toLowerCase();
      row.max = max.toLowerCase();
    } else {
      row.min = min;
      row.max = max;
    }
    return row;
  }

  const terms = parseOrTerms(inner);
  if (terms === null) {
    return null;
  }
  const folded = terms.map((term) => term.toLowerCase());
  if (folded.every((term) => term.startsWith("is:"))) {
    const values = terms.map((term) => term.slice(3).toLowerCase());
    if (values.every((value) => FILTER_STATES.includes(value as FilterState))) {
      const row = newFilterRow("state");
      row.mode = mode;
      row.values = FILTER_STATES.filter((state) => values.includes(state));
      return row;
    }
    if (values.length === 1 && (values[0] === "suspended" || values[0] === "buried")) {
      const row = newFilterRow(values[0]);
      row.mode = mode;
      return row;
    }
    return null;
  }
  if (
    folded.every(
      (term) => term.startsWith("tag:") || term.startsWith("tagexact:"),
    )
  ) {
    const exact = folded[0]!.startsWith("tagexact:");
    if (
      folded.some(
        (term) => term.startsWith("tagexact:") !== exact,
      )
    ) {
      return null;
    }
    const row = newFilterRow("tag");
    row.mode = mode;
    row.includeChildren = !exact;
    row.values = terms.map((term) =>
      unquote(term.slice(term.indexOf(":") + 1)),
    );
    return row;
  }
  if (folded.every((term) => term.startsWith("deck:") || term.startsWith("deckexact:"))) {
    const exact = folded[0]!.startsWith("deckexact:");
    if (folded.some((term) => term.startsWith("deckexact:") !== exact)) {
      return null;
    }
    const row = newFilterRow("deck");
    row.mode = mode;
    row.includeSubdecks = !exact;
    row.values = terms.map((term) =>
      unquote(term.slice(term.indexOf(":") + 1)),
    );
    return row;
  }
  if (
    folded.every(
      (term) =>
        term.startsWith("noteexact:") || term.startsWith("notetypeexact:"),
    )
  ) {
    const row = newFilterRow("noteType");
    row.mode = mode;
    row.values = terms.map((term) =>
      unquote(term.slice(term.indexOf(":") + 1)),
    );
    return row;
  }
  return null;
}

function termForProperty(name: string): FilterTerm | null {
  switch (name) {
    case "importance":
    case "priority":
      return "importance";
    case "retention":
      return "retention";
    case "stability":
      return "stability";
    case "difficulty":
      return "difficulty";
    case "interval":
      return "interval";
    case "reps":
      return "reps";
    case "lapses":
      return "lapses";
    case "postpones":
      return "postpones";
    case "last_review":
    case "last_day":
      return "lastReview";
    case "due":
    case "due_day":
      return "nextReview";
    case "added_day":
      return "added";
    default:
      return null;
  }
}

export function parseFilterFragment(text: string): FilterRow[] | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("(") || !trimmed.endsWith(")")) {
    return null;
  }
  const tokens = tokenize(trimmed);
  if (tokens === null || tokens[0] !== "(" || tokens[tokens.length - 1] !== ")") {
    return null;
  }
  const outer = splitOuterRows(tokens.slice(1, -1));
  if (outer === null) {
    return null;
  }
  const rows: FilterRow[] = [];
  for (const item of outer) {
    const row = parseRow(item.inner, item.negated);
    if (row === null) {
      return null;
    }
    rows.push(row);
  }
  return rows.length === 0 ? null : rows;
}

export interface FilterFragmentMatch {
  start: number;
  end: number;
  fragment: string;
  rows: FilterRow[];
}

function groupBlockedBefore(text: string, start: number): boolean {
  const before = text.slice(0, start).trimEnd();
  return before.endsWith("-") || /\bor$/i.test(before);
}

function groupFollowedByOr(text: string, end: number): boolean {
  return /^or\b/i.test(text.slice(end).trimStart());
}

interface GroupSpan {
  start: number;
  end: number;
  parent: number | null;
  blockedBefore: boolean;
}

function groupBlocked(text: string, groups: GroupSpan[], index: number): boolean {
  let current: GroupSpan | undefined = groups[index];
  while (current !== undefined) {
    if (
      current.blockedBefore ||
      groupFollowedByOr(text, current.end)
    ) {
      return true;
    }
    current =
      current.parent === null ? undefined : groups[current.parent];
  }
  return false;
}

export function findFilterFragment(text: string): FilterFragmentMatch | null {
  const groups: GroupSpan[] = [];
  const stack: number[] = [];
  let quote: string | null = null;
  let index = 0;
  while (index < text.length) {
    const char = text[index]!;
    if (quote !== null) {
      if (char === "\\") {
        index += 2;
        continue;
      }
      if (char === quote) {
        quote = null;
      }
      index += 1;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      index += 1;
      continue;
    }
    if (char === "(") {
      const parent = stack.length > 0 ? stack[stack.length - 1]! : null;
      groups.push({
        start: index,
        end: -1,
        parent,
        blockedBefore: groupBlockedBefore(text, index),
      });
      stack.push(groups.length - 1);
    } else if (char === ")") {
      const groupIndex = stack.pop();
      if (groupIndex !== undefined) {
        groups[groupIndex]!.end = index + 1;
      }
    }
    index += 1;
  }

  const matches: FilterFragmentMatch[] = [];
  for (let groupIndex = 0; groupIndex < groups.length; groupIndex += 1) {
    const group = groups[groupIndex]!;
    if (group.end === -1 || groupBlocked(text, groups, groupIndex)) {
      continue;
    }
    const fragment = text.slice(group.start, group.end);
    const rows = parseFilterFragment(fragment);
    if (rows !== null) {
      matches.push({
        start: group.start,
        end: group.end,
        fragment,
        rows,
      });
    }
  }
  if (matches.length === 0) {
    return null;
  }
  matches.sort(
    (left, right) =>
      left.start - right.start ||
      left.end - left.start - (right.end - right.start),
  );
  return matches[0]!;
}

export function removeFilterFragment(
  text: string,
  match: FilterFragmentMatch,
): string {
  const before = text.slice(0, match.start).trimEnd();
  const after = text.slice(match.end).trimStart();
  if (before === "") {
    return after;
  }
  if (after === "") {
    return before;
  }
  return `${before} ${after}`;
}

export function composeFilterFragment(fragment: string, base: string): string {
  const left = fragment.trim();
  const right = base.trim();
  if (left === "") {
    return right;
  }
  if (right === "") {
    return left;
  }
  return `${left} (${right})`;
}

// --- descriptions ------------------------------------------------------------

function describeBounds(
  label: string,
  row: FilterRow,
  suffix = "",
): string {
  const min = row.min.trim();
  const max = row.max.trim();
  if (min !== "" && max !== "" && min === max) {
    return `${label} = ${min}${suffix}`;
  }
  if (min !== "" && max !== "") {
    return `${label} ${min}–${max}${suffix}`;
  }
  return min !== ""
    ? `${label} ≥ ${min}${suffix}`
    : `${label} ≤ ${max}${suffix}`;
}

export function describeFilterRows(rows: FilterRow[]): string[] {
  const chips: string[] = [];
  for (const row of rows) {
    if (!rowIsEffective(row) || row.term === null) {
      continue;
    }
    const prefix = row.mode === "exclude" ? "Not " : "";
    if (row.term === "deck") {
      chips.push(
        `${prefix}Deck: ${row.values.join(", ")}${
          row.includeSubdecks ? " (subdecks)" : ""
        }`,
      );
    } else if (row.term === "tag") {
      chips.push(
        `${prefix}Tag: ${row.values.join(", ")}${
          row.includeChildren ? " (child tags)" : " (exact)"
        }`,
      );
    } else if (row.term === "state") {
      chips.push(
        `${prefix}State: ${FILTER_STATES.filter((state) =>
          row.values.includes(state),
        )
          .map((state) => FILTER_STATE_LABELS[state])
          .join(", ")}`,
      );
    } else if (row.term === "noteType") {
      chips.push(`${prefix}Note type: ${row.values.join(", ")}`);
    } else if (row.term === "suspended" || row.term === "buried") {
      chips.push(`${prefix}${filterTermLabel(row.term)}`);
    } else if (isRangeTerm(row.term)) {
      const label = filterTermLabel(row.term);
      if (row.term === "importance" && row.unit === "tier") {
        const tier = row.min.trim().toUpperCase();
        chips.push(`${prefix}${label} = ${tier}`);
        continue;
      }
      const suffix =
        row.term === "retention"
          ? row.unit === "percent"
            ? "%"
            : ""
          : isDurationTerm(row.term)
            ? " days"
            : "";
      chips.push(`${prefix}${describeBounds(label, row, suffix)}`);
    } else if (isDateTerm(row.term)) {
      const label = filterTermLabel(row.term);
      if (isAddedDateTerm(row.term) && row.dateMode === "relative") {
        const days = row.min.trim();
        chips.push(
          `${prefix}${label}: last ${days} day${days === "1" ? "" : "s"}`,
        );
      } else if (row.dateMode === "absolute") {
        const min = row.dateMin.trim();
        const max = row.dateMax.trim();
        chips.push(
          `${prefix}${label}: ${min !== "" ? min : "…"} – ${
            max !== "" ? max : "…"
          }`,
        );
      } else {
        chips.push(
          `${prefix}${describeBounds(
            label,
            row,
            row.term === "lastReview" ? " days ago" : " days",
          )}`,
        );
      }
    } else if (isRsdTerm(row.term)) {
      const condition = rsdFromRow(row);
      if (condition !== null) {
        chips.push(describeRsd(condition));
      }
    }
  }
  return chips;
}

export function countFilterRows(rows: FilterRow[]): number {
  return rows.filter(rowIsEffective).length;
}

// --- RSD ---------------------------------------------------------------------

/** The RSD condition one row represents, or null when it is incomplete. */
export function rsdFromRow(row: FilterRow): RsdCondition | null {
  if (!isRsdTerm(row.term) || !rowIsEffective(row)) {
    return null;
  }
  return normalizeRsd({
    targetDate: row.rsdDate.trim(),
    min: row.min.trim() === "" ? null : rsdFraction(row, row.min),
    max: row.max.trim() === "" ? null : rsdFraction(row, row.max),
    mode: row.mode,
  });
}

/** The applied RSD condition from the filter rows (one condition per scope). */
export function rsdFromRows(rows: FilterRow[]): RsdCondition | null {
  for (const row of rows) {
    const condition = rsdFromRow(row);
    if (condition !== null) {
      return condition;
    }
  }
  return null;
}

function percentText(fractionValue: number | null): string {
  if (fractionValue === null) {
    return "";
  }
  return String(Number((fractionValue * 100).toFixed(4)));
}

/**
 * Replace the single RSD row with a condition, or remove it when null.
 * Used when loading a saved search/pin into the draft rows.
 */
export function rowsWithRsd(
  rows: FilterRow[],
  rsd: RsdCondition | null,
): FilterRow[] {
  const without = rows.filter((row) => !isRsdTerm(row.term));
  if (rsd === null) {
    return without.length > 0 ? without : [newFilterRow(null)];
  }
  const row = newFilterRow("rsd");
  row.rsdDate = rsd.targetDate;
  row.mode = rsd.mode;
  row.unit = "percent";
  row.min = percentText(rsd.min);
  row.max = percentText(rsd.max);
  return [...without, row];
}

// --- deck context ------------------------------------------------------------

export function resolveDefaultDeckPath(input: {
  selectedDeck: string | null | undefined;
  reviewDeck: string | null | undefined;
  cardDeck: string | null | undefined;
  deckPaths: readonly string[];
}): string | null {
  const known = new Set(input.deckPaths);
  const candidates =
    input.selectedDeck === undefined
      ? [input.reviewDeck, input.cardDeck]
      : input.selectedDeck === null
        ? [null]
        : [input.selectedDeck, input.reviewDeck, input.cardDeck];
  for (const candidate of candidates) {
    if (candidate === null) {
      return null;
    }
    if (typeof candidate === "string" && known.has(candidate)) {
      return candidate;
    }
  }
  return null;
}

export interface DeckTreeLike<T extends DeckTreeLike<T>> {
  path: string;
  children: T[];
}

export function orderDeckTreeForCurrent<T extends DeckTreeLike<T>>(
  nodes: T[],
  currentPath: string | null,
): T[] {
  if (currentPath === null) {
    return nodes;
  }
  const matches = (path: string): boolean =>
    path === currentPath || currentPath.startsWith(`${path}::`);
  const ordered = [...nodes];
  const index = ordered.findIndex((node) => matches(node.path));
  if (index > 0) {
    const [current] = ordered.splice(index, 1);
    ordered.unshift(current!);
  }
  return ordered.map((node) => ({
    ...node,
    children: orderDeckTreeForCurrent(node.children, currentPath),
  }));
}

// --- storage -----------------------------------------------------------------

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function normalizeRow(value: unknown): FilterRow | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const mode = record.mode === "exclude" ? "exclude" : "include";
  const term =
    typeof record.term === "string" &&
    (FILTER_TERM_KEYS as readonly string[]).includes(record.term)
      ? (record.term as FilterTerm)
      : null;
  const values = Array.isArray(record.values)
    ? [...new Set(record.values.filter((item): item is string => typeof item === "string" && item.trim() !== ""))]
    : [];
  return {
    id: text(record.id) || newRowId(),
    mode,
    term,
    values,
    min: text(record.min),
    max: text(record.max),
    includeSubdecks:
      typeof record.includeSubdecks === "boolean" ? record.includeSubdecks : true,
    includeChildren:
      typeof record.includeChildren === "boolean"
        ? record.includeChildren
        : true,
    dateMode: record.dateMode === "absolute" ? "absolute" : "relative",
    dateMin: text(record.dateMin),
    dateMax: text(record.dateMax),
    unit:
      record.unit === "fraction"
        ? "fraction"
        : record.unit === "tier"
          ? "tier"
          : record.unit === "value"
            ? "value"
            : "percent",
    rsdDate: text(record.rsdDate),
  };
}

export function normalizeFilterRows(value: unknown): FilterRow[] | null {
  const source =
    Array.isArray(value)
      ? value
      : typeof value === "object" && value !== null
        ? (value as Record<string, unknown>).rows
        : null;
  if (!Array.isArray(source)) {
    return null;
  }
  const rows: FilterRow[] = [];
  const seen = new Set<string>();
  for (const item of source) {
    let row = normalizeRow(item);
    if (row === null) {
      continue;
    }
    if (seen.has(row.id)) {
      row = { ...row, id: newRowId() };
    }
    seen.add(row.id);
    rows.push(row);
  }
  return rows;
}

export function loadFilterRows(
  storage: Storage | null = profileStorage(),
): FilterRow[] | null {
  if (storage === null) {
    return null;
  }
  try {
    const raw = storage.getItem(FILTER_STORAGE_KEY);
    return raw === null ? null : normalizeFilterRows(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveFilterRows(
  rows: FilterRow[],
  storage: Storage | null = profileStorage(),
): void {
  if (storage === null) {
    return;
  }
  try {
    storage.setItem(
      FILTER_STORAGE_KEY,
      JSON.stringify({ version: 1, rows }),
    );
  } catch {
    // Storage can be unavailable; the draft simply does not persist.
  }
}
