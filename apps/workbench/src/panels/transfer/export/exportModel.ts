import type {
  CardsTableRequest,
  FszExportMode,
  FszSummary,
  NotesTableRequest,
  TableSummary,
} from "@fsrs-cards/api-client";

import type { TransferExportIntent } from "../../../shell/transferExport";
import type { RsdScopePayload } from "../../../shell/rsd";
import type { TransferDelimiter } from "../../../transfer/transferPreferences";
import { noteGuidsFromList, safeFileBase } from "../exportScopes";

export type ExportFormatId = "fsz" | "fszd" | "notes" | "cards" | "fszc";

export type ExportScopeKind =
  | "collection"
  | "deck"
  | "deck_subtrees"
  | "search"
  | "browser_selection"
  | "saved_search"
  | "notes";

/**
 * A fully resolved scope. Deck scopes always carry `include_subdecks` because
 * the generated request schemas require it.
 */
export type ResolvedExportScope =
  | { kind: "collection" }
  | { kind: "deck"; deck_id: string; include_subdecks: boolean }
  | { kind: "search"; query: string; rsd?: RsdScopePayload | null }
  | { kind: "notes"; note_guids?: string[]; note_ids?: string[] };

export interface ExportFormatOption {
  id: ExportFormatId;
  label: string;
  extension: string;
  description: string;
}

/** The five formats on the unified Export surface, in presentation order. */
export const EXPORT_FORMATS: readonly ExportFormatOption[] = [
  {
    id: "fsz",
    label: "Collection archive",
    extension: "fsz",
    description: "The whole library: notes, cards, decks, history, and media.",
  },
  {
    id: "fszd",
    label: "Deck archive",
    extension: "fszd",
    description: "One deck, or a deck with its subdecks.",
  },
  {
    id: "notes",
    label: "Notes table",
    extension: "csv",
    description: "One row per note with optional metadata columns.",
  },
  {
    id: "cards",
    label: "Cards table",
    extension: "csv",
    description: "One row per active card with Question and Answer.",
  },
  {
    id: "fszc",
    label: "UWorld container",
    extension: "fszc",
    description: "One Multiple Choice note type with qbank and year.",
  },
];

const ALL_SCOPE_KINDS: readonly ExportScopeKind[] = [
  "collection",
  "deck",
  "deck_subtrees",
  "search",
  "browser_selection",
  "saved_search",
  "notes",
];

export function formatOption(format: ExportFormatId): ExportFormatOption {
  return EXPORT_FORMATS.find((option) => option.id === format) ?? EXPORT_FORMATS[0]!;
}

/** Scope kinds a format accepts; the shared scope control is filtered by this. */
export function scopeKindsFor(
  format: ExportFormatId,
): readonly ExportScopeKind[] {
  if (format === "fsz") {
    return ["collection"];
  }
  if (format === "fszd") {
    return ["deck", "deck_subtrees"];
  }
  return ALL_SCOPE_KINDS;
}

export function defaultScopeKind(format: ExportFormatId): ExportScopeKind {
  return format === "fszd" ? "deck" : "collection";
}

export function normalizeScopeKind(
  format: ExportFormatId,
  kind: ExportScopeKind,
): ExportScopeKind {
  const allowed = scopeKindsFor(format);
  return allowed.includes(kind) ? kind : defaultScopeKind(format);
}

export function scopeKindLabel(kind: ExportScopeKind): string {
  switch (kind) {
    case "collection":
      return "Whole collection";
    case "deck":
      return "Deck";
    case "deck_subtrees":
      return "Deck + subdecks";
    case "search":
      return "Search";
    case "browser_selection":
      return "Browser selection";
    case "saved_search":
      return "Saved search";
    case "notes":
      return "Note list";
  }
}

export interface ScopeResolutionInput {
  kind: ExportScopeKind;
  deckId: string;
  search: string;
  savedSearchQuery: string | null;
  /** The saved search's derived RSD scope, forwarded read-only. */
  savedSearchRsd?: RsdScopePayload | null;
  browseNoteIds: readonly string[];
  noteList: string;
}

