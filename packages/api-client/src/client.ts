import type { components, paths } from "./generated/schema";

export type ApiPaths = paths;
type Schemas = components["schemas"];

function joinUrl(base: string, path: string): string {
  const normalizedBase = base.replace(/\/+$/, "");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

export type BrowserCounts = Schemas["BrowserCountsOut"];
export type BrowserPageOut = Schemas["BrowserPageOut"];
export type BrowserRowOut = Schemas["BrowserRowOut"];
export type DuplicateGroupOut = Schemas["DuplicateGroupOut"];
export type DuplicateNoteOut = Schemas["DuplicateNoteOut"];
export type DuplicateScanOut = Schemas["DuplicateScanOut"];
export type BrowserSort =
  | "sort_field"
  | "answer"
  | "card"
  | "card_type"
  | "note_type"
  | "deck"
  | "due"
  | "retention"
  | "interval"
  | "first_review"
  | "last_review"
  | "reviews"
  | "postponed"
  | "easyness"
  | "time_average"
  | "none"
  | "state"
  | "reps"
  | "lapses"
  | "difficulty"
  | "stability"
  | "importance"
  | "flag"
  | "added"
  | "edited"
  | "tags"
  | "relevance"
  | "ascending_rsd"
  | "descending_rsd"
  | `field:${string}`;
export type RsdScope = Schemas["RsdScopeSchema"];
export type CreateProposalBatch = Schemas["CreateProposalBatchSchema"];
export type ProposalBatchOut = Schemas["ProposalBatchOut"];
export type ProposalItemOut = Schemas["ProposalItemOut"];
export type InboxSummaryOut = Schemas["InboxSummaryOut"];
export type InboxDeckOut = Schemas["InboxDeckOut"];
export type AutomationTokenOut = Schemas["AutomationTokenOut"];
export type AutomationTokenCreate = Schemas["AutomationTokenCreateSchema"];
export type AutomationTokenCreatedOut = Schemas["AutomationTokenCreatedOut"];
export type SelectionRequest = Schemas["SelectionRequestSchema"];
export type SelectionPageOut = Schemas["SelectionPageOut"];
export type SelectionNoteOut = Schemas["SelectionNoteOut"];
export type CreateTagProposal = Schemas["CreateTagProposalSchema"];
export type CreateUpdateProposal = Schemas["CreateUpdateProposalSchema"];
export type FieldRewrite = Schemas["FieldRewriteSchema"];
export type CreateDeckProposal = Schemas["CreateDeckProposalSchema"];
export type NewDeck = Schemas["NewDeckSchema"];
export type CreateMoveProposal = Schemas["CreateMoveProposalSchema"];
export type RetrievalHitOut = Schemas["RetrievalHitOut"];
export type RetrievalSearchOut = Schemas["RetrievalSearchOut"];
export type RetrievalStatusOut = Schemas["RetrievalStatusOut"];
export type PronunciationStatusOut = Schemas["PronunciationStatusOut"];
export type PronunciationSpeech = Schemas["PronunciationSpeechSchema"];
export type PronunciationCustomWordOut =
  Schemas["PronunciationCustomWordOut"];
export type PronunciationCustomWord =
  Schemas["PronunciationCustomWordSchema"];
export type PronunciationSyllabifyOut =
  Schemas["PronunciationSyllabifyOut"];
export type PronunciationSyllabify =
  Schemas["PronunciationSyllabifySchema"];
export type RetrievalIndexOut = Schemas["RetrievalIndexOut"];
export type RetrievalIndexNotesOut = Schemas["RetrievalIndexNotesOut"];
export type RetrievalSearchRequest = Schemas["RetrievalSearchSchema"];
export type RetrievalSuggestOut = Schemas["RetrievalSuggestOut"];
export type RetrievalSuggestRequest = Schemas["RetrievalSuggestSchema"];
export type RetrievalSuggestedTagOut = Schemas["RetrievalSuggestedTagOut"];
export type RetrievalSuggestedDeckOut = Schemas["RetrievalSuggestedDeckOut"];
export type ProfileStatusOut = Schemas["ProfileStatusOut"];
export type UnlockProfileInput = Schemas["UnlockProfileSchema"];
export type SetProfilePasswordInput = Schemas["SetProfilePasswordSchema"];
export type RemoveProfilePasswordInput = Schemas["RemoveProfilePasswordSchema"];
export type RenameProfileInput = Schemas["RenameProfileSchema"];
export type PrepareProfileDeleteInput = Schemas["PrepareProfileDeleteSchema"];
export type ProfileDeletePrepareOut = Schemas["ProfileDeletePrepareOut"];
export type CardOut = Schemas["CardOut"];
export type CardBulkFlagOut = Schemas["CardBulkFlagOut"];
export type CardBulkUpdateOut = Schemas["CardBulkUpdateOut"];
export type CardBurialOut = Schemas["CardBurialOut"];
export type CardReschedule = Schemas["CardRescheduleSchema"];
export type CardSkip = Schemas["SkipCardSchema"];
export type CardRescheduleOut = Schemas["CardRescheduleOut"];
export type HistoryRescheduleOut = Schemas["HistoryRescheduleOut"];
export type HistoryRescheduleItemOut = Schemas["HistoryRescheduleItemOut"];
export type PresetRescheduleSchema = Schemas["PresetRescheduleSchema"];
export type PresetReschedulePreviewOut =
  Schemas["PresetReschedulePreviewOut"];
export type PresetRescheduleProgressOut =
  Schemas["PresetRescheduleProgressOut"];
export type PresetRescheduleReportOut = Schemas["PresetRescheduleReportOut"];
export type CardRescheduleContextOut = Schemas["CardRescheduleContextOut"];
export type CardFlagBulkUpdate = Schemas["CardFlagBulkUpdateSchema"];
export type CardFlagOut = Schemas["CardFlagOut"];
export type CardFlagRestore = Schemas["CardFlagRestoreSchema"];
export type CardFlagUpdate = Schemas["CardFlagUpdateSchema"];
export type CardImportanceOut = Schemas["CardImportanceOut"];
export type NoteImportanceOut = Schemas["NoteImportanceOut"];
export type CardImportanceUpdate = Schemas["ImportanceUpdateSchema"];
export type NoteImportanceBulkUpdate =
  Schemas["NoteImportanceBulkUpdateSchema"];
export type CardImportanceBulkUpdate =
  Schemas["CardImportanceBulkUpdateSchema"];
export type CardRetentionOut = Schemas["CardRetentionOut"];
export type CardRetentionUpdate = Schemas["CardRetentionUpdateSchema"];
export type CardSuspensionOut = Schemas["CardSuspensionOut"];
export type DeckCounts = Schemas["DeckCountsOut"];
export type DeckCreate = Schemas["DeckCreateSchema"];
export type DeckMove = Schemas["DeckMoveSchema"];
export type DeckOut = Schemas["DeckOut"];
export type DeckDailyLimitsOut = Schemas["DeckDailyLimitsOut"];
export type DeckTodayLimitsUpdate = Schemas["DeckTodayLimitsUpdateSchema"];
export type DeckUpdate = Schemas["DeckUpdateSchema"];
export type GroupCreate = Schemas["GroupCreateSchema"];
export type GroupMembersUpdate = Schemas["GroupMembersUpdateSchema"];
export type GroupOut = Schemas["GroupOut"];
export type GroupUpdate = Schemas["GroupUpdateSchema"];
export type NoteBulkDeckOut = Schemas["NoteBulkDeckOut"];
export type NoteBulkTagsOut = Schemas["NoteBulkTagsOut"];
export type NoteBulkUpdateOut = Schemas["NoteBulkUpdateOut"];
export type NoteCreate = Schemas["NoteCreateSchema"];
export type NoteDeckBulkUpdate = Schemas["NoteDeckBulkUpdateSchema"];
export type NoteDeckRestore = Schemas["NoteDeckRestoreSchema"];
export type NoteMarkedUpdate = Schemas["NoteMarkedUpdateSchema"];
export type NoteOut = Schemas["NoteOut"];
export type NotePageOut = Schemas["NotePageOut"];
export type NoteTagsBulkUpdate = Schemas["NoteTagsBulkUpdateSchema"];
export type NoteTagsOut = Schemas["NoteTagsOut"];
export type NoteTagsRemove = Schemas["NoteTagsRemoveSchema"];
export type NoteTypeOut = Schemas["NoteTypeOut"];
export type NoteTypeDefaultOut = Schemas["NoteTypeDefaultOut"];
export type NoteTypeCreate = Schemas["NoteTypeCreateSchema"];
export type NoteTypeUpdate = Schemas["NoteTypeUpdateSchema"];
export type NoteTypeOptionsUpdate = Schemas["NoteTypeOptionsUpdateSchema"];
export type NoteTypeFieldsUpdate = Schemas["NoteTypeFieldsUpdateSchema"];
export type NoteTypeFieldEdit = Schemas["NoteTypeFieldEditSchema"];
export type NoteTypeFieldOut = Schemas["NoteTypeFieldOut"];
export type NoteTypeTemplatesUpdate = Schemas["NoteTypeTemplatesUpdateSchema"];
export type NoteTypeTemplateEdit = Schemas["NoteTypeTemplateEditSchema"];
export type NoteTypeDocumentOut = Schemas["NoteTypeDocumentOut"];
export type NoteTypeImportInspectOut = Schemas["NoteTypeImportInspectOut"];
export type NoteTypeImport = Schemas["NoteTypeImportSchema"];
export type NoteTypeImportInspect = Schemas["NoteTypeImportInspectSchema"];
export type NoteUpdate = Omit<
  Schemas["NoteUpdateSchema"],
  "change_importance"
> & {
  /**
   * Apply ``importance_tier`` (including null to clear it). The server defaults
   * this to false, so partial note patches may omit it.
   */
  change_importance?: boolean;
};
export type OptionInput = Schemas["OptionInputSchema"];
export type PresetCreate = Schemas["PresetCreateSchema"];
export type PresetOptionsOut = Schemas["PresetOptionsOut"];
export type PresetOptionsUpdate = Schemas["PresetOptionsUpdateSchema"];
export type PresetOptimizationOut = Schemas["PresetOptimizationOut"];
export type PresetOptimizationStatusOut = Schemas["PresetOptimizationStatusOut"];
export type PresetOptimizeResultOut = Schemas["PresetOptimizeResultOut"];
export type PresetOut = Schemas["PresetOut"];
export type PresetUpdate = Schemas["PresetUpdateSchema"];
export type ImportanceLabelOut = Schemas["ImportanceLabelOut"];
export type ImportanceLabelsUpdate = Schemas["ImportanceLabelsUpdateSchema"];
export type SettingsOut = Schemas["SettingsOut"];
export type SettingsUpdate = Schemas["SettingsUpdateSchema"];
export type TagOut = Schemas["TagOut"];
export type WeightProfileCreate = Schemas["WeightProfileCreateSchema"];
export type WeightProfileOut = Schemas["WeightProfileOut"];
export type WeightProfileUpdate = Schemas["WeightProfileUpdateSchema"];
export type ScopeSchema = Schemas["ScopeSchema"];
export type SessionSettingsSchema = Schemas["SessionSettingsSchema"];
export type StartSession = Schemas["StartSessionSchema"];
export type EndSession = Schemas["EndSessionSchema"];
export type SessionSummaryOut = Schemas["SessionSummaryOut"];
export type SessionStateOut = Schemas["SessionStateOut"];
export type SessionDeltaOut = Schemas["SessionDeltaOut"];
export type SessionItemOut = Schemas["SessionItemOut"];
export type SessionCardContentOut = Schemas["SessionCardContentOut"];
export type ReviewStreamOut = Schemas["ReviewStreamOut"];
export type ReviewStreamItemOut = Schemas["ReviewStreamItemOut"];
export type ReviewStreamCountsOut = Schemas["ReviewStreamCountsOut"];
// The generated schema marks fields with a default as required; callers that
// predate the Forced mode must still be able to omit the bypass.
export type SubmitReview = Omit<
  Schemas["SubmitReviewSchema"],
  "bypass_limits"
> & { bypass_limits?: boolean };
export type SubmitReviewOut = Schemas["SubmitReviewOut"];
export type ReviewQueueRequest = Schemas["ReviewQueueSchema"];
export type CramGrade = Schemas["CramGradeSchema"];
export type CramGradeOut = Schemas["CramGradeOut"];
export type UndoReviewOut = Schemas["UndoReviewOut"];
export type PreviewOut = Schemas["PreviewOut"];
export type PreviewOutcomeOut = Schemas["PreviewOutcomeOut"];
export type CardContextOut = Schemas["CardContextOut"];
export type CardStatsOut = Schemas["CardStatsOut"];
export type ReviewLogOut = Schemas["ReviewLogOut"];
export type ReviewHistoryRowOut = Schemas["ReviewHistoryRowOut"];
export type CardFrameOut = Schemas["CardFrameOut"];
export type NextReviewOut = Schemas["NextReviewOut"];
export type ForgettingCurvePointOut = Schemas["ForgettingCurvePointOut"];
export type ForgettingCurveReviewOut = Schemas["ForgettingCurveReviewOut"];
export type ForgettingCurveOut = Schemas["ForgettingCurveOut"];
export type CurveRange = ForgettingCurveOut["range"];
export type CurveMode = ForgettingCurveOut["mode"];
export type StatsSummaryOut = Schemas["StatsSummaryOut"];
export type GraphicsStatsOut = Schemas["GraphicsStatsOut"];
export type StepsStatsOut = Schemas["StepsStatsOut"];
export type OverviewStatsOut = Schemas["OverviewStatsOut"];
export type SimulationForecastRequest = Schemas["SimulationForecastRequest"];
export type SimulationForecastOut = Schemas["SimulationForecastOut"];
export type SimulationRetentionRequest = Schemas["SimulationRetentionRequest"];
export type SimulationRetentionOut = Schemas["SimulationRetentionOut"];
export type RevisionSimulationCreate = Schemas["RevisionSimulationCreate"];
export type RevisionSimulationAcceptedOut =
  Schemas["RevisionSimulationAcceptedOut"];
export type RevisionSimulationJobOut = Schemas["RevisionSimulationJobOut"];
export type RevisionSimulationDefaultsOut =
  Schemas["RevisionSimulationDefaultsOut"];
export type RevisionSimulationDefaultSave =
  Schemas["RevisionSimulationDefaultSave"];
export type RevisionSimulationSavedOut = Schemas["RevisionSimulationSavedOut"];
export type RevisionSimulationSavedSourceOut =
  Schemas["RevisionSimulationSavedSourceOut"];
export type RevisionSimulationErrorOut = Schemas["RevisionSimulationErrorOut"];
export type PresentationOut = Schemas["PresentationOut"];
export type ServePresentation = Schemas["ServePresentationSchema"];
export type AnswerPresentation = Schemas["AnswerPresentationSchema"];
export type AddAhead = Schemas["AddAheadSchema"];
export type ImportInspect = Schemas["ImportInspectSchema"];
export type CsvInspectOut = Schemas["CsvInspectOut"];
export type LibraryJsonInspectOut = Schemas["LibraryJsonInspectOut"];
export type ImportInspectOut = CsvInspectOut | LibraryJsonInspectOut;
export type FileInspectOut =
  | CsvInspectOut
  | LibraryJsonInspectOut
  | FszInspectOut
  | FszcInspectOut;
export type ImportReport = Schemas["ImportReportOut"];
export type CsvImport = Schemas["CsvImportSchema"];
export type NotesTableRequest = Schemas["NotesTableRequest"];
export type CardsTableRequest = Schemas["CardsTableRequest"];
export type TableSummary = Schemas["TableSummaryOut"];
export type SplitSetPart = Schemas["SplitSetPartOut"];
export type SplitSet = Schemas["SplitSetOut"];
export type SetBegin = Schemas["SetBeginOut"];
export type SetStaged = Schemas["SetStagedOut"];
export type LibraryJsonImport = Schemas["LibraryJsonImportSchema"];
export type FszcInspectOut = Schemas["FszcInspectOut"];
export type FszcProgress = Schemas["FszcProgressOut"];
export type FszExportMode = "full" | "fresh";
export type FszSummary = Schemas["FszSummaryOut"];
export type FszInspectOut = Schemas["FszInspectOut"];
export type FszcExportSummary = Schemas["FszcExportSummaryOut"];
export type FszcExportSummaryRequest =
  Schemas["FszcExportSummaryRequest"];
export type FszImportOptions = {
  mode?: "auto" | "restore" | "merge";
  existing_notes?: "update" | "ignore" | "duplicate";
  match_scope?: "notetype" | "notetype_and_deck";
  tag_all?: string[];
  tag_updated?: string[];
  include_learning_progress?: boolean;
  notes_update?: "newer" | "always" | "never" | null;
  note_types_update?: "newer" | "always" | "never";
};
export type FszProgress = Schemas["FszcProgressOut"];
export type FszcImportOptions = {
  note_type: string;
  deck_id: string;
  existing_notes?: "update" | "ignore" | "duplicate";
  match_scope?: "notetype" | "notetype_and_deck";
  tag_all?: string[];
  tag_updated?: string[];
  default_importance?: "a" | "b" | "c";
  default_retention?: number | null;
  source?: string | null;
  replace_existing_source?: boolean;
};
export type AuthConfig = Schemas["AuthConfigOut"];
export type AuthUser = Schemas["UserOut"];
export type AuthToken = Schemas["AuthTokenOut"];
export type StorageKey = Schemas["StorageKeyOut"];
export type RegisterInput = Schemas["RegisterSchema"];
export type LoginInput = Schemas["LoginSchema"];
export type BackupOut = Schemas["BackupOut"];
export type BackupListOut = Schemas["BackupListOut"];
export type CreateBackup = Schemas["CreateBackupSchema"];
export type BackupSettingsOut = Schemas["BackupSettingsOut"];
export type BackupSettingsUpdateOut = Schemas["BackupSettingsUpdateOut"];
export type UpdateBackupSettings = Schemas["UpdateBackupSettingsSchema"];
export type BackupExportOut = Schemas["BackupExportOut"];
export type ExportBackup = Schemas["ExportBackupSchema"];
export type BackupValidationOut = Schemas["BackupValidationOut"];
export type ValidateBackup = Schemas["ValidateBackupSchema"];
export type ExternalReminderOut = Schemas["ExternalReminderOut"];
export type ExternalReminderSettingsOut =
  Schemas["ExternalReminderSettingsOut"];
export type ExternalReminderStatusOut =
  Schemas["ExternalReminderStatusOut"];
export type UpdateExternalReminder = Schemas["UpdateExternalReminderSchema"];
export type MediaOut = Schemas["MediaOut"];
export type MediaListItemOut = Schemas["MediaListItemOut"];
export type MediaListOut = Schemas["MediaListOut"];
export type MediaDetailOut = Schemas["MediaDetailOut"];
export type MediaUsageNoteOut = Schemas["MediaUsageNoteOut"];
export type MediaKindCountsOut = Schemas["MediaKindCountsOut"];
export type MediaBulkDeleteOut = Schemas["MediaBulkDeleteOut"];
export type MediaBulkDeleteInput = Schemas["MediaBulkDeleteSchema"];
export type MediaTagCountOut = Schemas["MediaTagCountOut"];
export type MediaTagSuggestionOut = Schemas["MediaTagSuggestionOut"];
export type MediaTagSuggestionsOut = Schemas["MediaTagSuggestionsOut"];
export type MediaUpdateInput = Schemas["MediaUpdateSchema"];
export type MediaBulkTagsInput = Schemas["MediaBulkTagsSchema"];
export type MediaBulkTagsOut = Schemas["MediaBulkTagsOut"];
export type MediaTagRenameInput = Schemas["MediaTagRenameSchema"];
export type MediaTagRenameOut = Schemas["MediaTagRenameOut"];
export type MediaTagDeleteInput = Schemas["MediaTagDeleteSchema"];
export type MediaTagDeleteOut = Schemas["MediaTagDeleteOut"];
export type MediaRestoreOut = Schemas["MediaRestoreOut"];
export type MediaPurgeOut = Schemas["MediaPurgeOut"];
export type MediaEmptyRecycleOut = Schemas["MediaEmptyRecycleOut"];
export type RecycleBinEntryOut = Schemas["RecycleBinEntryOut"];
export type RecycleBinPageOut = Schemas["RecycleBinPageOut"];
export type RecycleBinRestoreOut = Schemas["RecycleBinRestoreOut"];
export type RecycleBinPurgeOut = Schemas["RecycleBinPurgeOut"];
export type RecycleBinEmptyOut = Schemas["RecycleBinEmptyOut"];
export type RecycleBinKind = "all" | "notes" | "cards" | "documents";
export type DocumentOut = Schemas["DocumentOut"];
export type DocumentSummaryOut = Schemas["DocumentSummaryOut"];
export type DocumentCreate = Schemas["DocumentCreateSchema"];
export type DocumentUpdate = Schemas["DocumentUpdateSchema"];
export type DocumentFolderOut = Schemas["DocumentFolderOut"];
export type DocumentFolderCreate = Schemas["DocumentFolderCreateSchema"];
export type DocumentFolderUpdate = Schemas["DocumentFolderUpdateSchema"];

export interface RecycleBinListOptions {
  kind?: RecycleBinKind;
  q?: string;
  limit?: number;
  offset?: number;
}

export interface MediaDeleteUnusedOptions {
  kind?: MediaKindFilter;
  q?: string;
  tags?: string[];
}

export type MediaKind = "image" | "audio" | "video" | "other";
export type MediaKindFilter = "all" | "image" | "audio" | "video";
export type MediaUsageFilter = "all" | "used" | "unused";
export type MediaSort =
  | "created"
  | "deleted"
  | "name"
  | "kind"
  | "size"
  | "usage"
  | "dimensions";
export type SortDirection = "asc" | "desc";

export interface MediaListOptions {
  kind?: MediaKindFilter;
  usage?: MediaUsageFilter;
  q?: string;
  tags?: string[];
  deleted?: boolean;
  sort?: MediaSort;
  direction?: SortDirection;
  limit?: number;
  offset?: number;
}

export interface HealthResponse {
  status: string;
  database: string;
  fsrs_core_version: string;
  library_file: string;
}

export interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export class FsrsCardsApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "FsrsCardsApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ListNotesOptions {
  deckId?: string;
  limit?: number;
  cursor?: string;
}

