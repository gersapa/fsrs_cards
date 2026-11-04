import type { components, paths } from "./generated/schema";

export type ApiPaths = paths;
type Schemas = components["schemas"];

export type BrowserCounts = Schemas["BrowserCountsOut"];
export type BrowserPageOut = Schemas["BrowserPageOut"];
export type BrowserRowOut = Schemas["BrowserRowOut"];
export type BrowserSort =
  | "sort_field"
  | "answer"
  | "card"
  | "deck"
  | "due"
  | "state"
  | "reps"
  | "lapses"
  | "difficulty"
  | "stability"
  | "priority"
  | "flag"
  | "added"
  | "edited"
  | "tags";
export type CardOut = Schemas["CardOut"];
export type CardBurialOut = Schemas["CardBurialOut"];
export type CardDueDate = Schemas["CardDueDateSchema"];
export type CardFlagOut = Schemas["CardFlagOut"];
export type CardFlagUpdate = Schemas["CardFlagUpdateSchema"];
export type CardPriorityOut = Schemas["CardPriorityOut"];
export type CardPriorityUpdate = Schemas["CardPriorityUpdateSchema"];
export type CardRetentionOut = Schemas["CardRetentionOut"];
export type CardRetentionUpdate = Schemas["CardRetentionUpdateSchema"];
export type CardSuspensionOut = Schemas["CardSuspensionOut"];
export type DeckCounts = Schemas["DeckCountsOut"];
export type DeckCreate = Schemas["DeckCreateSchema"];
export type DeckMove = Schemas["DeckMoveSchema"];
export type DeckOut = Schemas["DeckOut"];
export type DeckUpdate = Schemas["DeckUpdateSchema"];
export type GroupCreate = Schemas["GroupCreateSchema"];
export type GroupMembersUpdate = Schemas["GroupMembersUpdateSchema"];
export type GroupOut = Schemas["GroupOut"];
export type GroupUpdate = Schemas["GroupUpdateSchema"];
export type NoteCreate = Schemas["NoteCreateSchema"];
export type NoteMarkedUpdate = Schemas["NoteMarkedUpdateSchema"];
export type NoteOut = Schemas["NoteOut"];
export type NotePageOut = Schemas["NotePageOut"];
export type NoteTagsOut = Schemas["NoteTagsOut"];
export type NoteTypeOut = Schemas["NoteTypeOut"];
export type NoteTypeCreate = Schemas["NoteTypeCreateSchema"];
export type NoteTypeUpdate = Schemas["NoteTypeUpdateSchema"];
export type NoteTypeOptionsUpdate = Schemas["NoteTypeOptionsUpdateSchema"];
export type NoteTypeFieldsUpdate = Schemas["NoteTypeFieldsUpdateSchema"];
export type NoteTypeFieldEdit = Schemas["NoteTypeFieldEditSchema"];
export type NoteTypeFieldOut = Schemas["NoteTypeFieldOut"];
export type NoteTypeTemplatesUpdate = Schemas["NoteTypeTemplatesUpdateSchema"];
export type NoteTypeTemplateEdit = Schemas["NoteTypeTemplateEditSchema"];
export type NoteUpdate = Schemas["NoteUpdateSchema"];
export type OptionInput = Schemas["OptionInputSchema"];
export type PresetCreate = Schemas["PresetCreateSchema"];
export type PresetOptionsOut = Schemas["PresetOptionsOut"];
export type PresetOptionsUpdate = Schemas["PresetOptionsUpdateSchema"];
export type PresetOptimizationOut = Schemas["PresetOptimizationOut"];
export type PresetOptimizationStatusOut = Schemas["PresetOptimizationStatusOut"];
export type PresetOptimizeResultOut = Schemas["PresetOptimizeResultOut"];
export type PresetOut = Schemas["PresetOut"];
export type PresetUpdate = Schemas["PresetUpdateSchema"];
export type PriorityLabelOut = Schemas["PriorityLabelOut"];
export type PriorityLabelsUpdate = Schemas["PriorityLabelsUpdateSchema"];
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
export type SessionItemOut = Schemas["SessionItemOut"];
export type SessionCardContentOut = Schemas["SessionCardContentOut"];
export type ReviewStreamOut = Schemas["ReviewStreamOut"];
export type ReviewStreamItemOut = Schemas["ReviewStreamItemOut"];
export type ReviewStreamCountsOut = Schemas["ReviewStreamCountsOut"];
export type SubmitReview = Schemas["SubmitReviewSchema"];
export type SubmitReviewOut = Schemas["SubmitReviewOut"];
export type PreviewOut = Schemas["PreviewOut"];
export type ReviewLogOut = Schemas["ReviewLogOut"];
export type StatsSummaryOut = Schemas["StatsSummaryOut"];
export type GraphicsStatsOut = Schemas["GraphicsStatsOut"];
export type OverviewStatsOut = Schemas["OverviewStatsOut"];
export type PresentationOut = Schemas["PresentationOut"];
export type ServePresentation = Schemas["ServePresentationSchema"];
export type AnswerPresentation = Schemas["AnswerPresentationSchema"];
export type AddAhead = Schemas["AddAheadSchema"];
export type CreatePlan = Schemas["CreatePlanSchema"];
export type PlanWindowRequest = Schemas["PlanWindowSchema"];
export type PlanWindow = Schemas["PlanWindowOut"];
export type PlanOut = Schemas["PlanOut"];
export type PlanScope = Schemas["PlanScopeSchema"];
export type PlanVersionOut = Schemas["PlanVersionOut"];
export type StaleResolution = Schemas["StaleResolutionSchema"];
export type ImportInspect = Schemas["ImportInspectSchema"];
export type CsvInspectOut = Schemas["CsvInspectOut"];
export type NotesJsonInspectOut = Schemas["NotesJsonInspectOut"];
export type LibraryJsonInspectOut = Schemas["LibraryJsonInspectOut"];
export type ImportInspectOut =
  | CsvInspectOut
  | NotesJsonInspectOut
  | LibraryJsonInspectOut;