/** Resolve the shared scope controls to an API scope, or null when incomplete. */
export function resolveExportScope(
  input: ScopeResolutionInput,
): ResolvedExportScope | null {
  switch (input.kind) {
    case "collection":
      return { kind: "collection" };
    case "deck":
      return input.deckId
        ? { kind: "deck", deck_id: input.deckId, include_subdecks: false }
        : null;
    case "deck_subtrees":
      return input.deckId
        ? { kind: "deck", deck_id: input.deckId, include_subdecks: true }
        : null;
    case "search": {
      const query = input.search.trim();
      return query ? { kind: "search", query } : null;
    }
    case "browser_selection":
      return input.browseNoteIds.length > 0
        ? { kind: "notes", note_ids: [...input.browseNoteIds] }
        : null;
    case "saved_search": {
      const query = input.savedSearchQuery?.trim() ?? "";
      const rsd = input.savedSearchRsd ?? null;
      if (query === "" && rsd === null) {
        return null;
      }
      return { kind: "search", query, ...(rsd === null ? {} : { rsd }) };
    }
    case "notes": {
      const guids = noteGuidsFromList(input.noteList);
      return guids.length > 0 ? { kind: "notes", note_guids: guids } : null;
    }
  }
}

export interface ScopeLabelInput {
  kind: ExportScopeKind;
  deckLabel?: string | null;
  savedSearchName?: string | null;
}

export function exportScopeLabel(input: ScopeLabelInput): string {
  switch (input.kind) {
    case "collection":
      return "collection";
    case "deck":
    case "deck_subtrees":
      return input.deckLabel?.trim() || "deck";
    case "search":
      return "search";
    case "browser_selection":
      return "selection";
    case "saved_search":
      return input.savedSearchName?.trim() || "search";
    case "notes":
      return "note-list";
  }
}

export interface ExportOptionsState {
  mode: FszExportMode;
  includeMedia: boolean;
  includePresets: boolean;
  delimiter: "\t" | "|";
  html: boolean;
  noteType: string;
  includeNoteType: boolean;
  includeDeck: boolean;
  includeTags: boolean;
  includeGuid: boolean;
  includeImportance: boolean;
  includeRetention: boolean;
  qbankId: string;
  year: string;
  deckPath: string;
}

export function defaultExportOptions(
  delimiter: TransferDelimiter = "\t",
): ExportOptionsState {
  return {
    mode: "full",
    includeMedia: true,
    includePresets: true,
    delimiter: delimiter === "" ? "\t" : delimiter,
    html: true,
    noteType: "",
    includeNoteType: false,
    includeDeck: false,
    includeTags: true,
    includeGuid: true,
    includeImportance: true,
    includeRetention: true,
    qbankId: "",
    year: "",
    deckPath: "",
  };
}

export function buildNotesTableRequest(
  options: ExportOptionsState,
  scope: ResolvedExportScope,
): NotesTableRequest {
  return {
    scope,
    note_type: options.noteType || null,
    delimiter: options.delimiter,
    html: options.html,
    include_note_type: options.noteType ? options.includeNoteType : true,
    include_deck: options.includeDeck,
    include_tags: options.includeTags,
    include_guid: options.includeGuid,
    include_importance: options.includeImportance,
    include_retention: options.includeRetention,
  };
}

export function buildCardsTableRequest(
  options: Pick<ExportOptionsState, "delimiter" | "html">,
  scope: ResolvedExportScope,
): CardsTableRequest {
  return {
    scope,
    delimiter: options.delimiter,
    html: options.html,
  };
}

/** A count-only notes request used for the deck-archive summary line. */
export function countNotesRequest(
  scope: ResolvedExportScope,
): NotesTableRequest {
  return {
    scope,
    note_type: null,
    delimiter: "\t",
    html: true,
    include_note_type: true,
    include_deck: false,
    include_tags: false,
    include_guid: false,
    include_importance: false,
    include_retention: false,
  };
}

export function yearProblem(year: string): string | null {
  const trimmed = year.trim();
  if (!trimmed) {
    return "Enter the qbank year, for example 2026.";
  }
  if (!/^\d{4}$/.test(trimmed)) {
    return "The qbank year must be four digits.";
  }
  return null;
}

export interface NoteTypeChoice {
  name: string;
  kind: string;
}

export interface FszcSummaryLike {
  records: number;
  note_type?: string | null;
  media_count?: number;
}

export interface FszcAvailability {
  available: boolean;
  reason: string | null;
}

export function fszcAvailability(
  summary: FszcSummaryLike | null,
  noteTypes: readonly NoteTypeChoice[],
): FszcAvailability {
  if (!summary) {
    return {
      available: false,
      reason:
        "UWorld export needs a scope that resolves to one Multiple Choice note type.",
    };
  }
  if (summary.records === 0) {
    return {
      available: false,
      reason: "This scope has no notes, so there is no UWorld container to export.",
    };
  }
  if (!summary.note_type) {
    return {
      available: false,
      reason:
        "Narrow the scope to one note type to export a UWorld container.",
    };
  }
  const matching = noteTypes.filter(
    (type) => type.name === summary.note_type,
  );
  if (!matching.some((type) => type.kind === "multiple_choice")) {
    return {
      available: false,
      reason: `“${summary.note_type}” is not a Multiple Choice note type.`,
    };
  }
  return { available: true, reason: null };
}

