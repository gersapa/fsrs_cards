/**
 * The Browse filter sidebar's multi-select model.
 *
 * Every clickable filter row is a value in one facet (Today, Flags, Card State,
 * Decks, Note Types, Tags). Included values within a facet are ORed; facets are
 * ANDed. The selected filter is still the one grammar string in the search box,
 * so this module parses that string back into facet values (and opaque text for
 * anything the tree cannot represent), and serializes the selection canonically.
 *
 * The parser mirrors the tree-relevant subset of the backend grammar
 * (`apps/api/src/fsrs_cards_api/modules/content/search.py`): implicit AND, `or`,
 * parentheses, leading `-`, quoted values, and the same quote unescaping.
 */

import {
  deckSearch,
  noteTypeSearch,
  quoteValue,
  tagSearch,
} from "../../shell/searchSyntax";
import { rangeIds } from "../../shell/rowSelection";
import { type TodaySearch } from "../../shell/todaySearches";

export type SidebarFacet =
  | "today"
  | "flags"
  | "state"
  | "decks"
  | "noteTypes"
  | "tags";

export const FACET_ORDER: readonly SidebarFacet[] = [
  "today",
  "flags",
  "state",
  "decks",
  "noteTypes",
  "tags",
];

const FACETS = new Set<string>(FACET_ORDER);

export function isSidebarFacet(value: string): value is SidebarFacet {
  return FACETS.has(value);
}

/** One selectable value inside a facet. */
export interface FacetValue {
  /** Stable identity within the facet; the canonical include term or bucket key. */
  key: string;
  /** Grammar term emitted when the value is included. */
  include: string;
  /** Grammar term emitted when the value is excluded. */
  exclude: string;
}

export interface FilterTarget {
  facet: SidebarFacet;
  value: FacetValue;
}

export interface SidebarSelection {
  include: Record<SidebarFacet, FacetValue[]>;
  exclude: Record<SidebarFacet, FacetValue[]>;
  /** Clauses the tree cannot represent, emitted after the facet groups. */
  opaque: string[];
}

/** A facet row that is currently rendered, used by Shift range selection. */
export interface RenderedFilterRow {
  facet: SidebarFacet;
  key: string;
}

function emptyFacets(): Record<SidebarFacet, FacetValue[]> {
  return {
    today: [],
    flags: [],
    state: [],
    decks: [],
    noteTypes: [],
    tags: [],
  };
}

export function emptySelection(): SidebarSelection {
  return { include: emptyFacets(), exclude: emptyFacets(), opaque: [] };
}

/** Negate one grammar term, grouping a multi-term expression. */
export function negateTerm(term: string): string {
  const trimmed = term.trim();
  if (trimmed === "") {
    return "";
  }
  return /\s/.test(trimmed) ? `-(${trimmed})` : `-${trimmed}`;
}

export function deckFacetValue(path: string): FacetValue {
  const include = deckSearch(path);
  return { key: include, include, exclude: negateTerm(include) };
}

export function tagFacetValue(path: string): FacetValue {
  const include = tagSearch(path);
  return { key: include, include, exclude: negateTerm(include) };
}

export function noteTypeFacetValue(name: string): FacetValue {
  const include = noteTypeSearch(name);
  return { key: include, include, exclude: negateTerm(include) };
}

export function stateFacetValue(query: string): FacetValue {
  return { key: query, include: query, exclude: negateTerm(query) };
}

export function flagFacetValue(flag: number): FacetValue {
  const include = `flag:${flag}`;
  return { key: include, include, exclude: negateTerm(include) };
}

export function todayFacetValue(entry: TodaySearch): FacetValue {
  return {
    key: entry.countKey,
    include: entry.query,
    exclude: negateTerm(entry.query),
  };
}

/**
 * The Tags section's fixed Untagged row. Its grammar polarity is inverted:
 * `-tag:*` selects notes with no tags, while `tag:*` is the exclusion.
 */
export function untaggedFacetValue(): FacetValue {
  return { key: "untagged", include: "-tag:*", exclude: "tag:*" };
}

interface KnownEntry {
  facet: SidebarFacet;
  value: FacetValue;
  /** `tag:*` is the positive form of the Untagged *exclusion*. */
  inverted?: boolean;
}