export interface BrowserRsdOptions {
  /** Local study day, `YYYY-MM-DD`. */
  date: string;
  /** Lower recall fraction bound, 0..1. */
  min?: number | null;
  /** Upper recall fraction bound, 0..1. */
  max?: number | null;
  /** `include` matches estimates in range; `exclude` also matches nulls. */
  mode?: "include" | "exclude";
}

export interface BrowserSearchOptions {
  query?: string;
  sort?: BrowserSort;
  direction?: "asc" | "desc";
  limit?: number;
  offset?: number;
  /** Restrict rows to these notes; used to project semantic note hits onto cards. */
  noteIds?: string[];
  /** Match text exactly instead of folding case. */
  caseSensitive?: boolean;
  /** Derived RSD scope beside the query, never part of the grammar. */
  rsd?: BrowserRsdOptions | null;
  /** Abort a superseded search so a stale response cannot land. */
  signal?: AbortSignal;
}

export interface BrowserCountsOptions {
  query?: string;
  /** Match text exactly instead of folding case. */
  caseSensitive?: boolean;
  /** Derived RSD scope; counts follow the same scope as the card list. */
  rsd?: BrowserRsdOptions | null;
}

export interface FindBrowserDuplicatesOptions {
  noteTypeId: string;
  /** Field name whose normalized value identifies a duplicate. */
  field: string;
  /** Maximum duplicate groups returned (default 50). */
  limit?: number;
  /** Maximum notes returned per group (default 10). */
  memberLimit?: number;
  /** Abort a superseded scan so a stale response cannot land. */
  signal?: AbortSignal;
}

export interface StatsRangeOptions {
  fromDay?: string;
  toDay?: string;
}

export interface GraphicsStatsOptions {
  deckId?: string | null;
  search?: string;
  history?: "12m" | "all";
  futureWindow?: "1m" | "3m" | "1y" | "all";
  includeBacklog?: boolean;
  reviewsWindow?: "1m" | "3m" | "1y" | "all";
  reviewsMeasure?: "count" | "time";
  intervalsRange?: "1m" | "50" | "95" | "all";
  stabilityRange?: "1m" | "50" | "95" | "all";
  hourlyWindow?: "1m" | "3m" | "1y";
  buttonsWindow?: "1m" | "3m" | "1y";
  addedWindow?: "1m" | "3m" | "1y" | "all";
}

export interface StepsStatsOptions {
  scope?: "preset" | "collection";
  presetId?: string;
  range?: "1m" | "1y" | "all";
  desiredRetention?: number;
}