export type ImportReport = Schemas["ImportReportOut"];
export type CsvImport = Schemas["CsvImportSchema"];
export type NotesJsonImport = Schemas["NotesJsonImportSchema"];
export type LibraryJsonImport = Schemas["LibraryJsonImportSchema"];
export type AuthConfig = Schemas["AuthConfigOut"];
export type AuthUser = Schemas["UserOut"];
export type AuthToken = Schemas["AuthTokenOut"];
export type RegisterInput = Schemas["RegisterSchema"];
export type LoginInput = Schemas["LoginSchema"];
export type BackupOut = Schemas["BackupOut"];
export type BackupListOut = Schemas["BackupListOut"];
export type CreateBackup = Schemas["CreateBackupSchema"];

export interface HealthResponse {
  status: string;
  database: string;
  fsrs_core_version: string;
  exam_revision_version: string;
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

export interface BrowserSearchOptions {
  query?: string;
  sort?: BrowserSort;
  direction?: "asc" | "desc";
  limit?: number;
  offset?: number;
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

export type ExportScope =
  | { kind: "collection" }
  | { kind: "deck"; deck_id: string; include_subdecks?: boolean }
  | { kind: "search"; query: string }
  | { kind: "notes"; note_guids?: string[]; note_ids?: string[] };

export type CsvExportScope =
  | { kind: "search"; query: string }
  | { kind: "notes"; note_guids?: string[]; note_ids?: string[] };

export interface FsrsCardsClient {
  getHealth(): Promise<HealthResponse>;

  getAuthConfig(): Promise<AuthConfig>;
  register(body: RegisterInput): Promise<AuthToken>;
  login(body: LoginInput): Promise<AuthToken>;
  me(): Promise<AuthUser>;
  logout(): Promise<void>;

  listBackups(): Promise<BackupListOut>;
  createBackup(body: CreateBackup): Promise<BackupOut>;

  listNoteTypes(): Promise<NoteTypeOut[]>;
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

  listDecks(): Promise<DeckOut[]>;
  getDeckCounts(): Promise<DeckCounts[]>;
  createDeck(body: DeckCreate): Promise<DeckOut>;
  updateDeck(deckId: string, body: DeckUpdate): Promise<DeckOut>;
  moveDeck(deckId: string, body: DeckMove): Promise<DeckOut>;
  deleteDeck(deckId: string): Promise<void>;

  listNotes(options?: ListNotesOptions): Promise<NotePageOut>;
  searchBrowserCards(options?: BrowserSearchOptions): Promise<BrowserPageOut>;
  getBrowserCounts(): Promise<BrowserCounts>;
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
  getCardBurial(cardId: string): Promise<CardBurialOut>;
  buryCard(cardId: string): Promise<void>;
  unburyCard(cardId: string): Promise<void>;
  resetCard(cardId: string): Promise<void>;
  setCardDueDate(cardId: string, body: CardDueDate): Promise<void>;

  listTags(): Promise<TagOut[]>;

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