interface TodayBucket {
  tokens: string[];
  entry: KnownEntry;
  text: string;
}

export interface KnownValues {
  byTerm: Map<string, KnownEntry>;
  byFoldedTerm: Map<string, KnownEntry>;
  /** Folded keys that match more than one value; treat them as opaque. */
  ambiguousFolded: Set<string>;
  /** Multi-term Today buckets, matched before the grammar is parsed. */
  buckets: TodayBucket[];
  /** Facet value lookup for rendered rows, keyed by `FacetValue.key`. */
  targets: Record<SidebarFacet, Map<string, FacetValue>>;
}

export interface KnownInput {
  deckPaths: string[];
  noteTypes: Array<{ name: string; key: string }>;
  tagNames: string[];
  states: Array<{ query: string; countKey: string }>;
  flags: number[];
  today: readonly TodaySearch[];
}

/** Every `::` prefix of every path, so synthetic parent rows are selectable. */
function treePaths(paths: string[]): string[] {
  const all = new Set<string>();
  for (const path of paths) {
    const parts = path.split("::");
    for (let index = 1; index <= parts.length; index += 1) {
      all.add(parts.slice(0, index).join("::"));
    }
  }
  return [...all];
}

export function buildKnownValues(input: KnownInput): KnownValues {
  const byTerm = new Map<string, KnownEntry>();
  const byFoldedTerm = new Map<string, KnownEntry>();
  const ambiguousFolded = new Set<string>();
  const targets: Record<SidebarFacet, Map<string, FacetValue>> = {
    today: new Map(),
    flags: new Map(),
    state: new Map(),
    decks: new Map(),
    noteTypes: new Map(),
    tags: new Map(),
  };
  const addFolded = (term: string, entry: KnownEntry) => {
    const folded = term.toLowerCase();
    const existing = byFoldedTerm.get(folded);
    if (existing !== undefined && existing.value.key !== entry.value.key) {
      ambiguousFolded.add(folded);
    }
    byFoldedTerm.set(folded, entry);
  };
  const add = (term: string, entry: KnownEntry, aliases: string[] = []) => {
    byTerm.set(term, entry);
    addFolded(term, entry);
    for (const alias of aliases) {
      byTerm.set(alias, entry);
      addFolded(alias, entry);
    }
    targets[entry.facet].set(entry.value.key, entry.value);
  };

  for (const path of treePaths(input.deckPaths)) {
    add(deckSearch(path), { facet: "decks", value: deckFacetValue(path) });
  }
  for (const name of treePaths(input.tagNames)) {
    add(tagSearch(name), { facet: "tags", value: tagFacetValue(name) });
  }
  for (const noteType of input.noteTypes) {
    const value = noteTypeFacetValue(noteType.name);
    // The backend also accepts note-type keys; keep them as aliases.
    add(
      value.include,
      { facet: "noteTypes", value },
      [`note:${quoteValue(noteType.key)}`],
    );
  }
  for (const state of input.states) {
    add(state.query, { facet: "state", value: stateFacetValue(state.query) });
  }
  for (const flag of input.flags) {
    add(`flag:${flag}`, { facet: "flags", value: flagFacetValue(flag) });
  }
  for (const bucket of input.today) {
    const value = todayFacetValue(bucket);
    // Every bucket is a selectable row, however it is parsed.
    targets.today.set(value.key, value);
    const tokens = tokenize(bucket.query) ?? [];
    if (tokens.length === 1) {
      // Single-token buckets can also be negated with a leading `-`.
      add(bucket.query, { facet: "today", value });
    }
  }
  add("tag:*", { facet: "tags", value: untaggedFacetValue(), inverted: true });

  const buckets: TodayBucket[] = input.today
    .map((bucket) => {
      const tokens = tokenize(bucket.query) ?? [];
      return {
        tokens: tokens.map((token) => token.toLowerCase()),
        entry: { facet: "today" as const, value: todayFacetValue(bucket) },
        text: bucket.query,
        length: tokens.length,
      };
    })
    .filter((bucket) => bucket.length > 1)
    .sort((left, right) => right.length - left.length)
    .map(({ tokens, entry, text }) => ({ tokens, entry, text }));

  return { byTerm, byFoldedTerm, ambiguousFolded, buckets, targets };
}