export type ExportScope =
  | { kind: "collection" }
  | { kind: "deck"; deck_id: string; include_subdecks?: boolean }
  | { kind: "search"; query: string; rsd?: RsdScope | null }
  | { kind: "notes"; note_guids?: string[]; note_ids?: string[] };

export type DeckExportScope =
  | { kind: "deck"; deck_id: string; include_subdecks?: boolean }
  | { kind: "search"; query: string; rsd?: RsdScope | null }
  | { kind: "notes"; note_guids?: string[]; note_ids?: string[] };

export type CsvExportScope =
  | { kind: "collection" }
  | { kind: "deck"; deck_id: string; include_subdecks?: boolean }
  | { kind: "search"; query: string; rsd?: RsdScope | null }
  | { kind: "notes"; note_guids?: string[]; note_ids?: string[] };

export interface FsrsCardsClient {
  getHealth(): Promise<HealthResponse>;

  getAuthConfig(): Promise<AuthConfig>;
  register(body: RegisterInput): Promise<AuthToken>;
  login(body: LoginInput): Promise<AuthToken>;
  me(): Promise<AuthUser>;
  getStorageKey(): Promise<StorageKey>;
  logout(): Promise<void>;

  getProfileStatus(): Promise<ProfileStatusOut>;
  unlockProfile(body: UnlockProfileInput): Promise<ProfileStatusOut>;
  setProfilePassword(body: SetProfilePasswordInput): Promise<ProfileStatusOut>;
  removeProfilePassword(
    body: RemoveProfilePasswordInput,
  ): Promise<ProfileStatusOut>;
  renameProfile(body: RenameProfileInput): Promise<ProfileStatusOut>;
  prepareProfileDelete(
    body: PrepareProfileDeleteInput,
  ): Promise<ProfileDeletePrepareOut>;

  listBackups(): Promise<BackupListOut>;
  createBackup(body: CreateBackup): Promise<BackupOut>;
  getBackupSettings(): Promise<BackupSettingsOut>;
  updateBackupSettings(
    body: UpdateBackupSettings,
  ): Promise<BackupSettingsUpdateOut>;
  exportBackup(body: ExportBackup): Promise<BackupExportOut>;
  validateBackup(body: ValidateBackup): Promise<BackupValidationOut>;
  getExternalReminder(): Promise<ExternalReminderOut>;
  updateExternalReminder(
    body: UpdateExternalReminder,
  ): Promise<ExternalReminderOut>;
  snoozeExternalReminder(): Promise<ExternalReminderOut>;

  listMedia(
    options?: MediaListOptions,
    request?: { signal?: AbortSignal },
  ): Promise<MediaListOut>;
  uploadMedia(file: File): Promise<MediaOut>;
  getMedia(
    mediaId: string,
    options?: { signal?: AbortSignal; includeDeleted?: boolean },
  ): Promise<MediaDetailOut>;
  getMediaContent(
    mediaId: string,
    options?: { signal?: AbortSignal },
  ): Promise<Blob>;
  updateMedia(
    mediaId: string,
    input: MediaUpdateInput,
  ): Promise<MediaDetailOut>;
  suggestMediaTags(
    mediaId: string,
    options?: {
      limit?: number;
      semantic?: boolean;
      semanticMinScore?: number;
      semanticLimit?: number;
      noteLimit?: number;
      signal?: AbortSignal;
    },
  ): Promise<MediaTagSuggestionsOut>;
  listMediaTags(): Promise<MediaTagCountOut[]>;
  bulkTagMedia(input: MediaBulkTagsInput): Promise<MediaBulkTagsOut>;
  renameMediaTag(input: MediaTagRenameInput): Promise<MediaTagRenameOut>;
  deleteMediaTag(input: MediaTagDeleteInput): Promise<MediaTagDeleteOut>;
  deleteMedia(mediaId: string): Promise<void>;
  bulkDeleteMedia(mediaIds: string[]): Promise<MediaBulkDeleteOut>;
  restoreMedia(mediaIds: string[]): Promise<MediaRestoreOut>;
  purgeMedia(mediaIds: string[]): Promise<MediaPurgeOut>;
  emptyMediaRecycle(): Promise<MediaEmptyRecycleOut>;
  listRecycleBin(
    options?: RecycleBinListOptions,
    request?: { signal?: AbortSignal },
  ): Promise<RecycleBinPageOut>;
  restoreRecycleNotes(noteIds: string[]): Promise<RecycleBinRestoreOut>;
  purgeRecycleNotes(noteIds: string[]): Promise<RecycleBinPurgeOut>;
  restoreRecycleCards(
    cardDefinitionIds: string[],
  ): Promise<RecycleBinRestoreOut>;
  purgeRecycleCards(
    cardDefinitionIds: string[],
  ): Promise<RecycleBinPurgeOut>;
  restoreRecycleDocuments(
    documentIds: string[],
  ): Promise<RecycleBinRestoreOut>;
  purgeRecycleDocuments(
    documentIds: string[],
  ): Promise<RecycleBinPurgeOut>;
  emptyRecycleBin(): Promise<RecycleBinEmptyOut>;
  listDocuments(request?: {
    signal?: AbortSignal;
  }): Promise<DocumentSummaryOut[]>;
  createDocument(body: DocumentCreate): Promise<DocumentOut>;
  getDocument(documentId: string): Promise<DocumentOut>;
  updateDocument(
    documentId: string,
    body: DocumentUpdate,
  ): Promise<DocumentOut>;
  deleteDocument(documentId: string): Promise<void>;
  listDocumentFolders(request?: {
    signal?: AbortSignal;
  }): Promise<DocumentFolderOut[]>;
  createDocumentFolder(
    body: DocumentFolderCreate,
  ): Promise<DocumentFolderOut>;
  updateDocumentFolder(
    folderId: string,
    body: DocumentFolderUpdate,
  ): Promise<DocumentFolderOut>;
  deleteDocumentFolder(folderId: string): Promise<void>;
  deleteUnusedMedia(
    input?: MediaDeleteUnusedOptions,
  ): Promise<MediaBulkDeleteOut>;

  listNoteTypes(): Promise<NoteTypeOut[]>;
  listDefaultNoteTypes(): Promise<NoteTypeDefaultOut[]>;
  createNoteType(body: NoteTypeCreate): Promise<NoteTypeOut>;
  renameNoteType(noteTypeId: string, body: NoteTypeUpdate): Promise<NoteTypeOut>;
  updateNoteTypeOptions(
    noteTypeId: string,
    body: NoteTypeOptionsUpdate,
  ): Promise<NoteTypeOut>;
  updateNoteTypeFields(
    noteTypeId: string,
    body: NoteTypeFieldsUpdate,
  ): Promise<NoteTypeOut>;
  updateNoteTypeTemplates(
    noteTypeId: string,
    body: NoteTypeTemplatesUpdate,
  ): Promise<NoteTypeOut>;
  deleteNoteType(noteTypeId: string): Promise<void>;
  restoreNoteType(noteTypeId: string): Promise<NoteTypeOut>;
  exportNoteType(noteTypeId: string): Promise<NoteTypeDocumentOut>;
  inspectNoteTypeImport(
    body: NoteTypeImportInspect,
  ): Promise<NoteTypeImportInspectOut>;
  importNoteType(body: NoteTypeImport): Promise<NoteTypeOut>;

  listDecks(): Promise<DeckOut[]>;
  getDeckCounts(): Promise<DeckCounts[]>;
  createDeck(body: DeckCreate): Promise<DeckOut>;
  updateDeck(deckId: string, body: DeckUpdate): Promise<DeckOut>;
  getDeckTodayLimits(deckId: string): Promise<DeckDailyLimitsOut>;
  setDeckTodayLimits(
    deckId: string,
    body: DeckTodayLimitsUpdate,
  ): Promise<DeckDailyLimitsOut>;
  clearDeckTodayLimits(deckId: string): Promise<void>;
  moveDeck(deckId: string, body: DeckMove): Promise<DeckOut>;
  deleteDeck(deckId: string): Promise<void>;

  listNotes(options?: ListNotesOptions): Promise<NotePageOut>;
  searchBrowserCards(options?: BrowserSearchOptions): Promise<BrowserPageOut>;
  findBrowserDuplicates(
    options: FindBrowserDuplicatesOptions,
  ): Promise<DuplicateScanOut>;
  getBrowserCounts(options?: BrowserCountsOptions): Promise<BrowserCounts>;
  createNote(body: NoteCreate): Promise<NoteOut>;
  getNote(noteId: string): Promise<NoteOut>;
  updateNote(noteId: string, body: NoteUpdate): Promise<NoteOut>;
  deleteNote(noteId: string): Promise<void>;
  buryNote(noteId: string): Promise<void>;
  suspendNote(noteId: string): Promise<void>;
  unsuspendNote(noteId: string): Promise<void>;
  setNoteMarked(noteId: string, body: NoteMarkedUpdate): Promise<NoteTagsOut>;
  deleteCard(cardId: string): Promise<void>;
  deleteCardDefinition(cardDefinitionId: string): Promise<void>;
  getCardSuspension(cardId: string): Promise<CardSuspensionOut>;
  suspendCard(cardId: string): Promise<void>;
  unsuspendCard(cardId: string): Promise<void>;
  getCardFlag(cardId: string): Promise<CardFlagOut>;
  setCardFlag(cardId: string, body: CardFlagUpdate): Promise<CardFlagOut>;
  setCardFlags(body: CardFlagBulkUpdate): Promise<CardBulkFlagOut>;
  restoreCardFlags(body: CardFlagRestore): Promise<CardBulkUpdateOut>;
  moveNotesToDeck(body: NoteDeckBulkUpdate): Promise<NoteBulkDeckOut>;
  restoreNotesDeck(body: NoteDeckRestore): Promise<NoteBulkUpdateOut>;
  addTagsToNotes(body: NoteTagsBulkUpdate): Promise<NoteBulkTagsOut>;
  removeTagsFromNotes(body: NoteTagsRemove): Promise<NoteBulkUpdateOut>;
  getCardBurial(cardId: string): Promise<CardBurialOut>;
  buryCard(cardId: string): Promise<void>;
  unburyCard(cardId: string): Promise<void>;
  skipCard(cardId: string, body: CardSkip): Promise<void>;
  resetCard(cardId: string): Promise<void>;
  rescheduleCard(cardId: string, body: CardReschedule): Promise<CardRescheduleOut>;
  rescheduleCardsFromHistory(
    cardIds: string[],
  ): Promise<HistoryRescheduleOut>;
  getCardRescheduleContext(cardId: string): Promise<CardRescheduleContextOut>;
  getPresetReschedulePreview(
    presetId: string,
  ): Promise<PresetReschedulePreviewOut>;
  presetReschedule(
    presetId: string,
    body: PresetRescheduleSchema,
  ): Promise<PresetRescheduleReportOut>;
  getPresetRescheduleProgress(
    presetId: string,
    progressId: string,
  ): Promise<PresetRescheduleProgressOut>;
  cancelPresetReschedule(
    presetId: string,
    progressId: string,
  ): Promise<PresetRescheduleProgressOut>;

  listTags(): Promise<TagOut[]>;

  createAssistantProposal(body: CreateProposalBatch): Promise<ProposalBatchOut>;
  listAssistantProposals(options?: {
    status?: string;
    deckId?: string;
    limit?: number;
  }): Promise<ProposalBatchOut[]>;
  getAssistantProposal(batchId: string): Promise<ProposalBatchOut>;
  approveAssistantProposal(batchId: string): Promise<ProposalBatchOut>;
  rejectAssistantProposal(batchId: string): Promise<ProposalBatchOut>;
  undoAssistantProposal(batchId: string): Promise<ProposalBatchOut>;
  getAssistantInboxSummary(): Promise<InboxSummaryOut>;
  getAssistantSelection(body: SelectionRequest): Promise<SelectionPageOut>;
  createAssistantTagProposal(
    body: CreateTagProposal,
  ): Promise<ProposalBatchOut>;
  createAssistantUpdateProposal(
    body: CreateUpdateProposal,
  ): Promise<ProposalBatchOut>;
  createAssistantDeckProposal(
    body: CreateDeckProposal,
  ): Promise<ProposalBatchOut>;
  createAssistantMoveProposal(
    body: CreateMoveProposal,
  ): Promise<ProposalBatchOut>;