  listPriorityLabels(): Promise<PriorityLabelOut[]>;
  savePriorityLabels(body: PriorityLabelsUpdate): Promise<PriorityLabelOut[]>;
  getCardPriority(cardId: string): Promise<CardPriorityOut>;
  setCardPriority(cardId: string, body: CardPriorityUpdate): Promise<CardPriorityOut>;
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
  listSessions(limit?: number): Promise<SessionSummaryOut[]>;
  getSession(sessionId: string): Promise<SessionStateOut>;
  endSession(sessionId: string, body?: EndSession): Promise<SessionStateOut>;
  pauseSession(sessionId: string): Promise<SessionStateOut>;
  resumeSession(sessionId: string): Promise<SessionStateOut>;
  skipSessionItem(itemId: string): Promise<SessionStateOut>;
  addAhead(sessionId: string, body: AddAhead): Promise<SessionStateOut>;

  getReviewQueue(options?: {
    deckId?: string | null;
    includeNew?: boolean;
  }): Promise<ReviewStreamOut>;
  submitReview(body: SubmitReview): Promise<SubmitReviewOut>;
  previewReview(cardId: string): Promise<PreviewOut>;
  getCardHistory(cardId: string, limit?: number): Promise<ReviewLogOut[]>;
  getStatsSummary(options?: StatsRangeOptions): Promise<StatsSummaryOut>;
  getGraphicsStats(options?: GraphicsStatsOptions): Promise<GraphicsStatsOut>;
  getOverviewStats(deckId?: string | null): Promise<OverviewStatsOut>;

  servePresentation(body: ServePresentation): Promise<PresentationOut>;
  getPresentation(presentationId: string): Promise<PresentationOut>;
  answerPresentation(
    presentationId: string,
    body: AnswerPresentation,
  ): Promise<PresentationOut>;

  createPlan(body: CreatePlan): Promise<PlanOut>;
  resolvePlanWindow(body: PlanWindowRequest): Promise<PlanWindow>;
  getLatestPlan(): Promise<PlanOut | null>;
  listPlanVersions(): Promise<PlanVersionOut[]>;
  getPlan(planId: string): Promise<PlanOut>;
  replanPlan(planId: string): Promise<PlanOut>;
  resolveStale(planId: string, body: StaleResolution): Promise<PlanOut>;