// --- grammar -----------------------------------------------------------------

const TOKEN =
  /\s*(\(|\)|(?:[^\s()"']|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')+)/y;

interface TokenSpan {
  value: string;
  start: number;
  end: number;
}

/** Returns null when the text ends in an unbalanced quote. */
function tokenizeSpans(text: string): TokenSpan[] | null {
  const tokens: TokenSpan[] = [];
  let position = 0;
  while (position < text.length) {
    TOKEN.lastIndex = position;
    const match = TOKEN.exec(text);
    if (match === null) {
      break;
    }
    const end = TOKEN.lastIndex;
    tokens.push({ value: match[1]!, start: end - match[1]!.length, end });
    position = end;
  }
  return text.slice(position).trim() === "" ? tokens : null;
}

function tokenize(text: string): string[] | null {
  return tokenizeSpans(text)?.map((token) => token.value) ?? null;
}

/** The backend's `_unquote`: one quote layer, backslash escapes. */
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

interface BucketToken {
  kind: "bucket";
  entry: KnownEntry;
  text: string;
  start: number;
  end: number;
}

interface PlainToken {
  kind: "plain";
  value: string;
  start: number;
  end: number;
}

type Token = PlainToken | BucketToken;

/** Replace consecutive multi-term bucket tokens with one tagged token. */
function tagBuckets(tokens: TokenSpan[], buckets: TodayBucket[]): Token[] {
  const tagged: Token[] = [];
  let index = 0;
  outer: while (index < tokens.length) {
    for (const bucket of buckets) {
      if (index + bucket.tokens.length > tokens.length) {
        continue;
      }
      let matches = true;
      for (let offset = 0; offset < bucket.tokens.length; offset += 1) {
        if (
          tokens[index + offset]!.value.toLowerCase() !== bucket.tokens[offset]
        ) {
          matches = false;
          break;
        }
      }
      if (matches) {
        tagged.push({
          kind: "bucket",
          entry: bucket.entry,
          text: bucket.text,
          start: tokens[index]!.start,
          end: tokens[index + bucket.tokens.length - 1]!.end,
        });
        index += bucket.tokens.length;
        continue outer;
      }
    }
    const token = tokens[index]!;
    tagged.push({ kind: "plain", ...token });
    index += 1;
  }
  return tagged;
}

type Node =
  | { kind: "term"; token: string }
  | { kind: "bucket"; bucket: BucketToken }
  | { kind: "group"; child: Node; raw: string }
  | { kind: "not"; child: Node }
  | { kind: "and"; children: Node[] }
  | { kind: "or"; children: Node[] };

class Parser {
  private index = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly source: string,
  ) {}

  parse(): Node {
    const node = this.parseExpression();
    if (this.peek() !== undefined) {
      throw new Error("Unexpected token");
    }
    return node;
  }

  private peek(): Token | undefined {
    return this.tokens[this.index];
  }

  private peekValue(): string | undefined {
    const token = this.peek();
    return token?.kind === "plain" ? token.value : undefined;
  }

  private next(): Token {
    const token = this.tokens[this.index];
    if (token === undefined) {
      throw new Error("Missing token");
    }
    this.index += 1;
    return token;
  }

  private parseExpression(): Node {
    const alternatives: Node[] = [this.parseConjunction()];
    while (this.peekValue()?.toLowerCase() === "or") {
      this.next();
      const following = this.peek();
      if (following === undefined || this.peekValue() === ")") {
        throw new Error("Missing term after or");
      }
      alternatives.push(this.parseConjunction());
    }
    return alternatives.length === 1
      ? alternatives[0]!
      : { kind: "or", children: alternatives };
  }

  private parseConjunction(): Node {
    const children: Node[] = [];
    while (true) {
      const token = this.peek();
      if (
        token === undefined ||
        this.peekValue() === ")" ||
        this.peekValue()?.toLowerCase() === "or"
      ) {
        break;
      }
      children.push(this.parseUnary());
    }
    if (children.length === 0) {
      throw new Error("Empty expression");
    }
    return children.length === 1
      ? children[0]!
      : { kind: "and", children };
  }

  private parseUnary(): Node {
    const token = this.next();
    if (token.kind === "plain" && token.value === "(") {
      const node = this.parseExpression();
      const close = this.peek();
      if (close === undefined || this.peekValue() !== ")") {
        throw new Error("Missing closing parenthesis");
      }
      this.next();
      return {
        kind: "group",
        child: node,
        raw: this.source.slice(token.start, close.end),
      };
    }
    if (token.kind === "plain" && token.value === ")") {
      throw new Error("Unexpected closing parenthesis");
    }
    if (token.kind === "plain") {
      const { value } = token;
      if (value === "-") {
        return { kind: "not", child: this.parseUnary() };
      }
      if (value.startsWith("-") && value.length > 1) {
        return {
          kind: "not",
          child: { kind: "term", token: value.slice(1) },
        };
      }
      return { kind: "term", token: value };
    }
    return { kind: "bucket", bucket: token };
  }
}

// --- mapping to facets -------------------------------------------------------

interface ResolvedClause {
  facet: SidebarFacet;
  value: FacetValue;
  include: boolean;
}

function lookupTerm(
  token: string,
  known: KnownValues,
  caseSensitive: boolean,
): KnownEntry | null {
  const match = /^([A-Za-z_][A-Za-z0-9_]*):([\s\S]*)$/.exec(token);
  if (match === null) {
    return null;
  }
  const key = match[1]!.toLowerCase();
  const rawValue = match[2]!;
  const value = unquote(rawValue);
  let canonical: string;
  switch (key) {
    case "deck":
      canonical = deckSearch(value);
      break;
    case "note":
    case "notetype":
      canonical = noteTypeSearch(value);
      break;
    case "tag":
      canonical = tagSearch(value);
      break;
    case "is": {
      const folded = value.toLowerCase();
      canonical = `is:${folded === "learning" ? "learn" : folded}`;
      break;
    }
    case "flag": {
      if (!/^\d+$/.test(value)) {
        return null;
      }
      canonical = `flag:${Number(value)}`;
      break;
    }
    case "added":
    case "edited":
    case "rated": {
      if (!/^\d+$/.test(value)) {
        return null;
      }
      canonical = `${key}:${Number(value)}`;
      break;
    }
    default:
      return null;
  }
  const exact = known.byTerm.get(canonical);
  if (exact !== undefined) {
    return exact;
  }
  if (caseSensitive) {
    return null;
  }
  const folded = canonical.toLowerCase();
  if (known.ambiguousFolded.has(folded)) {
    return null;
  }
  return known.byFoldedTerm.get(folded) ?? null;
}

function containsGroup(node: Node): boolean {
  switch (node.kind) {
    case "group":
      return true;
    case "not":
      return containsGroup(node.child);
    case "and":
    case "or":
      return node.children.some(containsGroup);
    default:
      return false;
  }
}

function resolveNode(
  node: Node,
  negated: boolean,
  known: KnownValues,
  caseSensitive: boolean,
): ResolvedClause[] | null {
  switch (node.kind) {
    case "term": {
      const entry = lookupTerm(node.token, known, caseSensitive);
      if (entry === null) {
        return null;
      }
      return [resolvedClause(entry, negated)];
    }
    case "bucket":
      return [resolvedClause(node.bucket.entry, negated)];
    case "group": {
      if (containsGroup(node.child)) {
        return null;
      }
      const clauses: ResolvedClause[] = [];
      for (const child of flattenConjunction(node.child)) {
        const resolved = resolveNode(child, negated, known, caseSensitive);
        if (resolved === null) {
          return null;
        }
        clauses.push(...resolved);
      }
      return clauses;
    }
    case "not":
      return resolveNode(node.child, !negated, known, caseSensitive);
    case "or": {
      const clauses: ResolvedClause[] = [];
      let facet: SidebarFacet | null = null;
      let polarity: boolean | null = null;
      for (const child of node.children) {
        const resolved = resolveNode(child, negated, known, caseSensitive);
        if (resolved === null) {
          return null;
        }
        for (const clause of resolved) {
          if (facet === null) {
            facet = clause.facet;
          } else if (facet !== clause.facet) {
            // A cross-facet OR is not a facet group.
            return null;
          }
          if (polarity === null) {
            polarity = clause.include;
          } else if (polarity !== clause.include) {
            // `(is:new or -is:review)` is not "include new AND exclude review".
            return null;
          }
          clauses.push(clause);
        }
      }
      return clauses;
    }
    case "and":
      // A top-level conjunction is split by the caller; nested conjunctions are
      // not a facet group.
      return null;
  }
}

function resolvedClause(entry: KnownEntry, negated: boolean): ResolvedClause {
  // Normal terms: positive = include, negated = exclude. Untagged is inverted
  // (`-tag:*` includes it, `tag:*` excludes it).
  const include = negated === (entry.inverted ?? false);
  return { facet: entry.facet, value: entry.value, include };
}

/** Render an opaque node with enough parentheses to preserve precedence. */
function renderNode(node: Node): string {
  switch (node.kind) {
    case "term":
      return node.token;
    case "bucket":
      return node.bucket.text;
    case "group":
      return node.raw;
    case "not": {
      const inner = renderNode(node.child);
      const needsParens =
        node.child.kind === "and" ||
        node.child.kind === "or" ||
        node.child.kind === "not" ||
        (node.child.kind === "bucket" && /\s/.test(node.child.bucket.text));
      return needsParens ? `-(${inner})` : `-${inner}`;
    }
    case "and":
      return node.children
        .map((child) =>
          child.kind === "or" ? `(${renderNode(child)})` : renderNode(child),
        )
        .join(" ");
    case "or":
      return `(${node.children
        .map((child) =>
          child.kind === "and" ? `(${renderNode(child)})` : renderNode(child),
        )
        .join(" or ")})`;
  }
}

function addClause(selection: SidebarSelection, clause: ResolvedClause): void {
  const list = clause.include
    ? selection.include[clause.facet]
    : selection.exclude[clause.facet];
  if (!list.some((value) => value.key === clause.value.key)) {
    list.push(clause.value);
  }
}

function flattenConjunction(node: Node): Node[] {
  return node.kind === "and"
    ? node.children.flatMap((child) => flattenConjunction(child))
    : [node];
}

export function parseSidebarSelection(
  text: string,
  known: KnownValues,
  caseSensitive: boolean,
): SidebarSelection {
  const selection = emptySelection();
  const trimmed = text.trim();
  if (trimmed === "") {
    return selection;
  }
  const spans = tokenizeSpans(trimmed);
  if (spans === null) {
    selection.opaque.push(wrapOpaque(trimmed));
    return selection;
  }
  let root: Node;
  try {
    root = new Parser(tagBuckets(spans, known.buckets), trimmed).parse();
  } catch {
    selection.opaque.push(wrapOpaque(trimmed));
    return selection;
  }
  const nodes = flattenConjunction(root);
  const includedFacets = new Set<SidebarFacet>();
  for (const node of nodes) {
    const resolved = resolveNode(node, false, known, caseSensitive);
    if (resolved === null) {
      selection.opaque.push(renderNode(node));
      continue;
    }
    const includes = resolved.filter((clause) => clause.include);
    if (includes.length > 0) {
      const facet = includes[0]!.facet;
      if (includedFacets.has(facet)) {
        // Two positive clauses for one facet are ANDed in the grammar, but the
        // tree can only express OR. Keep the first; preserve the rest verbatim.
        const duplicate = includes.every((clause) =>
          selection.include[facet].some(
            (value) => value.key === clause.value.key,
          ),
        );
        if (!duplicate) {
          selection.opaque.push(renderNode(node));
        }
      } else {
        for (const clause of includes) {
          addClause(selection, clause);
        }
        includedFacets.add(facet);
      }
    }
    for (const clause of resolved) {
      if (!clause.include) {
        addClause(selection, clause);
      }
    }
  }
  return selection;
}

function wrapOpaque(text: string): string {
  return /\s/.test(text) ? `(${text})` : text;
}

// --- editing -----------------------------------------------------------------

function copyFacetArrays(
  facets: Record<SidebarFacet, FacetValue[]>,
): Record<SidebarFacet, FacetValue[]> {
  return {
    today: [...facets.today],
    flags: [...facets.flags],
    state: [...facets.state],
    decks: [...facets.decks],
    noteTypes: [...facets.noteTypes],
    tags: [...facets.tags],
  };
}

export function toggleSelection(
  selection: SidebarSelection,
  target: FilterTarget,
  mode: "include" | "exclude",
): SidebarSelection {
  const include = copyFacetArrays(selection.include);
  const exclude = copyFacetArrays(selection.exclude);
  const { facet, value } = target;
  const wasIncluded = include[facet].some((item) => item.key === value.key);
  const wasExcluded = exclude[facet].some((item) => item.key === value.key);
  include[facet] = include[facet].filter((item) => item.key !== value.key);
  exclude[facet] = exclude[facet].filter((item) => item.key !== value.key);
  if (mode === "include" && !wasIncluded) {
    include[facet].push(value);
  } else if (mode === "exclude" && !wasExcluded) {
    exclude[facet].push(value);
  }
  return { include, exclude, opaque: [...selection.opaque] };
}

/** Shift selection for one facet: replace its values with the visible range. */
export function setFacetRange(
  selection: SidebarSelection,
  facet: SidebarFacet,
  values: FacetValue[],
): SidebarSelection {
  const include = copyFacetArrays(selection.include);
  const exclude = copyFacetArrays(selection.exclude);
  const unique: FacetValue[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    if (!seen.has(value.key)) {
      seen.add(value.key);
      unique.push(value);
    }
  }
  include[facet] = unique;
  exclude[facet] = [];
  return { include, exclude, opaque: [...selection.opaque] };
}

/** Cross-section Shift: add one target without disturbing the facet's values. */
export function includeTargets(
  selection: SidebarSelection,
  targets: FilterTarget[],
): SidebarSelection {
  const include = copyFacetArrays(selection.include);
  const exclude = copyFacetArrays(selection.exclude);
  for (const { facet, value } of targets) {
    const wasIncluded = include[facet].some((item) => item.key === value.key);
    exclude[facet] = exclude[facet].filter((item) => item.key !== value.key);
    if (!wasIncluded) {
      include[facet].push(value);
    }
  }
  return { include, exclude, opaque: [...selection.opaque] };
}

/** `excluded` wins when a contradictory query contains both states. */
export function selectionState(
  selection: SidebarSelection,
  facet: SidebarFacet,
  key: string,
): "included" | "excluded" | null {
  if (selection.exclude[facet].some((value) => value.key === key)) {
    return "excluded";
  }
  if (selection.include[facet].some((value) => value.key === key)) {
    return "included";
  }
  return null;
}

/** The rendered rows between an anchor and a target inside one facet. */
export function rangeInFacet(
  rows: RenderedFilterRow[],
  anchor: RenderedFilterRow,
  target: RenderedFilterRow,
): { rows: RenderedFilterRow[]; usedAnchor: boolean } {
  if (anchor.facet !== target.facet) {
    return { rows: [target], usedAnchor: false };
  }
  const keys = rows
    .filter((row) => row.facet === target.facet)
    .map((row) => row.key);
  const ids = rangeIds(keys, anchor.key, target.key);
  if (ids === null) {
    return { rows: [target], usedAnchor: false };
  }
  return {
    rows: ids.map((key) => ({ facet: target.facet, key })),
    usedAnchor: true,
  };
}

// --- serialization -----------------------------------------------------------

function wrapGroupTerm(term: string): string {
  return /\s/.test(term) ? `(${term})` : term;
}

export function serializeSidebarSelection(selection: SidebarSelection): string {
  const parts: string[] = [];
  for (const facet of FACET_ORDER) {
    const includes = selection.include[facet];
    if (includes.length === 1) {
      parts.push(includes[0]!.include);
    } else if (includes.length > 1) {
      parts.push(
        `(${includes.map((value) => wrapGroupTerm(value.include)).join(" or ")})`,
      );
    }
    for (const value of selection.exclude[facet]) {
      parts.push(value.exclude);
    }
  }
  // Opaque clauses follow the facet groups. Keeping them last also keeps the
  // first positive clause of a facet first, so reparsing the rewritten query
  // checks the same row again.
  parts.push(...selection.opaque);
  return parts.join(" ");
}