  listAutomationTokens(): Promise<AutomationTokenOut[]>;
  createAutomationToken(
    body: AutomationTokenCreate,
  ): Promise<AutomationTokenCreatedOut>;
  revokeAutomationToken(tokenId: string): Promise<void>;

  getRetrievalStatus(): Promise<RetrievalStatusOut>;
  searchRetrieval(
    body: RetrievalSearchRequest,
    options?: { signal?: AbortSignal },
  ): Promise<RetrievalSearchOut>;
  suggestRetrieval(body: RetrievalSuggestRequest): Promise<RetrievalSuggestOut>;
  indexRetrievalBatch(limit?: number): Promise<RetrievalIndexOut>;
  indexRetrievalNotes(noteIds: string[]): Promise<RetrievalIndexNotesOut>;
  rebuildRetrievalIndex(): Promise<RetrievalStatusOut>;

  getPronunciationStatus(): Promise<PronunciationStatusOut>;
  synthesizePronunciation(
    body: PronunciationSpeech,
    options?: { signal?: AbortSignal },
  ): Promise<Blob>;
  listPronunciationCustomWords(): Promise<PronunciationCustomWordOut[]>;
  savePronunciationCustomWord(
    body: PronunciationCustomWord,
  ): Promise<PronunciationCustomWordOut>;
  deletePronunciationCustomWord(word: string): Promise<void>;
  syllabifyPronunciation(
    body: PronunciationSyllabify,
  ): Promise<PronunciationSyllabifyOut>;

  listPresets(): Promise<PresetOut[]>;
  createPreset(body: PresetCreate): Promise<PresetOut>;
  updatePreset(presetId: string, body: PresetUpdate): Promise<PresetOut>;
  deletePreset(presetId: string): Promise<void>;
  getPresetOptions(presetId: string): Promise<PresetOptionsOut>;
  updatePresetOptions(
    presetId: string,
    body: PresetOptionsUpdate,
  ): Promise<PresetOptionsOut>;
  listPresetOptimizations(): Promise<PresetOptimizationOut[]>;
  listPresetOptimizationStatus(): Promise<PresetOptimizationStatusOut[]>;
  optimizePreset(presetId: string): Promise<PresetOptimizeResultOut>;
  optimizeAllPresets(): Promise<PresetOptimizeResultOut[]>;

  getSettings(): Promise<SettingsOut>;
  updateSettings(body: SettingsUpdate): Promise<SettingsOut>;

  listImportanceLabels(): Promise<ImportanceLabelOut[]>;
  saveImportanceLabels(body: ImportanceLabelsUpdate): Promise<ImportanceLabelOut[]>;
  getCardImportance(cardId: string): Promise<CardImportanceOut>;
  setCardImportance(
    cardId: string,
    body: CardImportanceUpdate,
  ): Promise<CardImportanceOut>;
  getNoteImportance(noteId: string): Promise<NoteImportanceOut>;
  setNoteImportance(
    noteId: string,
    body: CardImportanceUpdate,
  ): Promise<NoteImportanceOut>;
  bulkSetNoteImportance(
    body: NoteImportanceBulkUpdate,
  ): Promise<NoteBulkUpdateOut>;
  bulkSetCardImportance(
    body: CardImportanceBulkUpdate,
  ): Promise<CardBulkUpdateOut>;
  getCardRetention(cardId: string): Promise<CardRetentionOut>;
  setCardRetention(
    cardId: string,
    body: CardRetentionUpdate,
  ): Promise<CardRetentionOut>;

  listGroups(): Promise<GroupOut[]>;
  createGroup(body: GroupCreate): Promise<GroupOut>;
  getGroup(groupId: string): Promise<GroupOut>;
  updateGroup(groupId: string, body: GroupUpdate): Promise<GroupOut>;
  deleteGroup(groupId: string): Promise<void>;
  setGroupMembers(groupId: string, body: GroupMembersUpdate): Promise<GroupOut>;

  listWeightProfiles(): Promise<WeightProfileOut[]>;
  createWeightProfile(body: WeightProfileCreate): Promise<WeightProfileOut>;
  updateWeightProfile(
    profileId: string,
    body: WeightProfileUpdate,
  ): Promise<WeightProfileOut>;
  deleteWeightProfile(profileId: string): Promise<void>;

  startSession(body: StartSession): Promise<SessionStateOut>;
  getActiveSession(): Promise<SessionStateOut | null>;
  listSessions(limit?: number, deleted?: boolean): Promise<SessionSummaryOut[]>;
  getSession(
    sessionId: string,
    includeDeleted?: boolean,
  ): Promise<SessionStateOut>;
  endSession(sessionId: string, body?: EndSession): Promise<SessionStateOut>;
  pauseSession(sessionId: string): Promise<SessionStateOut>;
  resumeSession(sessionId: string): Promise<SessionStateOut>;
  deleteSession(sessionId: string): Promise<void>;
  restoreSession(sessionId: string): Promise<void>;
  purgeSession(sessionId: string): Promise<void>;
  skipSessionItem(itemId: string): Promise<SessionStateOut>;
  addAhead(sessionId: string, body: AddAhead): Promise<SessionStateOut>;
  getReviewQueue(options?: {
    deckId?: string | null;
    includeNew?: boolean;
    limit?: number;
  }): Promise<ReviewStreamOut>;
  getAdHocReviewQueue(body: ReviewQueueRequest): Promise<ReviewStreamOut>;
  gradeCram(body: CramGrade): Promise<CramGradeOut>;
  submitReview(
    body: SubmitReview,
    include?: "full" | "delta",
  ): Promise<SubmitReviewOut>;
  undoReview(logId: string): Promise<UndoReviewOut>;
  previewReview(cardId: string): Promise<PreviewOut>;
  getCardHistory(cardId: string, limit?: number): Promise<ReviewHistoryRowOut[]>;
  getNextReview(cardId: string): Promise<NextReviewOut>;
  getCardForgettingCurve(
    cardId: string,
    range?: CurveRange,
    mode?: CurveMode,
    options?: { signal?: AbortSignal },
  ): Promise<ForgettingCurveOut>;
  getReviewCardContext(cardId: string): Promise<CardContextOut>;
  getReviewCardContent(cardId: string): Promise<SessionCardContentOut>;
  getStatsSummary(options?: StatsRangeOptions): Promise<StatsSummaryOut>;
  getGraphicsStats(options?: GraphicsStatsOptions): Promise<GraphicsStatsOut>;
  getStepsStats(options: StepsStatsOptions): Promise<StepsStatsOut>;
  getOverviewStats(
    deckId?: string | null,
    query?: string | null,
    allTime?: boolean,
  ): Promise<OverviewStatsOut>;

  simulationForecast(
    body: SimulationForecastRequest,
  ): Promise<SimulationForecastOut>;
  simulationRetention(
    body: SimulationRetentionRequest,
  ): Promise<SimulationRetentionOut>;

  getRevisionSimulationDefaults(): Promise<RevisionSimulationDefaultsOut>;
  saveRevisionSimulationDefault(
    source: "profile" | "synthetic",
    body: RevisionSimulationDefaultSave,
  ): Promise<RevisionSimulationDefaultsOut>;
  clearRevisionSimulationDefault(
    source: "profile" | "synthetic",
  ): Promise<RevisionSimulationDefaultsOut>;
  createRevisionSimulation(
    body: RevisionSimulationCreate,
  ): Promise<RevisionSimulationAcceptedOut>;
  getRevisionSimulation(jobId: string): Promise<RevisionSimulationJobOut>;
  cancelRevisionSimulation(
    jobId: string,
  ): Promise<RevisionSimulationJobOut>;

  servePresentation(body: ServePresentation): Promise<PresentationOut>;
  getPresentation(presentationId: string): Promise<PresentationOut>;
  answerPresentation(
    presentationId: string,
    body: AnswerPresentation,
  ): Promise<PresentationOut>;

  exportJson(options?: {
    scope?: ExportScope;
  }): Promise<Record<string, unknown>>;
  exportCsv(options: {
    scope: CsvExportScope;
    noteType?: string;
    delimiter?: "\t" | "|";
    format?: "qa" | "simple";
    includeGuid?: boolean;
  }): Promise<string>;
  exportNotesTable(body: NotesTableRequest): Promise<string>;
  notesTableSummary(body: NotesTableRequest): Promise<TableSummary>;
  exportCardsTable(body: CardsTableRequest): Promise<string>;
  cardsTableSummary(body: CardsTableRequest): Promise<TableSummary>;
  inspectImport(body: ImportInspect): Promise<ImportInspectOut>;
  inspectImportFile(
    file: File,
    options?: {
      noteType?: string;
      delimiter?: "\t" | "|";
      hasHeader?: boolean;
    },
  ): Promise<FileInspectOut>;
  beginImportSet(file: File): Promise<SetBegin>;
  addImportSetPart(setId: string, file: File): Promise<SetStaged>;
  getImportSet(setId: string): Promise<SetStaged>;
  commitImportSet(
    setId: string,
    options: string,
    progressId?: string,
    signal?: AbortSignal,
  ): Promise<ImportReport>;
  deleteImportSet(setId: string): Promise<void>;
  getImportReport(reportId: string): Promise<ImportReport>;
  getImportReportLog(reportId: string): Promise<string>;
  importCsv(body: CsvImport): Promise<ImportReport>;
  importLibraryJson(body: LibraryJsonImport): Promise<ImportReport>;
  inspectFszc(file: File): Promise<FszcInspectOut>;
  importFszc(
    file: File,
    options: FszcImportOptions,
    progressId?: string,
  ): Promise<ImportReport>;
  getFszcProgress(progressId: string): Promise<FszcProgress>;
  cancelFszcProgress(progressId: string): Promise<FszcProgress>;
  fszSummary(mode?: FszExportMode): Promise<FszSummary>;
  exportFsz(
    options: {
      mode: FszExportMode;
      includeMedia: boolean;
      includePresets?: boolean;
      progressId?: string;
    },
    signal?: AbortSignal,
  ): Promise<Response>;
  getFszProgress(progressId: string): Promise<FszProgress>;
  cancelFszExport(progressId: string): Promise<FszProgress>;
  inspectFsz(file: File): Promise<FszInspectOut>;
  importFsz(
    file: File,
    options: FszImportOptions,
    progressId?: string,
  ): Promise<ImportReport>;
  getFszImportProgress(progressId: string): Promise<FszProgress>;
  cancelFszImport(progressId: string): Promise<FszProgress>;
  exportFszd(
    options: {
      scope: DeckExportScope;
      mode: FszExportMode;
      includeMedia: boolean;
      includePresets?: boolean;
      progressId?: string;
    },
    signal?: AbortSignal,
  ): Promise<Response>;
  exportFszc(
    options: {
      scope: CsvExportScope;
      qbankId: string;
      year: string;
      deckPath?: string | null;
      includeMedia?: boolean;
      progressId?: string;
    },
    signal?: AbortSignal,
  ): Promise<Response>;
  getFszcExportProgress(progressId: string): Promise<FszProgress>;
  cancelFszcExport(progressId: string): Promise<FszProgress>;
  fszcExportSummary(
    body: FszcExportSummaryRequest,
  ): Promise<FszcExportSummary>;
  getFszdProgress(progressId: string): Promise<FszProgress>;
  cancelFszdExport(progressId: string): Promise<FszProgress>;
  inspectFszd(file: File): Promise<FszInspectOut>;
  importFszd(
    file: File,
    options: FszImportOptions,
    progressId?: string,
  ): Promise<ImportReport>;
  getFszdImportProgress(progressId: string): Promise<FszProgress>;
  cancelFszdImport(progressId: string): Promise<FszProgress>;
}

export interface ClientOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
  authToken?: string;
  onUnauthorized?: (error: FsrsCardsApiError) => void;
}

/** Serialize a derived RSD scope onto a browser or counts request. */
function appendRsdParams(
  params: URLSearchParams,
  rsd: BrowserRsdOptions | null | undefined,
): void {
  if (!rsd) {
    return;
  }
  params.set("rsd_date", rsd.date);
  if (rsd.min !== undefined && rsd.min !== null) {
    params.set("rsd_min", String(rsd.min));
  }
  if (rsd.max !== undefined && rsd.max !== null) {
    params.set("rsd_max", String(rsd.max));
  }
  if (rsd.mode !== undefined) {
    params.set("rsd_mode", rsd.mode);
  }
}