  exportJson(options?: {
    scope?: ExportScope;
  }): Promise<Record<string, unknown>>;
  exportCsv(options?: {
    scope?: CsvExportScope;
    deckId?: string;
    noteType?: string;
    delimiter?: string;
    format?: "full" | "simple";
  }): Promise<string>;
  inspectImport(body: ImportInspect): Promise<ImportInspectOut>;
  importCsv(body: CsvImport): Promise<ImportReport>;
  importNotesJson(body: NotesJsonImport): Promise<ImportReport>;
  importLibraryJson(body: LibraryJsonImport): Promise<ImportReport>;
}

export interface ClientOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
  authToken?: string;
  onUnauthorized?: (error: FsrsCardsApiError) => void;
}

export function createFsrsCardsClient(options: ClientOptions = {}): FsrsCardsClient {
  const baseUrl = options.baseUrl ?? "/api";
  const fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  const authorization: Record<string, string> = options.authToken
    ? { Authorization: `Bearer ${options.authToken}` }
    : {};

  async function call<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetchImpl(`${baseUrl}${path}`, {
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
    logout: () => call<void>("/v1/auth/logout", { method: "POST" }),

    listBackups: () => call<BackupListOut>("/v1/maintenance/backups"),
    createBackup: (body) =>
      call<BackupOut>("/v1/maintenance/backups", jsonBody("POST", body)),

    listNoteTypes: () => call<NoteTypeOut[]>("/v1/note-types"),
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

    getBrowserCounts: () => call<BrowserCounts>("/v1/browser/counts"),
    listDecks: () => call<DeckOut[]>("/v1/decks"),
    getDeckCounts: () => call<DeckCounts[]>("/v1/decks/counts"),
    createDeck: (body) => call<DeckOut>("/v1/decks", jsonBody("POST", body)),
    updateDeck: (deckId, body) =>
      call<DeckOut>(`/v1/decks/${deckId}`, jsonBody("PATCH", body)),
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
      return call<BrowserPageOut>(`/v1/browser/cards?${params.toString()}`);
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
    getCardBurial: (cardId) =>
      call<CardBurialOut>(`/v1/cards/${cardId}/burial`),
    buryCard: (cardId) =>
      call<void>(`/v1/cards/${cardId}/bury`, { method: "POST" }),
    unburyCard: (cardId) =>
      call<void>(`/v1/cards/${cardId}/bury`, { method: "DELETE" }),
    resetCard: (cardId) =>
      call<void>(`/v1/cards/${cardId}/reset`, { method: "POST" }),
    setCardDueDate: (cardId, body) =>
      call<void>(`/v1/cards/${cardId}/due-date`, jsonBody("POST", body)),

    listTags: () => call<TagOut[]>("/v1/tags"),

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

    listPriorityLabels: () =>
      call<PriorityLabelOut[]>("/v1/priority-labels"),
    savePriorityLabels: (body) =>
      call<PriorityLabelOut[]>("/v1/priority-labels", jsonBody("PUT", body)),
    getCardPriority: (cardId) =>
      call<CardPriorityOut>(`/v1/cards/${cardId}/priority`),
    setCardPriority: (cardId, body) =>
      call<CardPriorityOut>(
        `/v1/cards/${cardId}/priority`,
        jsonBody("PATCH", body),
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
    listSessions: (limit = 20) =>
      call<SessionSummaryOut[]>(`/v1/sessions?limit=${limit}`),
    getSession: (sessionId) =>
      call<SessionStateOut>(`/v1/sessions/${sessionId}`),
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
      const query = params.toString();
      return call<ReviewStreamOut>(`/v1/review/queue${query ? `?${query}` : ""}`);
    },
    submitReview: (body) =>
      call<SubmitReviewOut>("/v1/reviews", jsonBody("POST", body)),
    previewReview: (cardId) =>
      call<PreviewOut>(`/v1/reviews/preview?card_id=${cardId}`),
    getCardHistory: (cardId, limit = 50) =>
      call<ReviewLogOut[]>(`/v1/cards/${cardId}/history?limit=${limit}`),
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
    getOverviewStats: (deckId) => {
      const params = new URLSearchParams();
      if (deckId) {
        params.set("deck_id", deckId);
      }
      const query = params.toString();
      return call<OverviewStatsOut>(
        `/v1/stats/overview${query ? `?${query}` : ""}`,
      );
    },

    servePresentation: (body) =>
      call<PresentationOut>("/v1/presentations", jsonBody("POST", body)),
    getPresentation: (presentationId) =>
      call<PresentationOut>(`/v1/presentations/${presentationId}`),
    answerPresentation: (presentationId, body) =>
      call<PresentationOut>(
        `/v1/presentations/${presentationId}/answer`,
        jsonBody("POST", body),
      ),

    createPlan: (body) => call<PlanOut>("/v1/plans", jsonBody("POST", body)),
    resolvePlanWindow: (body) =>
      call<PlanWindow>("/v1/plans/window", jsonBody("POST", body)),
    getLatestPlan: () => call<PlanOut | null>("/v1/plans/latest"),
    listPlanVersions: () => call<PlanVersionOut[]>("/v1/plans"),
    getPlan: (planId) => call<PlanOut>(`/v1/plans/${planId}`),
    replanPlan: (planId) =>
      call<PlanOut>(`/v1/plans/${planId}/replan`, { method: "POST" }),
    resolveStale: (planId, body) =>
      call<PlanOut>(
        `/v1/plans/${planId}/stale-resolution`,
        jsonBody("POST", body),
      ),

    exportJson: (options = {}) =>
      options.scope
        ? call<Record<string, unknown>>(
            "/v1/export/json",
            jsonBody("POST", { scope: options.scope }),
          )
        : call<Record<string, unknown>>("/v1/export/json"),
    exportCsv: (options = {}) => {
      if (options.scope) {
        return callText(
          "/v1/export/csv",
          jsonBody("POST", {
            scope: options.scope,
            note_type: options.noteType ?? null,
            delimiter: options.delimiter ?? ",",
            format: options.format ?? "full",
          }),
        );
      }
      const params = new URLSearchParams();
      if (options.deckId) {
        params.set("deck_id", options.deckId);
      }
      if (options.noteType) {
        params.set("note_type", options.noteType);
      }
      params.set("delimiter", options.delimiter ?? ",");
      return callText(`/v1/export/csv?${params.toString()}`);
    },
    inspectImport: (body) =>
      call<ImportInspectOut>("/v1/import/inspect", jsonBody("POST", body)),
    importCsv: (body) =>
      call<ImportReport>("/v1/import/csv", jsonBody("POST", body)),
    importNotesJson: (body) =>
      call<ImportReport>("/v1/import/notes-json", jsonBody("POST", body)),
    importLibraryJson: (body) =>
      call<ImportReport>("/v1/import/library-json", jsonBody("POST", body)),
  };
}