export interface ExportBlockingInput {
  format: ExportFormatId;
  scope: ResolvedExportScope | null;
  scopeKind: ExportScopeKind;
  options: Pick<ExportOptionsState, "qbankId" | "year">;
  fszc: FszcSummaryLike | null;
  noteTypes: readonly NoteTypeChoice[];
}

/** The reason Export is disabled, or null when the request is complete. */
export function exportBlockingReason(
  input: ExportBlockingInput,
): string | null {
  const { format, scope, scopeKind } = input;
  if (!scope) {
    switch (scopeKind) {
      case "deck":
      case "deck_subtrees":
        return "Choose a deck to export.";
      case "search":
        return "Enter a search query.";
      case "browser_selection":
        return "Select notes in the Browser first, or choose another scope.";
      case "saved_search":
        return "Choose a saved search.";
      case "notes":
        return "Enter at least one note GUID.";
      case "collection":
        return "Choose a scope to export.";
    }
  }
  if (format === "fsz" && scope.kind !== "collection") {
    return "A collection archive exports the whole collection.";
  }
  if (format === "fszd" && scope.kind !== "deck") {
    return "A deck archive exports one deck or a deck with its subdecks.";
  }
  if (format === "fszc") {
    if (!input.options.qbankId.trim()) {
      return "Enter a qbank id for the UWorld container.";
    }
    const error = yearProblem(input.options.year);
    if (error) {
      return error;
    }
    const availability = fszcAvailability(input.fszc, input.noteTypes);
    if (!availability.available) {
      return availability.reason;
    }
  }
  return null;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function dateStamp(date: Date): string {
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`;
}

export interface ExportFileNameInput {
  format: ExportFormatId;
  scopeLabel: string;
  mode: FszExportMode;
  qbankId: string;
  year: string;
  delimiter: string;
  now?: Date;
}

/** A readable suggested filename; the save dialog still chooses the folder. */
export function exportFileName(input: ExportFileNameInput): string {
  const stamp = dateStamp(input.now ?? new Date());
  const extension = input.delimiter === "\t" ? "tsv" : "txt";
  switch (input.format) {
    case "fsz":
      return `fsrs-cards-${
        input.mode === "fresh" ? "fresh" : "collection"
      }-${stamp}.fsz`;
    case "fszd":
      return `${safeFileBase(input.scopeLabel)}-${stamp}.fszd`;
    case "notes":
      return `${safeFileBase(input.scopeLabel)}-notes-${stamp}.${extension}`;
    case "cards":
      return `${safeFileBase(input.scopeLabel)}-cards-${stamp}.${extension}`;
    case "fszc":
      return `${safeFileBase(input.qbankId)}_${
        input.year.trim() || "year"
      }_${stamp}.fszc`;
  }
}

export function filenameFromDisposition(
  disposition: string | null,
  fallback: string,
): string {
  if (!disposition) {
    return fallback;
  }
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  return match?.[1] ?? fallback;
}

const NUMBER_FORMAT = new Intl.NumberFormat("en-US");

export function formatCount(value: number): string {
  return NUMBER_FORMAT.format(Math.max(0, Math.round(value)));
}

export function formatBytes(value: number): string {
  if (value <= 0) {
    return "0 B";
  }
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = value;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  return `${size.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

export interface ExportSummaryData {
  fsz: FszSummary | null;
  deckNotes: number | null;
  notes: TableSummary | null;
  cards: TableSummary | null;
  fszc: FszcSummaryLike | null;
  mode: FszExportMode;
  /** The saved search's read-only RSD description, when one applies. */
  rsd?: string | null;
}

/** The lines shown in the live pre-save summary. */
export function exportSummaryLines(
  format: ExportFormatId,
  data: ExportSummaryData,
): string[] {
  const lines = summaryLines(format, data);
  return data.rsd ? [...lines, `Also filters by ${data.rsd}.`] : lines;
}

function summaryLines(
  format: ExportFormatId,
  data: ExportSummaryData,
): string[] {
  switch (format) {
    case "fsz":
      if (!data.fsz) {
        return [];
      }
      return [
        `${formatCount(data.fsz.notes)} notes · ${formatCount(
          data.fsz.cards,
        )} cards`,
        `${
          data.mode === "fresh" ? "No review history" : `${formatCount(
            data.fsz.review_logs,
          )} review logs`
        }`,
        `${formatCount(data.fsz.media)} media (${formatBytes(
          data.fsz.media_bytes,
        )})`,
      ];
    case "fszd":
      return data.deckNotes === null
        ? []
        : [
            `${formatCount(data.deckNotes)} notes in scope`,
            "Adds note types, decks, scheduling, history, and referenced media.",
          ];
    case "notes":
      return data.notes
        ? [
            `${formatCount(data.notes.rows)} notes`,
            `${formatCount(data.notes.columns)} columns`,
            "One row per note; metadata columns follow your choices.",
          ]
        : [];
    case "cards":
      return data.cards
        ? [
            `${formatCount(data.cards.rows)} rows`,
            `${formatCount(data.cards.columns)} columns`,
            "One row per active card: Question and Answer.",
          ]
        : [];
    case "fszc":
      return data.fszc
        ? [
            `${formatCount(data.fszc.records)} records`,
            data.fszc.note_type ?? "Mixed note types",
            `${formatCount(data.fszc.media_count ?? 0)} referenced media`,
          ]
        : [];
  }
}

export function outcomeDetail(
  format: ExportFormatId,
  data: ExportSummaryData,
): string | null {
  switch (format) {
    case "fsz":
      return data.fsz
        ? `${formatCount(data.fsz.notes)} notes, ${formatCount(
            data.fsz.cards,
          )} cards, ${formatCount(data.fsz.media)} media`
        : null;
    case "fszd":
      return data.deckNotes === null
        ? null
        : `${formatCount(data.deckNotes)} notes`;
    case "notes":
      return data.notes
        ? `${formatCount(data.notes.rows)} notes, ${formatCount(
            data.notes.columns,
          )} columns`
        : null;
    case "cards":
      return data.cards
        ? `${formatCount(data.cards.rows)} rows, ${formatCount(
            data.cards.columns,
          )} columns`
        : null;
    case "fszc":
      return data.fszc
        ? `${formatCount(data.fszc.records)} records, ${formatCount(
            data.fszc.media_count ?? 0,
          )} media`
        : null;
  }
}

export interface ExportIntentState {
  format: ExportFormatId;
  scopeKind: ExportScopeKind;
  deckId?: string;
  search?: string;
  noteIds?: string[];
  noteGuids?: string[];
  mode?: FszExportMode;
}

/** Translate a shell intent (including the pre-redesign json/csv forms). */
export function exportStateFromIntent(
  intent: TransferExportIntent,
): ExportIntentState {
  if (intent.format === "json") {
    const format: ExportFormatId =
      intent.scopeKind === "collection" ? "fsz" : "fszd";
    return {
      format,
      scopeKind: intent.scopeKind,
      deckId: intent.deckId,
    };
  }
  if (intent.format === "csv") {
    return {
      format: "notes",
      scopeKind: intent.sourceKind === "search" ? "search" : "notes",
    };
  }

  const format = intent.format;
  if (!intent.scope) {
    return {
      format,
      scopeKind: defaultScopeKind(format),
      mode: intent.mode,
    };
  }
  switch (intent.scope.kind) {
    case "collection":
      return {
        format,
        scopeKind: normalizeScopeKind(format, "collection"),
        mode: intent.mode,
      };
    case "deck":
      return {
        format,
        scopeKind: normalizeScopeKind(
          format,
          intent.scope.include_subdecks ? "deck_subtrees" : "deck",
        ),
        deckId: intent.scope.deck_id,
        mode: intent.mode,
      };
    case "search":
      return {
        format,
        scopeKind: normalizeScopeKind(format, "search"),
        search: intent.scope.query,
        mode: intent.mode,
      };
    case "notes":
      if (intent.scope.note_guids && intent.scope.note_guids.length > 0) {
        return {
          format,
          scopeKind: normalizeScopeKind(format, "notes"),
          noteGuids: [...intent.scope.note_guids],
          mode: intent.mode,
        };
      }
      if (intent.scope.note_ids && intent.scope.note_ids.length > 0) {
        return {
          format,
          scopeKind: normalizeScopeKind(format, "browser_selection"),
          noteIds: [...intent.scope.note_ids],
          mode: intent.mode,
        };
      }
      return {
        format,
        scopeKind: normalizeScopeKind(format, "notes"),
        mode: intent.mode,
      };
  }
}