export function createFsrsCardsClient(options: ClientOptions = {}): FsrsCardsClient {
  const baseUrl = options.baseUrl ?? "/api";
  const fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  const authorization: Record<string, string> = options.authToken
    ? { Authorization: `Bearer ${options.authToken}` }
    : {};

  // Several panels and sidebar sections load the same references on the same
  // event (decks, tags, counts). Sharing an identical in-flight GET keeps the
  // responses and errors identical while issuing one request instead of N.
  const inflight = new Map<string, Promise<unknown>>();

  async function call<T>(path: string, init?: RequestInit): Promise<T> {
    const method = init?.method ?? "GET";
    const dedupe =
      method === "GET" && init?.signal === undefined && init?.body === undefined;
    const key = dedupe
      ? `${path}|${JSON.stringify(init?.headers ?? null)}`
      : "";
    if (dedupe) {
      const existing = inflight.get(key);
      if (existing !== undefined) {
        return existing as Promise<T>;
      }
    }
    const request = (async () => {
      const response = await fetchImpl(joinUrl(baseUrl, path), {
        ...init,
        headers: {
          Accept: "application/json",
          ...authorization,
          ...(init?.headers ?? {}),
        },
      });
      if (!response.ok) {
        const error = await errorFrom(response);
        notifyUnauthorized(response, error);
        throw error;
      }
      if (response.status === 204) {
        return undefined as T;
      }
      return (await response.json()) as T;
    })();
    if (dedupe) {
      inflight.set(key, request);
      void request.finally(() => {
        inflight.delete(key);
      }).catch(() => {});
    }
    return request;
  }

  async function callText(path: string, init?: RequestInit): Promise<string> {
    const response = await fetchImpl(`${baseUrl}${path}`, {
      ...init,
      headers: {
        Accept: "text/csv, text/tab-separated-values",
        ...authorization,
        ...(init?.headers ?? {}),
      },
    });
    if (!response.ok) {
      const error = await errorFrom(response);
      notifyUnauthorized(response, error);
      throw error;
    }
    return response.text();
  }

  async function callBlob(path: string, init?: RequestInit): Promise<Blob> {
    const response = await fetchImpl(`${baseUrl}${path}`, {
      ...init,
      headers: {
        Accept:
          "image/png, image/jpeg, image/webp, image/svg+xml, video/mp4, " +
          "audio/mpeg, audio/wav, audio/mp4, audio/aac, audio/ogg, audio/flac",
        ...authorization,
        ...(init?.headers ?? {}),
      },
    });
    if (!response.ok) {
      const error = await errorFrom(response);
      notifyUnauthorized(response, error);
      throw error;
    }
    return response.blob();
  }

  function notifyUnauthorized(response: Response, error: FsrsCardsApiError): void {
    if (response.status === 401 && options.authToken) {
      options.onUnauthorized?.(error);
    }
  }

  async function errorFrom(response: Response): Promise<FsrsCardsApiError> {
    let code = "http_error";
    let message = response.statusText || "Request failed.";
    let details: unknown;
    try {
      const payload = (await response.json()) as ErrorEnvelope;
      if (payload.error) {
        code = payload.error.code;
        message = payload.error.message;
        details = payload.error.details;
      }
    } catch {
      // Non-JSON error body; keep the status text.
    }
    if (response.status >= 500) {
      return new FsrsCardsApiError(
        response.status,
        code === "http_error" ? "internal_error" : code,
        "The server could not complete the request.",
      );
    }
    return new FsrsCardsApiError(response.status, code, message, details);
  }

  function jsonBody(method: string, body: unknown): RequestInit {
    return {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    };
  }

  return {
    getHealth: () => call<HealthResponse>("/health"),

    getAuthConfig: () => call<AuthConfig>("/v1/auth/config"),
    register: (body) => call<AuthToken>("/v1/auth/register", jsonBody("POST", body)),
    login: (body) => call<AuthToken>("/v1/auth/login", jsonBody("POST", body)),
    me: () => call<AuthUser>("/v1/auth/me"),
    getStorageKey: () => call<StorageKey>("/v1/auth/storage-key"),
    logout: () => call<void>("/v1/auth/logout", { method: "POST" }),

    getProfileStatus: () => call<ProfileStatusOut>("/v1/profiles/status"),
    unlockProfile: (body) =>
      call<ProfileStatusOut>("/v1/profiles/unlock", jsonBody("POST", body)),
    setProfilePassword: (body) =>
      call<ProfileStatusOut>("/v1/profiles/password", jsonBody("PUT", body)),
    removeProfilePassword: (body) =>
      call<ProfileStatusOut>(
        "/v1/profiles/password/remove",
        jsonBody("POST", body),
      ),
    renameProfile: (body) =>
      call<ProfileStatusOut>("/v1/profiles/rename", jsonBody("POST", body)),
    prepareProfileDelete: (body) =>
      call<ProfileDeletePrepareOut>(
        "/v1/profiles/delete/prepare",
        jsonBody("POST", body),
      ),

    listBackups: () => call<BackupListOut>("/v1/maintenance/backups"),
    createBackup: (body) =>
      call<BackupOut>("/v1/maintenance/backups", jsonBody("POST", body)),
    getBackupSettings: () =>
      call<BackupSettingsOut>("/v1/maintenance/backups/settings"),
    updateBackupSettings: (body) =>
      call<BackupSettingsUpdateOut>(
        "/v1/maintenance/backups/settings",
        jsonBody("PUT", body),
      ),
    exportBackup: (body) =>
      call<BackupExportOut>(
        "/v1/maintenance/backups/export",
        jsonBody("POST", body),
      ),
    validateBackup: (body) =>
      call<BackupValidationOut>(
        "/v1/maintenance/backups/validate",
        jsonBody("POST", body),
      ),
    getExternalReminder: () =>
      call<ExternalReminderOut>("/v1/maintenance/backups/reminder"),
    updateExternalReminder: (body) =>
      call<ExternalReminderOut>(
        "/v1/maintenance/backups/reminder",
        jsonBody("PATCH", body),
      ),
    snoozeExternalReminder: () =>
      call<ExternalReminderOut>(
        "/v1/maintenance/backups/reminder/snooze",
        { method: "POST" },
      ),

    listMedia: (options = {}, request) => {
      const params = new URLSearchParams();
      if (options.kind && options.kind !== "all") {
        params.set("kind", options.kind);
      }
      if (options.usage && options.usage !== "all") {
        params.set("usage", options.usage);
      }
      if (options.q) {
        params.set("q", options.q);
      }
      for (const tag of options.tags ?? []) {
        params.append("tags", tag);
      }
      if (options.deleted) {
        params.set("deleted", "true");
      }
      if (options.sort) {
        params.set("sort", options.sort);
      }
      if (options.direction) {
        params.set("direction", options.direction);
      }
      if (options.limit !== undefined) {
        params.set("limit", String(options.limit));
      }
      if (options.offset !== undefined) {
        params.set("offset", String(options.offset));
      }
      const query = params.toString();
      return call<MediaListOut>(`/v1/media${query ? `?${query}` : ""}`, {
        signal: request?.signal,
      });
    },
    uploadMedia: (file) => {
      const form = new FormData();
      form.append("file", file, file.name || "media");
      return call<MediaOut>("/v1/media", { method: "POST", body: form });
    },
    getMedia: (mediaId, options) =>
      call<MediaDetailOut>(
        `/v1/media/${mediaId}${
          options?.includeDeleted ? "?include_deleted=true" : ""
        }`,
        { signal: options?.signal },
      ),
    getMediaContent: (mediaId, options) =>
      callBlob(`/v1/media/${mediaId}/content`, {
        signal: options?.signal,
      }),
    updateMedia: (mediaId, input) =>
      call<MediaDetailOut>(
        `/v1/media/${mediaId}`,
        jsonBody("PATCH", input),
      ),
    suggestMediaTags: (mediaId, options) => {
      const params = new URLSearchParams();
      if (options?.limit !== undefined) {
        params.set("limit", String(options.limit));
      }
      if (options?.semantic !== undefined) {
        params.set("semantic", String(options.semantic));
      }
      if (options?.semanticMinScore !== undefined) {
        params.set("semantic_min_score", String(options.semanticMinScore));
      }
      if (options?.semanticLimit !== undefined) {
        params.set("semantic_limit", String(options.semanticLimit));
      }
      if (options?.noteLimit !== undefined) {
        params.set("note_limit", String(options.noteLimit));
      }
      const query = params.toString();
      return call<MediaTagSuggestionsOut>(
        `/v1/media/${mediaId}/tag-suggestions${query ? `?${query}` : ""}`,
        { signal: options?.signal },
      );
    },
    listMediaTags: () => call<MediaTagCountOut[]>("/v1/media/tags"),
    bulkTagMedia: (input) =>
      call<MediaBulkTagsOut>(
        "/v1/media/bulk-tags",
        jsonBody("POST", input),
      ),
    renameMediaTag: (input) =>
      call<MediaTagRenameOut>(
        "/v1/media/tags/rename",
        jsonBody("POST", input),
      ),
    deleteMediaTag: (input) =>
      call<MediaTagDeleteOut>(
        "/v1/media/tags/delete",
        jsonBody("POST", input),
      ),
    deleteMedia: (mediaId) =>
      call<void>(`/v1/media/${mediaId}`, { method: "DELETE" }),
    bulkDeleteMedia: (mediaIds) =>
      call<MediaBulkDeleteOut>(
        "/v1/media/bulk-delete",
        jsonBody("POST", { media_ids: mediaIds }),
      ),
    restoreMedia: (mediaIds) =>
      call<MediaRestoreOut>(
        "/v1/media/restore",
        jsonBody("POST", { media_ids: mediaIds }),
      ),
    purgeMedia: (mediaIds) =>
      call<MediaPurgeOut>(
        "/v1/media/purge",
        jsonBody("POST", { media_ids: mediaIds }),
      ),
    emptyMediaRecycle: () =>
      call<MediaEmptyRecycleOut>("/v1/media/recycle/empty", {
        method: "POST",
      }),
    listRecycleBin: (options = {}, request) => {
      const params = new URLSearchParams();
      if (options.kind && options.kind !== "all") {
        params.set("kind", options.kind);
      }
      if (options.q) {
        params.set("q", options.q);
      }
      if (options.limit !== undefined) {
        params.set("limit", String(options.limit));
      }
      if (options.offset !== undefined) {
        params.set("offset", String(options.offset));
      }
      const query = params.toString();
      return call<RecycleBinPageOut>(
        `/v1/recycle-bin${query ? `?${query}` : ""}`,
        { signal: request?.signal },
      );
    },
    restoreRecycleNotes: (noteIds) =>
      call<RecycleBinRestoreOut>(
        "/v1/recycle-bin/notes/restore",
        jsonBody("POST", { note_ids: noteIds }),
      ),
    purgeRecycleNotes: (noteIds) =>
      call<RecycleBinPurgeOut>(
        "/v1/recycle-bin/notes/purge",
        jsonBody("POST", { note_ids: noteIds }),
      ),
    restoreRecycleCards: (cardDefinitionIds) =>
      call<RecycleBinRestoreOut>(
        "/v1/recycle-bin/cards/restore",
        jsonBody("POST", { card_definition_ids: cardDefinitionIds }),
      ),
    purgeRecycleCards: (cardDefinitionIds) =>
      call<RecycleBinPurgeOut>(
        "/v1/recycle-bin/cards/purge",
        jsonBody("POST", { card_definition_ids: cardDefinitionIds }),
      ),
    restoreRecycleDocuments: (documentIds) =>
      call<RecycleBinRestoreOut>(
        "/v1/recycle-bin/documents/restore",
        jsonBody("POST", { document_ids: documentIds }),
      ),
    purgeRecycleDocuments: (documentIds) =>
      call<RecycleBinPurgeOut>(
        "/v1/recycle-bin/documents/purge",
        jsonBody("POST", { document_ids: documentIds }),
      ),
    emptyRecycleBin: () =>
      call<RecycleBinEmptyOut>("/v1/recycle-bin/empty", {
        method: "POST",
      }),
    listDocuments: (request) =>
      call<DocumentSummaryOut[]>("/v1/documents", {
        signal: request?.signal,
      }),
    createDocument: (body) =>
      call<DocumentOut>("/v1/documents", jsonBody("POST", body)),
    getDocument: (documentId) =>
      call<DocumentOut>(`/v1/documents/${documentId}`),
    updateDocument: (documentId, body) =>
      call<DocumentOut>(
        `/v1/documents/${documentId}`,
        jsonBody("PATCH", body),
      ),
    deleteDocument: (documentId) =>
      call<void>(`/v1/documents/${documentId}`, { method: "DELETE" }),
    listDocumentFolders: (request) =>
      call<DocumentFolderOut[]>("/v1/document-folders", {
        signal: request?.signal,
      }),
    createDocumentFolder: (body) =>
      call<DocumentFolderOut>(
        "/v1/document-folders",
        jsonBody("POST", body),
      ),
    updateDocumentFolder: (folderId, body) =>
      call<DocumentFolderOut>(
        `/v1/document-folders/${folderId}`,
        jsonBody("PATCH", body),
      ),
    deleteDocumentFolder: (folderId) =>
      call<void>(`/v1/document-folders/${folderId}`, {
        method: "DELETE",
      }),
    deleteUnusedMedia: (input = {}) =>
      call<MediaBulkDeleteOut>(
        "/v1/media/delete-unused",
        jsonBody("POST", {
          kind: input.kind ?? "all",
          q: input.q ?? "",
          tags: input.tags ?? [],
        }),
      ),

    listNoteTypes: () => call<NoteTypeOut[]>("/v1/note-types"),
    listDefaultNoteTypes: () =>
      call<NoteTypeDefaultOut[]>("/v1/note-types/defaults"),
    createNoteType: (body) =>
      call<NoteTypeOut>("/v1/note-types", jsonBody("POST", body)),
    renameNoteType: (noteTypeId, body) =>
      call<NoteTypeOut>(`/v1/note-types/${noteTypeId}`, jsonBody("PATCH", body)),
    updateNoteTypeOptions: (noteTypeId, body) =>
      call<NoteTypeOut>(
        `/v1/note-types/${noteTypeId}/options`,
        jsonBody("PUT", body),
      ),
    updateNoteTypeFields: (noteTypeId, body) =>
      call<NoteTypeOut>(
        `/v1/note-types/${noteTypeId}/fields`,
        jsonBody("PUT", body),
      ),
    updateNoteTypeTemplates: (noteTypeId, body) =>
      call<NoteTypeOut>(
        `/v1/note-types/${noteTypeId}/templates`,
        jsonBody("PUT", body),
      ),
    deleteNoteType: (noteTypeId) =>
      call<void>(`/v1/note-types/${noteTypeId}`, { method: "DELETE" }),
    restoreNoteType: (noteTypeId) =>
      call<NoteTypeOut>(`/v1/note-types/${noteTypeId}/restore`, {
        method: "POST",
      }),
    exportNoteType: (noteTypeId) =>
      call<NoteTypeDocumentOut>(
        `/v1/export/note-type?note_type_id=${encodeURIComponent(noteTypeId)}`,
      ),
    inspectNoteTypeImport: (body) =>
      call<NoteTypeImportInspectOut>(
        "/v1/import/note-type/inspect",
        jsonBody("POST", body),
      ),
    importNoteType: (body) =>
      call<NoteTypeOut>("/v1/import/note-type", jsonBody("POST", body)),

    getBrowserCounts: (options = {}) => {
      const params = new URLSearchParams();
      if (options.query) {
        params.set("query", options.query);
      }
      if (options.caseSensitive) {
        params.set("case_sensitive", "true");
      }
      appendRsdParams(params, options.rsd);
      const query = params.toString();
      return call<BrowserCounts>(
        query ? `/v1/browser/counts?${query}` : "/v1/browser/counts",
      );
    },
    listDecks: () => call<DeckOut[]>("/v1/decks"),
    getDeckCounts: () => call<DeckCounts[]>("/v1/decks/counts"),
    createDeck: (body) => call<DeckOut>("/v1/decks", jsonBody("POST", body)),
    updateDeck: (deckId, body) =>
      call<DeckOut>(`/v1/decks/${deckId}`, jsonBody("PATCH", body)),
    getDeckTodayLimits: (deckId) =>
      call<DeckDailyLimitsOut>(`/v1/decks/${deckId}/daily-limits/today`),
    setDeckTodayLimits: (deckId, body) =>
      call<DeckDailyLimitsOut>(
        `/v1/decks/${deckId}/daily-limits/today`,
        jsonBody("PUT", body),
      ),
    clearDeckTodayLimits: (deckId) =>
      call<void>(`/v1/decks/${deckId}/daily-limits/today`, {
        method: "DELETE",
      }),
    moveDeck: (deckId, body) =>
      call<DeckOut>(`/v1/decks/${deckId}/move`, jsonBody("POST", body)),
    deleteDeck: (deckId) =>
      call<void>(`/v1/decks/${deckId}`, { method: "DELETE" }),

    searchBrowserCards: (options = {}) => {
      const params = new URLSearchParams();
      params.set("query", options.query ?? "");
      params.set("sort", options.sort ?? "sort_field");
      params.set("direction", options.direction ?? "asc");
      params.set("limit", String(options.limit ?? 100));
      params.set("offset", String(options.offset ?? 0));
      for (const noteId of options.noteIds ?? []) {
        params.append("note_ids", noteId);
      }
      if (options.caseSensitive) {
        params.set("case_sensitive", "true");
      }
      appendRsdParams(params, options.rsd);
      return call<BrowserPageOut>(`/v1/browser/cards?${params.toString()}`, {
        signal: options.signal,
      });
    },

    findBrowserDuplicates: (options) => {
      const params = new URLSearchParams();
      params.set("note_type_id", options.noteTypeId);
      params.set("field", options.field);
      if (options.limit !== undefined) {
        params.set("limit", String(options.limit));
      }
      if (options.memberLimit !== undefined) {
        params.set("member_limit", String(options.memberLimit));
      }
      return call<DuplicateScanOut>(
        `/v1/browser/duplicates?${params.toString()}`,
        { signal: options.signal },
      );
    },

    listNotes: (options = {}) => {
      const params = new URLSearchParams();
      if (options.deckId) {
        params.set("deck_id", options.deckId);
      }
      if (options.limit !== undefined) {
        params.set("limit", String(options.limit));
      }
      if (options.cursor) {
        params.set("cursor", options.cursor);
      }
      const query = params.toString();
      return call<NotePageOut>(`/v1/notes${query ? `?${query}` : ""}`);
    },
    createNote: (body) => call<NoteOut>("/v1/notes", jsonBody("POST", body)),
    getNote: (noteId) => call<NoteOut>(`/v1/notes/${noteId}`),
    updateNote: (noteId, body) =>
      call<NoteOut>(`/v1/notes/${noteId}`, jsonBody("PATCH", body)),
    deleteNote: (noteId) =>
      call<void>(`/v1/notes/${noteId}`, { method: "DELETE" }),
    buryNote: (noteId) =>
      call<void>(`/v1/notes/${noteId}/bury`, { method: "POST" }),
    suspendNote: (noteId) =>
      call<void>(`/v1/notes/${noteId}/suspend`, { method: "POST" }),
    unsuspendNote: (noteId) =>
      call<void>(`/v1/notes/${noteId}/suspend`, { method: "DELETE" }),
    setNoteMarked: (noteId, body) =>
      call<NoteTagsOut>(`/v1/notes/${noteId}/marked`, jsonBody("PUT", body)),
    deleteCard: (cardId) =>
      call<void>(`/v1/cards/${cardId}`, { method: "DELETE" }),
    deleteCardDefinition: (cardDefinitionId) =>
      call<void>(`/v1/card-definitions/${cardDefinitionId}`, { method: "DELETE" }),
    getCardSuspension: (cardId) =>
      call<CardSuspensionOut>(`/v1/cards/${cardId}/suspension`),
    suspendCard: (cardId) =>
      call<void>(`/v1/cards/${cardId}/suspend`, { method: "POST" }),
    unsuspendCard: (cardId) =>
      call<void>(`/v1/cards/${cardId}/suspend`, { method: "DELETE" }),
    getCardFlag: (cardId) => call<CardFlagOut>(`/v1/cards/${cardId}/flag`),
    setCardFlag: (cardId, body) =>
      call<CardFlagOut>(`/v1/cards/${cardId}/flag`, jsonBody("PUT", body)),
    setCardFlags: (body) =>
      call<CardBulkFlagOut>("/v1/cards/bulk/flag", jsonBody("POST", body)),
    restoreCardFlags: (body) =>
      call<CardBulkUpdateOut>(
        "/v1/cards/bulk/flag/restore",
        jsonBody("POST", body),
      ),
    moveNotesToDeck: (body) =>
      call<NoteBulkDeckOut>("/v1/notes/bulk/deck", jsonBody("POST", body)),
    restoreNotesDeck: (body) =>
      call<NoteBulkUpdateOut>(
        "/v1/notes/bulk/deck/restore",
        jsonBody("POST", body),
      ),
    addTagsToNotes: (body) =>
      call<NoteBulkTagsOut>("/v1/notes/bulk/tags", jsonBody("POST", body)),
    removeTagsFromNotes: (body) =>
      call<NoteBulkUpdateOut>(
        "/v1/notes/bulk/tags/remove",
        jsonBody("POST", body),
      ),
    getCardBurial: (cardId) =>
      call<CardBurialOut>(`/v1/cards/${cardId}/burial`),
    buryCard: (cardId) =>
      call<void>(`/v1/cards/${cardId}/bury`, { method: "POST" }),
    unburyCard: (cardId) =>
      call<void>(`/v1/cards/${cardId}/bury`, { method: "DELETE" }),
    skipCard: (cardId, body) =>
      call<void>(`/v1/cards/${cardId}/skip`, jsonBody("POST", body)),
    resetCard: (cardId) =>
      call<void>(`/v1/cards/${cardId}/reset`, { method: "POST" }),
    rescheduleCard: (cardId, body) =>
      call<CardRescheduleOut>(
        `/v1/cards/${cardId}/reschedule`,
        jsonBody("POST", body),
      ),
    rescheduleCardsFromHistory: (cardIds) =>
      call<HistoryRescheduleOut>(
        "/v1/cards/reschedule-history",
        jsonBody("POST", { card_ids: cardIds }),
      ),
    getCardRescheduleContext: (cardId) =>
      call<CardRescheduleContextOut>(
        `/v1/cards/${cardId}/reschedule-context`,
      ),
    getPresetReschedulePreview: (presetId) =>
      call<PresetReschedulePreviewOut>(
        `/v1/presets/${presetId}/reschedule/preview`,
      ),
    presetReschedule: (presetId, body) =>
      call<PresetRescheduleReportOut>(
        `/v1/presets/${presetId}/reschedule`,
        jsonBody("POST", body),
      ),
    getPresetRescheduleProgress: (presetId, progressId) =>
      call<PresetRescheduleProgressOut>(
        `/v1/presets/${presetId}/reschedule/progress/${progressId}`,
      ),
    cancelPresetReschedule: (presetId, progressId) =>
      call<PresetRescheduleProgressOut>(
        `/v1/presets/${presetId}/reschedule/progress/${progressId}/cancel`,
        { method: "POST" },
      ),

    listTags: () => call<TagOut[]>("/v1/tags"),

    createAssistantProposal: (body) =>
      call<ProposalBatchOut>(
        "/v1/assistant/proposals",
        jsonBody("POST", body),
      ),
    listAssistantProposals: (options = {}) => {
      const params = new URLSearchParams();
      if (options.status) {
        params.set("status", options.status);
      }
      if (options.deckId) {
        params.set("deck_id", options.deckId);
      }
      if (options.limit !== undefined) {
        params.set("limit", String(options.limit));
      }
      const query = params.toString();
      return call<ProposalBatchOut[]>(
        `/v1/assistant/proposals${query ? `?${query}` : ""}`,
      );
    },
    getAssistantProposal: (batchId) =>
      call<ProposalBatchOut>(`/v1/assistant/proposals/${batchId}`),
    approveAssistantProposal: (batchId) =>
      call<ProposalBatchOut>(
        `/v1/assistant/proposals/${batchId}/approve`,
        { method: "POST" },
      ),
    rejectAssistantProposal: (batchId) =>
      call<ProposalBatchOut>(
        `/v1/assistant/proposals/${batchId}/reject`,
        { method: "POST" },
      ),
    undoAssistantProposal: (batchId) =>
      call<ProposalBatchOut>(
        `/v1/assistant/proposals/${batchId}/undo`,
        { method: "POST" },
      ),
    getAssistantInboxSummary: () =>
      call<InboxSummaryOut>("/v1/assistant/inbox/summary"),
    getAssistantSelection: (body) =>
      call<SelectionPageOut>(
        "/v1/assistant/selection",
        jsonBody("POST", body),
      ),
    createAssistantTagProposal: (body) =>
      call<ProposalBatchOut>(
        "/v1/assistant/tag-proposals",
        jsonBody("POST", body),
      ),
    createAssistantUpdateProposal: (body) =>
      call<ProposalBatchOut>(
        "/v1/assistant/update-proposals",
        jsonBody("POST", body),
      ),
    createAssistantDeckProposal: (body) =>
      call<ProposalBatchOut>(
        "/v1/assistant/deck-proposals",
        jsonBody("POST", body),
      ),
    createAssistantMoveProposal: (body) =>
      call<ProposalBatchOut>(
        "/v1/assistant/move-proposals",
        jsonBody("POST", body),
      ),

    listAutomationTokens: () =>
      call<AutomationTokenOut[]>("/v1/automation-tokens"),
    createAutomationToken: (body) =>
      call<AutomationTokenCreatedOut>(
        "/v1/automation-tokens",
        jsonBody("POST", body),
      ),
    revokeAutomationToken: (tokenId) =>
      call<void>(`/v1/automation-tokens/${tokenId}`, {
        method: "DELETE",
      }),

    getRetrievalStatus: () =>
      call<RetrievalStatusOut>("/v1/retrieval/status"),
    searchRetrieval: (body, options) =>
      call<RetrievalSearchOut>("/v1/retrieval/search", {
        ...jsonBody("POST", body),
        signal: options?.signal,
      }),
    suggestRetrieval: (body) =>
      call<RetrievalSuggestOut>(
        "/v1/retrieval/suggest",
        jsonBody("POST", body),
      ),
    indexRetrievalBatch: (limit = 100) =>
      call<RetrievalIndexOut>(
        "/v1/retrieval/index",
        jsonBody("POST", { limit }),
      ),
    indexRetrievalNotes: (noteIds) =>
      call<RetrievalIndexNotesOut>(
        "/v1/retrieval/index-notes",
        jsonBody("POST", { note_ids: noteIds }),
      ),
    rebuildRetrievalIndex: () =>
      call<RetrievalStatusOut>("/v1/retrieval/rebuild", {
        method: "POST",
      }),

    getPronunciationStatus: () =>
      call<PronunciationStatusOut>("/v1/pronunciation/status"),
    synthesizePronunciation: (body, options) =>
      callBlob("/v1/pronunciation", {
        ...jsonBody("POST", body),
        signal: options?.signal,
      }),
    listPronunciationCustomWords: () =>
      call<PronunciationCustomWordOut[]>(
        "/v1/pronunciation/custom-words",
      ),
    savePronunciationCustomWord: (body) =>
      call<PronunciationCustomWordOut>(
        "/v1/pronunciation/custom-words",
        jsonBody("PUT", body),
      ),
    deletePronunciationCustomWord: (word) =>
      call<void>(
        `/v1/pronunciation/custom-words/${encodeURIComponent(word)}`,
        { method: "DELETE" },
      ),
    syllabifyPronunciation: (body) =>
      call<PronunciationSyllabifyOut>(
        "/v1/pronunciation/custom-words/syllabify",
        jsonBody("POST", body),
      ),

    listPresets: () => call<PresetOut[]>("/v1/presets"),
    createPreset: (body) =>
      call<PresetOut>("/v1/presets", jsonBody("POST", body)),
    updatePreset: (presetId, body) =>
      call<PresetOut>(`/v1/presets/${presetId}`, jsonBody("PATCH", body)),
    deletePreset: (presetId) =>
      call<void>(`/v1/presets/${presetId}`, { method: "DELETE" }),
    getPresetOptions: (presetId) =>
      call<PresetOptionsOut>(`/v1/presets/${presetId}/options`),
    updatePresetOptions: (presetId, body) =>
      call<PresetOptionsOut>(
        `/v1/presets/${presetId}/options`,
        jsonBody("PATCH", body),
      ),
    listPresetOptimizations: () =>
      call<PresetOptimizationOut[]>("/v1/presets/optimizations"),
    listPresetOptimizationStatus: () =>
      call<PresetOptimizationStatusOut[]>("/v1/presets/optimization-status"),
    optimizePreset: (presetId) =>
      call<PresetOptimizeResultOut>(`/v1/presets/${presetId}/optimize`, {
        method: "POST",
      }),
    optimizeAllPresets: () =>
      call<PresetOptimizeResultOut[]>("/v1/presets/optimize-all", {
        method: "POST",
      }),

    getSettings: () => call<SettingsOut>("/v1/settings"),
    updateSettings: (body) =>
      call<SettingsOut>("/v1/settings", jsonBody("PATCH", body)),

    listImportanceLabels: () =>
      call<ImportanceLabelOut[]>("/v1/importance-labels"),
    saveImportanceLabels: (body) =>
      call<ImportanceLabelOut[]>("/v1/importance-labels", jsonBody("PUT", body)),
    getCardImportance: (cardId) =>
      call<CardImportanceOut>(`/v1/cards/${cardId}/importance`),
    setCardImportance: (cardId, body) =>
      call<CardImportanceOut>(
        `/v1/cards/${cardId}/importance`,
        jsonBody("PATCH", body),
      ),
    getNoteImportance: (noteId) =>
      call<NoteImportanceOut>(`/v1/notes/${noteId}/importance`),
    setNoteImportance: (noteId, body) =>
      call<NoteImportanceOut>(
        `/v1/notes/${noteId}/importance`,
        jsonBody("PATCH", body),
      ),
    bulkSetNoteImportance: (body) =>
      call<NoteBulkUpdateOut>(
        "/v1/notes/bulk/importance",
        jsonBody("POST", body),
      ),
    bulkSetCardImportance: (body) =>
      call<CardBulkUpdateOut>(
        "/v1/cards/bulk/importance",
        jsonBody("POST", body),
      ),
    getCardRetention: (cardId) =>
      call<CardRetentionOut>(`/v1/cards/${cardId}/retention`),
    setCardRetention: (cardId, body) =>
      call<CardRetentionOut>(
        `/v1/cards/${cardId}/retention`,
        jsonBody("PUT", body),
      ),

    listGroups: () => call<GroupOut[]>("/v1/groups"),
    createGroup: (body) => call<GroupOut>("/v1/groups", jsonBody("POST", body)),
    getGroup: (groupId) => call<GroupOut>(`/v1/groups/${groupId}`),
    updateGroup: (groupId, body) =>
      call<GroupOut>(`/v1/groups/${groupId}`, jsonBody("PATCH", body)),
    deleteGroup: (groupId) =>
      call<void>(`/v1/groups/${groupId}`, { method: "DELETE" }),
    setGroupMembers: (groupId, body) =>
      call<GroupOut>(`/v1/groups/${groupId}/members`, jsonBody("PUT", body)),

    listWeightProfiles: () =>
      call<WeightProfileOut[]>("/v1/weight-profiles"),
    createWeightProfile: (body) =>
      call<WeightProfileOut>("/v1/weight-profiles", jsonBody("POST", body)),
    updateWeightProfile: (profileId, body) =>
      call<WeightProfileOut>(
        `/v1/weight-profiles/${profileId}`,
        jsonBody("PATCH", body),
      ),
    deleteWeightProfile: (profileId) =>
      call<void>(`/v1/weight-profiles/${profileId}`, { method: "DELETE" }),

    startSession: (body) =>
      call<SessionStateOut>("/v1/sessions", jsonBody("POST", body)),
    getActiveSession: () => call<SessionStateOut | null>("/v1/sessions/active"),
    listSessions: (limit = 20, deleted = false) =>
      call<SessionSummaryOut[]>(
        `/v1/sessions?limit=${limit}&deleted=${deleted}`,
      ),
    getSession: (sessionId, includeDeleted = false) =>
      call<SessionStateOut>(
        `/v1/sessions/${sessionId}?include_deleted=${includeDeleted}`,
      ),
    endSession: (sessionId, body = { reason: "manual" }) =>
      call<SessionStateOut>(
        `/v1/sessions/${sessionId}/end`,
        jsonBody("POST", body),
      ),
    pauseSession: (sessionId) =>
      call<SessionStateOut>(`/v1/sessions/${sessionId}/pause`, {
        method: "POST",
      }),
    resumeSession: (sessionId) =>
      call<SessionStateOut>(`/v1/sessions/${sessionId}/resume`, {
        method: "POST",
      }),
    deleteSession: (sessionId) =>
      call<void>(`/v1/sessions/${sessionId}`, { method: "DELETE" }),
    restoreSession: (sessionId) =>
      call<void>(`/v1/sessions/${sessionId}/restore`, { method: "POST" }),
    purgeSession: (sessionId) =>
      call<void>(`/v1/sessions/${sessionId}/purge`, { method: "DELETE" }),
    skipSessionItem: (itemId) =>
      call<SessionStateOut>(`/v1/session-items/${itemId}/skip`, {
        method: "POST",
      }),
    addAhead: (sessionId, body) =>
      call<SessionStateOut>(
        `/v1/sessions/${sessionId}/ahead`,
        jsonBody("POST", body),
      ),
    getReviewQueue: (options = {}) => {
      const params = new URLSearchParams();
      if (options.deckId) {
        params.set("deck_id", options.deckId);
      }
      if (options.includeNew === false) {
        params.set("include_new", "false");
      }
      if (options.limit !== undefined) {
        params.set("limit", String(options.limit));
      }
      const query = params.toString();
      return call<ReviewStreamOut>(`/v1/review/queue${query ? `?${query}` : ""}`);
    },
    getAdHocReviewQueue: (body) =>
      call<ReviewStreamOut>("/v1/review/queue", jsonBody("POST", body)),
    gradeCram: (body) =>
      call<CramGradeOut>("/v1/reviews/cram", jsonBody("POST", body)),
    submitReview: (body, include = "full") =>
      call<SubmitReviewOut>(
        `/v1/reviews${include === "delta" ? "?include=delta" : ""}`,
        jsonBody("POST", body),
      ),
    undoReview: (logId) =>
      call<UndoReviewOut>(`/v1/reviews/${logId}/undo`, {
        method: "POST",
      }),
    previewReview: (cardId) =>
      call<PreviewOut>(`/v1/reviews/preview?card_id=${cardId}`),
    getCardHistory: (cardId, limit = 50) =>
      call<ReviewHistoryRowOut[]>(`/v1/cards/${cardId}/history?limit=${limit}`),
    getNextReview: (cardId) =>
      call<NextReviewOut>(`/v1/cards/${cardId}/history/next`),
    getCardForgettingCurve: (
      cardId,
      range = "all",
      mode = "first",
      options,
    ) => {
      const params = new URLSearchParams({ range, mode });
      return call<ForgettingCurveOut>(
        `/v1/cards/${cardId}/forgetting-curve?${params.toString()}`,
        { signal: options?.signal },
      );
    },
    getReviewCardContext: (cardId) =>
      call<CardContextOut>(`/v1/review/cards/${cardId}/context`),
    getReviewCardContent: (cardId) =>
      call<SessionCardContentOut>(`/v1/review/cards/${cardId}/content`),
    getStatsSummary: (options = {}) => {
      const params = new URLSearchParams();
      if (options.fromDay) {
        params.set("from_day", options.fromDay);
      }
      if (options.toDay) {
        params.set("to_day", options.toDay);
      }
      const query = params.toString();
      return call<StatsSummaryOut>(`/v1/stats/summary${query ? `?${query}` : ""}`);
    },
    getGraphicsStats: (options = {}) => {
      const params = new URLSearchParams();
      if (options.deckId) {
        params.set("deck_id", options.deckId);
      }
      if (options.search) {
        params.set("search", options.search);
      }
      if (options.history) {
        params.set("history", options.history);
      }
      if (options.futureWindow) {
        params.set("future_window", options.futureWindow);
      }
      if (options.includeBacklog !== undefined) {
        params.set("include_backlog", String(options.includeBacklog));
      }
      if (options.reviewsWindow) {
        params.set("reviews_window", options.reviewsWindow);
      }
      if (options.reviewsMeasure) {
        params.set("reviews_measure", options.reviewsMeasure);
      }
      if (options.intervalsRange) {
        params.set("intervals_range", options.intervalsRange);
      }
      if (options.stabilityRange) {
        params.set("stability_range", options.stabilityRange);
      }
      if (options.hourlyWindow) {
        params.set("hourly_window", options.hourlyWindow);
      }
      if (options.buttonsWindow) {
        params.set("buttons_window", options.buttonsWindow);
      }
      if (options.addedWindow) {
        params.set("added_window", options.addedWindow);
      }
      return call<GraphicsStatsOut>(
        `/v1/stats/graphics${params.toString() ? `?${params.toString()}` : ""}`,
      );
    },
    getStepsStats: (options) => {
      const params = new URLSearchParams();
      if (options.scope) {
        params.set("scope", options.scope);
      }
      if (options.presetId) {
        params.set("preset_id", options.presetId);
      }
      if (options.range) {
        params.set("range", options.range);
      }
      if (options.desiredRetention !== undefined) {
        params.set("desired_retention", String(options.desiredRetention));
      }
      return call<StepsStatsOut>(`/v1/stats/steps?${params.toString()}`);
    },
    getOverviewStats: (deckId, query, allTime) => {
      const params = new URLSearchParams();
      if (deckId) {
        params.set("deck_id", deckId);
      }
      if (query) {
        params.set("query", query);
      }
      if (allTime) {
        params.set("all_time", "true");
      }
      const search = params.toString();
      return call<OverviewStatsOut>(
        `/v1/stats/overview${search ? `?${search}` : ""}`,
      );
    },

    simulationForecast: (body) =>
      call<SimulationForecastOut>(
        "/v1/simulation/forecast",
        jsonBody("POST", body),
      ),
    simulationRetention: (body) =>
      call<SimulationRetentionOut>(
        "/v1/simulation/retention",
        jsonBody("POST", body),
      ),

    getRevisionSimulationDefaults: () =>
      call<RevisionSimulationDefaultsOut>("/v1/revision-simulations/defaults"),
    saveRevisionSimulationDefault: (source, body) =>
      call<RevisionSimulationDefaultsOut>(
        `/v1/revision-simulations/defaults/${source}`,
        jsonBody("PUT", body),
      ),
    clearRevisionSimulationDefault: (source) =>
      call<RevisionSimulationDefaultsOut>(
        `/v1/revision-simulations/defaults/${source}`,
        { method: "DELETE" },
      ),
    createRevisionSimulation: (body) =>
      call<RevisionSimulationAcceptedOut>(
        "/v1/revision-simulations",
        jsonBody("POST", body),
      ),
    getRevisionSimulation: (jobId) =>
      call<RevisionSimulationJobOut>(`/v1/revision-simulations/${jobId}`),
    cancelRevisionSimulation: (jobId) =>
      call<RevisionSimulationJobOut>(
        `/v1/revision-simulations/${encodeURIComponent(jobId)}/cancel`,
        { method: "POST" },
      ),

    servePresentation: (body) =>
      call<PresentationOut>("/v1/presentations", jsonBody("POST", body)),
    getPresentation: (presentationId) =>
      call<PresentationOut>(`/v1/presentations/${presentationId}`),
    answerPresentation: (presentationId, body) =>
      call<PresentationOut>(
        `/v1/presentations/${presentationId}/answer`,
        jsonBody("POST", body),
      ),

    exportJson: (options = {}) =>
      options.scope
        ? call<Record<string, unknown>>(
            "/v1/export/json",
            jsonBody("POST", { scope: options.scope }),
          )
        : call<Record<string, unknown>>("/v1/export/json"),
    exportCsv: (options) =>
      callText(
        "/v1/export/csv",
        jsonBody("POST", {
          scope: options.scope,
          note_type: options.noteType ?? null,
          delimiter: options.delimiter ?? "\t",
          format: options.format ?? "qa",
          include_guid: options.includeGuid ?? true,
        }),
      ),
    exportNotesTable: (body) =>
      callText("/v1/export/notes-table", jsonBody("POST", body)),
    notesTableSummary: (body) =>
      call<TableSummary>(
        "/v1/export/notes-table/summary",
        jsonBody("POST", body),
      ),
    exportCardsTable: (body) =>
      callText("/v1/export/cards-table", jsonBody("POST", body)),
    cardsTableSummary: (body) =>
      call<TableSummary>(
        "/v1/export/cards-table/summary",
        jsonBody("POST", body),
      ),
    inspectImport: (body) =>
      call<ImportInspectOut>("/v1/import/inspect", jsonBody("POST", body)),
    inspectImportFile: (file, options) => {
      const form = new FormData();
      form.append("file", file, file.name || "import");
      if (options?.noteType) {
        form.append("note_type", options.noteType);
      }
      if (options?.delimiter) {
        form.append("delimiter", options.delimiter);
      }
      if (options?.hasHeader !== undefined) {
        form.append("has_header", String(options.hasHeader));
      }
      return call<FileInspectOut>("/v1/import/inspect/file", {
        method: "POST",
        body: form,
      });
    },
    beginImportSet: (file) => {
      const form = new FormData();
      form.append("file", file, file.name || "part01");
      return call<SetBegin>("/v1/import/set/begin", {
        method: "POST",
        body: form,
      });
    },
    addImportSetPart: (setId, file) => {
      const form = new FormData();
      form.append("file", file, file.name || "part");
      return call<SetStaged>(
        `/v1/import/set/${encodeURIComponent(setId)}/parts`,
        { method: "POST", body: form },
      );
    },
    getImportSet: (setId) =>
      call<SetStaged>(`/v1/import/set/${encodeURIComponent(setId)}`),
    commitImportSet: (setId, options, progressId, signal) => {
      const form = new FormData();
      form.append("options", options);
      if (progressId) {
        form.append("progress_id", progressId);
      }
      return call<ImportReport>(
        `/v1/import/set/${encodeURIComponent(setId)}/commit`,
        { method: "POST", body: form, signal },
      );
    },
    deleteImportSet: async (setId) => {
      const response = await fetchImpl(
        joinUrl(
          baseUrl,
          `/v1/import/set/${encodeURIComponent(setId)}`,
        ),
        {
          method: "DELETE",
          headers: { ...authorization },
        },
      );
      if (!response.ok) {
        const error = await errorFrom(response);
        notifyUnauthorized(response, error);
        throw error;
      }
    },
    getImportReport: (reportId) =>
      call<ImportReport>(
        `/v1/import/reports/${encodeURIComponent(reportId)}`,
      ),
    getImportReportLog: (reportId) =>
      callText(
        `/v1/import/reports/${encodeURIComponent(reportId)}/log.csv`,
      ),
    importCsv: (body) =>
      call<ImportReport>("/v1/import/csv", jsonBody("POST", body)),
    importLibraryJson: (body) =>
      call<ImportReport>("/v1/import/library-json", jsonBody("POST", body)),
    inspectFszc: (file) => {
      const form = new FormData();
      form.append("file", file, file.name || "container.fszc");
      return call<FszcInspectOut>("/v1/import/fszc/inspect", {
        method: "POST",
        body: form,
      });
    },
    importFszc: (file, options, progressId) => {
      const form = new FormData();
      form.append("file", file, file.name || "container.fszc");
      form.append("options", JSON.stringify(options));
      if (progressId) {
        form.append("progress_id", progressId);
      }
      return call<ImportReport>("/v1/import/fszc", {
        method: "POST",
        body: form,
      });
    },
    getFszcProgress: (progressId) =>
      call<FszcProgress>(
        `/v1/import/fszc/progress/${encodeURIComponent(progressId)}`,
      ),
    cancelFszcProgress: (progressId) =>
      call<FszcProgress>(
        `/v1/import/fszc/progress/${encodeURIComponent(progressId)}/cancel`,
        { method: "POST" },
      ),
    fszSummary: (mode = "full") =>
      call<FszSummary>(
        `/v1/export/fsz/summary?mode=${encodeURIComponent(mode)}`,
      ),
    exportFsz: async (options, signal) => {
      const response = await fetchImpl(joinUrl(baseUrl, "/v1/export/fsz"), {
        method: "POST",
        headers: {
          Accept: "application/zip",
          "Content-Type": "application/json",
          ...authorization,
        },
        body: JSON.stringify({
          mode: options.mode,
          include_media: options.includeMedia,
          include_presets: options.includePresets ?? true,
          progress_id: options.progressId ?? null,
        }),
        signal,
      });
      if (!response.ok) {
        const error = await errorFrom(response);
        notifyUnauthorized(response, error);
        throw error;
      }
      return response;
    },
    getFszProgress: (progressId) =>
      call<FszProgress>(
        `/v1/export/fsz/progress/${encodeURIComponent(progressId)}`,
      ),
    cancelFszExport: (progressId) =>
      call<FszProgress>(
        `/v1/export/fsz/progress/${encodeURIComponent(progressId)}/cancel`,
        { method: "POST" },
      ),
    inspectFsz: (file) => {
      const form = new FormData();
      form.append("file", file, file.name || "collection.fsz");
      return call<FszInspectOut>("/v1/import/fsz/inspect", {
        method: "POST",
        body: form,
      });
    },
    importFsz: (file, options, progressId) => {
      const form = new FormData();
      form.append("file", file, file.name || "collection.fsz");
      form.append("options", JSON.stringify(options));
      if (progressId) {
        form.append("progress_id", progressId);
      }
      return call<ImportReport>("/v1/import/fsz", {
        method: "POST",
        body: form,
      });
    },
    getFszImportProgress: (progressId) =>
      call<FszProgress>(
        `/v1/import/fsz/progress/${encodeURIComponent(progressId)}`,
      ),
    cancelFszImport: (progressId) =>
      call<FszProgress>(
        `/v1/import/fsz/progress/${encodeURIComponent(progressId)}/cancel`,
        { method: "POST" },
      ),
    exportFszd: async (options, signal) => {
      const response = await fetchImpl(joinUrl(baseUrl, "/v1/export/fszd"), {
        method: "POST",
        headers: {
          Accept: "application/zip",
          "Content-Type": "application/json",
          ...authorization,
        },
        body: JSON.stringify({
          scope: options.scope,
          mode: options.mode,
          include_media: options.includeMedia,
          include_presets: options.includePresets ?? true,
          progress_id: options.progressId ?? null,
        }),
        signal,
      });
      if (!response.ok) {
        const error = await errorFrom(response);
        notifyUnauthorized(response, error);
        throw error;
      }
      return response;
    },
    getFszdProgress: (progressId) =>
      call<FszProgress>(
        `/v1/export/fszd/progress/${encodeURIComponent(progressId)}`,
      ),
    cancelFszdExport: (progressId) =>
      call<FszProgress>(
        `/v1/export/fszd/progress/${encodeURIComponent(progressId)}/cancel`,
        { method: "POST" },
      ),
    exportFszc: async (options, signal) => {
      const response = await fetchImpl(joinUrl(baseUrl, "/v1/export/fszc"), {
        method: "POST",
        headers: {
          Accept: "application/zip",
          "Content-Type": "application/json",
          ...authorization,
        },
        body: JSON.stringify({
          scope: options.scope,
          qbank_id: options.qbankId,
          year: options.year,
          deck_path: options.deckPath ?? null,
          include_media: options.includeMedia ?? true,
          progress_id: options.progressId ?? null,
        }),
        signal,
      });
      if (!response.ok) {
        const error = await errorFrom(response);
        notifyUnauthorized(response, error);
        throw error;
      }
      return response;
    },
    getFszcExportProgress: (progressId) =>
      call<FszProgress>(
        `/v1/export/fszc/progress/${encodeURIComponent(progressId)}`,
      ),
    cancelFszcExport: (progressId) =>
      call<FszProgress>(
        `/v1/export/fszc/progress/${encodeURIComponent(progressId)}/cancel`,
        { method: "POST" },
      ),
    fszcExportSummary: (body) =>
      call<FszcExportSummary>(
        "/v1/export/fszc/summary",
        jsonBody("POST", body),
      ),
    inspectFszd: (file) => {
      const form = new FormData();
      form.append("file", file, file.name || "deck.fszd");
      return call<FszInspectOut>("/v1/import/fszd/inspect", {
        method: "POST",
        body: form,
      });
    },
    importFszd: (file, options, progressId) => {
      const form = new FormData();
      form.append("file", file, file.name || "deck.fszd");
      form.append("options", JSON.stringify(options));
      if (progressId) {
        form.append("progress_id", progressId);
      }
      return call<ImportReport>("/v1/import/fszd", {
        method: "POST",
        body: form,
      });
    },
    getFszdImportProgress: (progressId) =>
      call<FszProgress>(
        `/v1/import/fszd/progress/${encodeURIComponent(progressId)}`,
      ),
    cancelFszdImport: (progressId) =>
      call<FszProgress>(
        `/v1/import/fszd/progress/${encodeURIComponent(progressId)}/cancel`,
        { method: "POST" },
      ),
  };
}
