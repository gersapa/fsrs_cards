import Anthropic from "@anthropic-ai/sdk";

export const ASSISTANT_PROVIDER_STORAGE =
  "fsrs-cards.assistant.provider.v1";
const LEGACY_API_KEY_STORAGE = "fsrs-cards.assistant.api-key.v1";

export type AssistantProvider = "anthropic" | "openai" | "deepseek";

export interface AssistantModelOption {
  id: string;
  label: string;
}

export interface AssistantProviderDefinition {
  id: AssistantProvider;
  label: string;
  endpoint: string;
  defaultModel: string;
  models: readonly AssistantModelOption[];
}

export const ASSISTANT_PROVIDERS: readonly AssistantProviderDefinition[] = [
  {
    id: "anthropic",
    label: "Anthropic",
    endpoint: "https://api.anthropic.com/v1/messages",
    defaultModel: "claude-opus-5-5",
    models: [
      { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
      { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
      { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
    ],
  },
  {
    id: "openai",
    label: "OpenAI",
    // The Responses API carries the server-side web_search tool; chat
    // completions does not for the models offered here.
    endpoint: "https://api.openai.com/v1/responses",
    defaultModel: "gpt-4o-mini",
    models: [
      { id: "gpt-4o-mini", label: "GPT-4o mini" },
      { id: "gpt-4o", label: "GPT-4o" },
    ],
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    // The Responses API is the only DeepSeek surface with a server-side
    // web_search tool. deepseek-v4-pro honours it; deepseek-flash silently
    // ignores it, so Pro is the default and Flash is labelled as searchless.
    endpoint: "https://api.deepseek.com/responses",
    defaultModel: "deepseek-v4-pro",
    models: [
      { id: "deepseek-v4-pro", label: "V4 Pro" },
      { id: "deepseek-flash", label: "V4.1 Flash (no search)" },
    ],
  },
];

export function isAssistantProvider(
  value: string | null,
): value is AssistantProvider {
  return ASSISTANT_PROVIDERS.some((provider) => provider.id === value);
}

export function assistantProviderLabel(provider: AssistantProvider): string {
  return (
    ASSISTANT_PROVIDERS.find((candidate) => candidate.id === provider)?.label ??
    provider
  );
}

function providerDefinition(
  provider: AssistantProvider,
): AssistantProviderDefinition {
  const definition = ASSISTANT_PROVIDERS.find(
    (candidate) => candidate.id === provider,
  );
  if (!definition) {
    throw new Error(`Unknown assistant provider: ${provider}`);
  }
  return definition;
}

export function providerModels(
  provider: AssistantProvider,
): readonly AssistantModelOption[] {
  return providerDefinition(provider).models;
}

export function providerDefaultModel(provider: AssistantProvider): string {
  return providerDefinition(provider).defaultModel;
}

export function isAssistantModel(
  provider: AssistantProvider,
  value: string | null,
): boolean {
  return providerModels(provider).some((model) => model.id === value);
}

/**
 * Use the requested model when it belongs to the provider; otherwise fall back
 * to that provider's configured default.
 */
export function resolveAssistantModel(
  provider: AssistantProvider,
  requested?: string | null,
): string {
  return requested != null && isAssistantModel(provider, requested)
    ? requested
    : providerDefaultModel(provider);
}

export function assistantModelLabel(
  provider: AssistantProvider,
  model: string,
): string {
  return (
    providerModels(provider).find((candidate) => candidate.id === model)
      ?.label ?? model
  );
}

export interface AssistantAttachment {
  id: string;
  name: string;
  content: string;
}

/** One library lookup the assistant performed while answering. */
export interface AssistantReadReceipt {
  tool: string;
  summary: string;
}

/** The assistant's reply plus the lookups that produced it. */
export interface AssistantReply {
  text: string;
  receipts: AssistantReadReceipt[];
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
  attachments?: AssistantAttachment[];
  receipts?: AssistantReadReceipt[];
}

export interface AssistantConversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  pinned: boolean;
  archived: boolean;
  /** Model chosen for this chat; absent means the provider default. */
  model?: string;
  messages: ChatTurn[];
}

export type AssistantMode = "chat" | "skills";

export const ASSISTANT_CONVERSATIONS_STORAGE =
  "fsrs-cards.assistant.conversations.v1";
export const ASSISTANT_ACTIVE_STORAGE = "fsrs-cards.assistant.active.v1";
export const ASSISTANT_MODE_STORAGE = "fsrs-cards.assistant.mode.v1";
export const ASSISTANT_FONT_SIZE_STORAGE =
  "fsrs-cards.assistant.font-size.v1";

export const ASSISTANT_FONT_SIZE_MIN = 80;
export const ASSISTANT_FONT_SIZE_MAX = 140;
export const ASSISTANT_FONT_SIZE_STEP = 10;
export const ASSISTANT_FONT_SIZE_DEFAULT = 100;

/** Keep the local history bounded; oldest unpinned chats are dropped last. */
const MAX_CONVERSATIONS = 60;
const MAX_TITLE_LENGTH = 48;
export const MAX_ATTACHMENT_CHARS = 20000;

export function isAssistantMode(value: string | null): value is AssistantMode {
  return value === "chat" || value === "skills";
}

function createId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function createConversation(now: Date = new Date()): AssistantConversation {
  const stamp = now.toISOString();
  return {
    id: createId(),
    title: "New chat",
    createdAt: stamp,
    updatedAt: stamp,
    pinned: false,
    archived: false,
    messages: [],
  };
}

/** The drawer title is the first user message, collapsed and truncated. */
export function deriveConversationTitle(messages: ChatTurn[]): string {
  const first = messages.find(
    (turn) => turn.role === "user" && turn.content.trim() !== "",
  );
  if (!first) {
    return "New chat";
  }
  const collapsed = first.content.replace(/\s+/g, " ").trim();
  if (collapsed.length <= MAX_TITLE_LENGTH) {
    return collapsed;
  }
  return `${collapsed.slice(0, MAX_TITLE_LENGTH - 1).trimEnd()}…`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeAttachment(value: unknown): AssistantAttachment | null {
  if (!isRecord(value)) {
    return null;
  }
  const { id, name, content } = value;
  if (
    typeof id !== "string" ||
    id === "" ||
    typeof name !== "string" ||
    name === "" ||
    typeof content !== "string"
  ) {
    return null;
  }
  return { id, name, content: content.slice(0, MAX_ATTACHMENT_CHARS) };
}

function normalizeTurn(value: unknown): ChatTurn | null {
  if (!isRecord(value)) {
    return null;
  }
  const role = value.role;
  if ((role !== "user" && role !== "assistant") || typeof value.content !== "string") {
    return null;
  }
  const turn: ChatTurn = { role, content: value.content };
  if (Array.isArray(value.attachments)) {
    const attachments = value.attachments
      .map(normalizeAttachment)
      .filter((item): item is AssistantAttachment => item !== null);
    if (attachments.length > 0) {
      turn.attachments = attachments;
    }
  }
  if (Array.isArray(value.receipts)) {
    const receipts = value.receipts
      .map(normalizeReceipt)
      .filter((item): item is AssistantReadReceipt => item !== null)
      .slice(0, MAX_RECEIPTS);
    if (receipts.length > 0) {
      turn.receipts = receipts;
    }
  }
  return turn;
}

const MAX_RECEIPTS = 32;

function normalizeReceipt(value: unknown): AssistantReadReceipt | null {
  if (!isRecord(value)) {
    return null;
  }
  const { tool, summary } = value;
  if (
    typeof tool !== "string" ||
    tool === "" ||
    typeof summary !== "string" ||
    summary === ""
  ) {
    return null;
  }
  return { tool, summary: summary.slice(0, 200) };
}

/**
 * Accept only well-formed conversations from storage. A corrupt or older
 * payload is dropped item by item rather than breaking the assistant.
 */
export function normalizeConversations(value: unknown): AssistantConversation[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const conversations: AssistantConversation[] = [];
  for (const candidate of value) {
    if (!isRecord(candidate)) {
      continue;
    }
    const { id, title, createdAt, updatedAt } = candidate;
    if (typeof id !== "string" || id === "" || seen.has(id)) {
      continue;
    }
    const messages = Array.isArray(candidate.messages)
      ? candidate.messages
          .map(normalizeTurn)
          .filter((turn): turn is ChatTurn => turn !== null)
      : [];
    seen.add(id);
    const created =
      typeof createdAt === "string" && createdAt !== ""
        ? createdAt
        : new Date(0).toISOString();
    conversations.push({
      id,
      title:
        typeof title === "string" && title.trim() !== ""
          ? title
          : deriveConversationTitle(messages),
      createdAt: created,
      updatedAt:
        typeof updatedAt === "string" && updatedAt !== "" ? updatedAt : created,
      pinned: candidate.pinned === true,
      archived: candidate.archived === true,
      ...(typeof candidate.model === "string" && candidate.model.trim() !== ""
        ? { model: candidate.model.trim() }
        : {}),
      messages,
    });
  }
  return conversations.slice(0, MAX_CONVERSATIONS);
}

/** Pinned chats first, then the most recently updated. */
export function sortConversations(
  conversations: AssistantConversation[],
): AssistantConversation[] {
  return [...conversations].sort((left, right) => {
    if (left.pinned !== right.pinned) {
      return left.pinned ? -1 : 1;
    }
    return right.updatedAt.localeCompare(left.updatedAt);
  });
}

/** Match the drawer search against titles and message text. */
export function filterConversations(
  conversations: AssistantConversation[],
  query: string,
): AssistantConversation[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") {
    return conversations;
  }
  return conversations.filter(
    (conversation) =>
      conversation.title.toLowerCase().includes(needle) ||
      conversation.messages.some((turn) =>
        turn.content.toLowerCase().includes(needle),
      ),
  );
}

/** Expand an attached text file into the prompt sent to the provider. */
export function buildTurnContent(turn: ChatTurn): string {
  if (!turn.attachments || turn.attachments.length === 0) {
    return turn.content;
  }
  const blocks = turn.attachments.map(
    (attachment) =>
      `--- Attached file: ${attachment.name} ---\n${attachment.content}\n--- End of ${attachment.name} ---`,
  );
  return [turn.content, ...blocks].filter((part) => part.trim() !== "").join("\n\n");
}

export function loadConversations(): AssistantConversation[] {
  try {
    const raw = window.localStorage.getItem(ASSISTANT_CONVERSATIONS_STORAGE);
    if (raw === null) {
      return [];
    }
    return normalizeConversations(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveConversations(
  conversations: AssistantConversation[],
): void {
  try {
    window.localStorage.setItem(
      ASSISTANT_CONVERSATIONS_STORAGE,
      JSON.stringify(conversations.slice(0, MAX_CONVERSATIONS)),
    );
  } catch {
    // Browser storage can be unavailable; history then lasts this session.
  }
}

export function loadActiveConversationId(): string | null {
  try {
    return window.localStorage.getItem(ASSISTANT_ACTIVE_STORAGE);
  } catch {
    return null;
  }
}

export function saveActiveConversationId(id: string | null): void {
  try {
    if (id === null) {
      window.localStorage.removeItem(ASSISTANT_ACTIVE_STORAGE);
    } else {
      window.localStorage.setItem(ASSISTANT_ACTIVE_STORAGE, id);
    }
  } catch {
    // Browser storage can be unavailable; the choice then lasts this session.
  }
}

export function loadAssistantMode(): AssistantMode {
  try {
    const value = window.localStorage.getItem(ASSISTANT_MODE_STORAGE);
    return isAssistantMode(value) ? value : "chat";
  } catch {
    return "chat";
  }
}

export function saveAssistantMode(mode: AssistantMode): void {
  try {
    window.localStorage.setItem(ASSISTANT_MODE_STORAGE, mode);
  } catch {
    // Browser storage can be unavailable; the choice then lasts this session.
  }
}

/**
 * Clamp a requested chat text size to the supported range and snap it to a
 * whole 10% step. Only the assistant panel uses this value; the application
 * zoom is separate.
 */
export function clampAssistantFontSize(value: number): number {
  if (!Number.isFinite(value)) {
    return ASSISTANT_FONT_SIZE_DEFAULT;
  }
  const snapped =
    Math.round(value / ASSISTANT_FONT_SIZE_STEP) * ASSISTANT_FONT_SIZE_STEP;
  return Math.min(
    ASSISTANT_FONT_SIZE_MAX,
    Math.max(ASSISTANT_FONT_SIZE_MIN, snapped),
  );
}

export function loadAssistantFontSize(): number {
  try {
    const raw = window.localStorage.getItem(ASSISTANT_FONT_SIZE_STORAGE);
    return raw === null
      ? ASSISTANT_FONT_SIZE_DEFAULT
      : clampAssistantFontSize(Number(raw));
  } catch {
    return ASSISTANT_FONT_SIZE_DEFAULT;
  }
}

export function saveAssistantFontSize(percent: number): void {
  try {
    window.localStorage.setItem(
      ASSISTANT_FONT_SIZE_STORAGE,
      String(clampAssistantFontSize(percent)),
    );
  } catch {
    // Browser storage can be unavailable; the choice then lasts this session.
  }
}

const BASE_SYSTEM_PROMPT =
  "You are the built-in study assistant inside FSRS Cards, a local-first " +
  "spaced-repetition app. Help the user understand their cards, study habits, " +
  "FSRS scheduling, exam planning, and how to use the app. Be concise and " +
  "practical.";

function systemPrompt(library?: AssistantLibraryReader): string {
  if (library) {
    return (
      `${BASE_SYSTEM_PROMPT} You may use the provided read-only tools to look ` +
      "up the learner's notes, cards, decks, note types, and tags. Look things " +
      "up instead of guessing at their content. You cannot create or modify " +
      "anything, and you cannot read anything outside those tools."
    );
  }
  return (
    `${BASE_SYSTEM_PROMPT} You cannot read or modify the user's library ` +
    "unless they paste details into the conversation."
  );
}

/** Show only the last four characters of a stored key. */
export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed === "") {
    return "";
  }
  if (trimmed.length <= 4) {
    return "****";
  }
  return `****${trimmed.slice(-4)}`;
}

function apiKeyStorageKey(provider: AssistantProvider): string {
  return `fsrs-cards.assistant.api-key.${provider}.v1`;
}

export function loadAssistantProvider(): AssistantProvider {
  try {
    const value = window.localStorage.getItem(ASSISTANT_PROVIDER_STORAGE);
    return isAssistantProvider(value) ? value : "anthropic";
  } catch {
    return "anthropic";
  }
}

export function saveAssistantProvider(provider: AssistantProvider): void {
  try {
    window.localStorage.setItem(ASSISTANT_PROVIDER_STORAGE, provider);
  } catch {
    // Browser storage can be unavailable; the choice then lasts this session.
  }
}

function modelStorageKey(provider: AssistantProvider): string {
  return `fsrs-cards.assistant.model.${provider}.v1`;
}

/** The provider's default model, stored per provider. */
export function loadAssistantModel(
  provider: AssistantProvider,
): string {
  try {
    const stored = window.localStorage.getItem(modelStorageKey(provider));
    return stored !== null && isAssistantModel(provider, stored)
      ? stored
      : providerDefaultModel(provider);
  } catch {
    return providerDefaultModel(provider);
  }
}

export function saveAssistantModel(
  provider: AssistantProvider,
  model: string,
): void {
  try {
    window.localStorage.setItem(
      modelStorageKey(provider),
      isAssistantModel(provider, model) ? model : providerDefaultModel(provider),
    );
  } catch {
    // Browser storage can be unavailable; the choice then lasts this session.
  }
}

function libraryReadStorageKey(provider: AssistantProvider): string {
  return `fsrs-cards.assistant.library-read.${provider}.v1`;
}

/**
 * Consent to send library content to one provider. Off unless the learner has
 * explicitly enabled it for that provider.
 */
export function loadAssistantLibraryRead(
  provider: AssistantProvider,
): boolean {
  try {
    return (
      window.localStorage.getItem(libraryReadStorageKey(provider)) === "on"
    );
  } catch {
    return false;
  }
}

export function saveAssistantLibraryRead(
  provider: AssistantProvider,
  enabled: boolean,
): void {
  try {
    if (enabled) {
      window.localStorage.setItem(libraryReadStorageKey(provider), "on");
    } else {
      window.localStorage.removeItem(libraryReadStorageKey(provider));
    }
  } catch {
    // Browser storage can be unavailable; the choice then lasts this session.
  }
}

export function loadAssistantApiKey(
  provider: AssistantProvider,
): string | null {
  try {
    const stored = window.localStorage.getItem(apiKeyStorageKey(provider));
    if (stored !== null) {
      return stored;
    }
    if (provider === "anthropic") {
      return window.localStorage.getItem(LEGACY_API_KEY_STORAGE);
    }
    return null;
  } catch {
    return null;
  }
}

export function saveAssistantApiKey(
  provider: AssistantProvider,
  key: string,
): void {
  try {
    window.localStorage.setItem(apiKeyStorageKey(provider), key.trim());
  } catch {
    // Browser storage can be unavailable; the key then lasts for this session.
  }
}

export function clearAssistantApiKey(provider: AssistantProvider): void {
  try {
    window.localStorage.removeItem(apiKeyStorageKey(provider));
  } catch {
    // Nothing to remove when storage is unavailable.
  }
}

/** A non-Anthropic provider returned an error or an unexpected response. */
export class AssistantProviderError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message || `HTTP ${status}`);
    this.name = "AssistantProviderError";
  }
}

export function assistantErrorMessage(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) {
    return "That Anthropic API key was rejected. Update it from the ⋯ menu.";
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return "This Anthropic API key does not have permission for that request.";
  }
  if (error instanceof Anthropic.RateLimitError) {
    return "Anthropic is rate limiting requests. Try again shortly.";
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return "Could not reach Anthropic. Check this device's network.";
  }
  if (error instanceof Anthropic.APIError) {
    return `Anthropic error${error.status ? ` ${error.status}` : ""}: ${error.message}`;
  }
  if (error instanceof AssistantProviderError) {
    if (error.status === 401 || error.status === 403) {
      return "That API key was rejected. Update it from the ⋯ menu.";
    }
    if (error.status === 429) {
      return "The provider is rate limiting requests. Try again shortly.";
    }
    if (error.status >= 500) {
      return "The provider is temporarily unavailable. Try again shortly.";
    }
    return `Provider error${error.status ? ` ${error.status}` : ""}: ${error.message}`;
  }
  if (error instanceof TypeError) {
    return "Could not reach the provider. Check the network and the API key.";
  }
  return error instanceof Error ? error.message : "The assistant request failed.";
}

export const MAX_TOOL_ROUNDS = 8;
export const MAX_TOOL_RESULT_CHARS = 16_000;
const DEFAULT_SEARCH_LIMIT = 20;
const MAX_SEARCH_LIMIT = 50;
const MAX_SEARCH_QUERY_CHARS = 500;
const MAX_FIELD_CHARS = 4_000;
const TOOL_LIMIT_MESSAGE =
  "I stopped because this reply reached the lookup limit. Ask me to continue if you need more.";

export const ASSISTANT_READ_TOOL_NAMES = [
  "search_cards",
  "get_note",
  "list_decks",
  "list_note_types",
  "list_tags",
] as const;

export type AssistantReadToolName = (typeof ASSISTANT_READ_TOOL_NAMES)[number];

interface ReadToolSchema {
  name: AssistantReadToolName;
  description: string;
  parameters: Record<string, unknown>;
}

const READ_TOOL_SCHEMAS: readonly ReadToolSchema[] = [
  {
    name: "search_cards",
    description:
      "Search the learner's cards with Anki-style search syntax. Returns matching cards with their deck path, note type, and a preview of their fields. Supports bare terms plus deck:, tag:, field:, is:, prop:, added:, rated: and OR/negation.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description:
            "Anki-style search, for example 'mitosis deck:Biology' or 'is:due prop:due<=3'.",
        },
        limit: {
          type: "integer",
          description: `Maximum cards to return (1-${MAX_SEARCH_LIMIT}, default ${DEFAULT_SEARCH_LIMIT}).`,
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "get_note",
    description:
      "Read one note and all of its field values by note id. Search results include note ids.",
    parameters: {
      type: "object",
      properties: {
        note_id: { type: "string", description: "The note id from a card row." },
      },
      required: ["note_id"],
      additionalProperties: false,
    },
  },
  {
    name: "list_decks",
    description:
      "List every deck with its id, name, parent id, and position. Build the Parent::Child hierarchy from parent ids.",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "list_note_types",
    description:
      "List the learner's note types with their ids, names, and field names. Use it before interpreting field values.",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "list_tags",
    description: "List the learner's tags with their usage counts.",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
];

/** The subset of the API client the read tools use. */
export interface AssistantLibraryReader {
  searchCards(query: string, limit: number): Promise<unknown>;
  getNote(noteId: string): Promise<unknown>;
  listDecks(): Promise<unknown>;
  listNoteTypes(): Promise<unknown>;
  listTags(): Promise<unknown>;
}

export interface AssistantToolOutcome {
  content: string;
  isError: boolean;
  receipt: AssistantReadReceipt;
}

const ANTHROPIC_WEB_SEARCH_TOOL: Anthropic.WebSearchTool20250305 = {
  type: "web_search_20250305",
  name: "web_search",
  max_uses: 5,
};

/**
 * Anthropic takes the server-side web search tool on every request; the
 * read-only library functions are added only while the consent is on.
 */
export function buildAnthropicTools(
  includeLibrary = true,
): Anthropic.ToolUnion[] {
  return [
    ANTHROPIC_WEB_SEARCH_TOOL,
    ...(includeLibrary
      ? READ_TOOL_SCHEMAS.map((schema) => ({
          name: schema.name,
          description: schema.description,
          input_schema: schema.parameters,
        }))
      : []),
  ] as Anthropic.ToolUnion[];
}

/**
 * The Responses API shape shared by OpenAI and DeepSeek: server-side
 * `web_search` plus the read-only library functions when consented.
 */
export function buildResponsesTools(includeLibrary: boolean): unknown[] {
  return [
    { type: "web_search" },
    ...(includeLibrary
      ? READ_TOOL_SCHEMAS.map((schema) => ({
          type: "function",
          name: schema.name,
          description: schema.description,
          parameters: schema.parameters,
        }))
      : []),
  ];
}

function isReadToolName(value: string): value is AssistantReadToolName {
  return (ASSISTANT_READ_TOOL_NAMES as readonly string[]).includes(value);
}

export interface NormalizedReadToolInput {
  query?: string;
  limit?: number;
  noteId?: string;
  error?: string;
}

export function normalizeReadToolInput(
  name: AssistantReadToolName,
  raw: unknown,
): NormalizedReadToolInput {
  const record = isRecord(raw) ? raw : {};
  if (name === "search_cards") {
    const query =
      typeof record.query === "string" ? record.query.trim() : "";
    if (query === "") {
      return { error: "search_cards needs a non-empty query." };
    }
    const requested =
      typeof record.limit === "number"
        ? record.limit
        : typeof record.limit === "string"
          ? Number(record.limit)
          : DEFAULT_SEARCH_LIMIT;
    const limit = Number.isFinite(requested)
      ? Math.min(MAX_SEARCH_LIMIT, Math.max(1, Math.trunc(requested)))
      : DEFAULT_SEARCH_LIMIT;
    return { query: query.slice(0, MAX_SEARCH_QUERY_CHARS), limit };
  }
  if (name === "get_note") {
    const noteId =
      typeof record.note_id === "string" ? record.note_id.trim() : "";
    if (noteId === "") {
      return { error: "get_note needs a note_id." };
    }
    return { noteId };
  }
  return {};
}

function toolErrorOutcome(
  summary: string,
  message: string,
): AssistantToolOutcome {
  return {
    content: JSON.stringify({ error: message }),
    isError: true,
    receipt: { tool: "error", summary },
  };
}

function truncateText(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  return `${text.slice(0, max)}…[truncated ${text.length - max} characters]`;
}

/** Decks expose only taxonomy fields, never preset or retention settings. */
function boundDecks(value: unknown): unknown {
  if (!Array.isArray(value)) {
    return value;
  }
  return value.map((deck) =>
    isRecord(deck)
      ? {
          deck_id: deck.deck_id,
          name: deck.name,
          parent_id: deck.parent_id ?? null,
          position: deck.position,
        }
      : deck,
  );
}

/** Note types expose names and field names, never templates or LaTeX. */
function boundNoteTypes(value: unknown): unknown {
  if (!Array.isArray(value)) {
    return value;
  }
  return value.map((noteType) =>
    isRecord(noteType)
      ? {
          note_type_id: noteType.note_type_id,
          key: noteType.key,
          name: noteType.name,
          kind: noteType.kind,
          note_count: noteType.note_count,
          fields: Array.isArray(noteType.fields)
            ? noteType.fields.map((field) =>
                isRecord(field) && typeof field.name === "string"
                  ? field.name
                  : field,
              )
            : [],
        }
      : noteType,
  );
}

/** Keep field values within the per-field bound. */
function boundFields(value: unknown): unknown {
  if (!isRecord(value)) {
    return value;
  }
  const fields: Record<string, string> = {};
  for (const [key, fieldValue] of Object.entries(value)) {
    fields[key] =
      typeof fieldValue === "string"
        ? truncateText(fieldValue, MAX_FIELD_CHARS)
        : String(fieldValue ?? "");
  }
  return fields;
}

/** Card identity and template only; scheduling state stays out of this slice. */
function boundNoteCards(value: unknown): unknown {
  if (!Array.isArray(value)) {
    return value;
  }
  return value.map((card) =>
    isRecord(card)
      ? {
          card_id: card.card_id,
          card_definition_id: card.card_definition_id,
          ordinal: card.ordinal,
          template: card.template,
        }
      : card,
  );
}

/** Keep one note's field values and card references within scope. */
function boundNote(note: unknown): unknown {
  if (!isRecord(note)) {
    return note;
  }
  return {
    ...note,
    fields: boundFields(note.fields),
    cards: boundNoteCards(note.cards),
  };
}

/** A card row exposes content and identity, never scheduling or card options. */
function boundCardRow(row: unknown): unknown {
  if (!isRecord(row)) {
    return row;
  }
  return {
    card_id: row.card_id,
    note_id: row.note_id,
    deck_id: row.deck_id,
    deck_path: row.deck_path,
    note_type_name: row.note_type_name,
    template_name: row.template_name,
    field_names: row.field_names,
    fields: boundFields(row.fields),
    tags: row.tags,
    sort_field: row.sort_field,
    sort_field_name: row.sort_field_name,
  };
}

function boundBrowserPage(value: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    return value;
  }
  return {
    total: value.total,
    limit: value.limit,
    offset: value.offset,
    items: value.items.map(boundCardRow),
  };
}

function serializeToolResult(value: unknown): string {
  let text: string;
  try {
    text = JSON.stringify(value);
  } catch {
    return JSON.stringify({ error: "The lookup returned unserializable data." });
  }
  if (text.length <= MAX_TOOL_RESULT_CHARS) {
    return text;
  }
  return JSON.stringify({
    truncated: true,
    note: "The lookup was too large. Ask for a narrower search or a specific note.",
    content: text.slice(0, MAX_TOOL_RESULT_CHARS),
  });
}

/**
 * Run one read-only tool against the API. Tool failures are returned to the
 * model as data; they never abort the chat turn.
 */
export async function executeReadTool(
  library: AssistantLibraryReader,
  name: string,
  rawInput: unknown,
): Promise<AssistantToolOutcome> {
  if (!isReadToolName(name)) {
    return toolErrorOutcome(`Unknown tool ${name}`, `Unknown tool: ${name}`);
  }
  const args = normalizeReadToolInput(name, rawInput);
  if (args.error) {
    return toolErrorOutcome(`Invalid ${name} call`, args.error);
  }
  try {
    if (
      name === "search_cards" &&
      typeof args.query === "string" &&
      typeof args.limit === "number"
    ) {
      const result = await library.searchCards(args.query, args.limit);
      return {
        content: serializeToolResult(boundBrowserPage(result)),
        isError: false,
        receipt: {
          tool: name,
          summary: `Searched cards for “${args.query}” (${args.limit} max)`,
        },
      };
    }
    if (name === "get_note" && typeof args.noteId === "string") {
      const result = await library.getNote(args.noteId);
      return {
        content: serializeToolResult(boundNote(result)),
        isError: false,
        receipt: { tool: name, summary: `Read note ${args.noteId}` },
      };
    }
    if (name === "list_decks") {
      return {
        content: serializeToolResult(boundDecks(await library.listDecks())),
        isError: false,
        receipt: { tool: name, summary: "Listed decks" },
      };
    }
    if (name === "list_note_types") {
      return {
        content: serializeToolResult(
          boundNoteTypes(await library.listNoteTypes()),
        ),
        isError: false,
        receipt: { tool: name, summary: "Listed note types" },
      };
    }
    return {
      content: serializeToolResult(await library.listTags()),
      isError: false,
      receipt: { tool: name, summary: "Listed tags" },
    };
  } catch (error) {
    return toolErrorOutcome(
      `${name} failed`,
      error instanceof Error ? error.message : "The lookup failed.",
    );
  }
}

export function parseToolArguments(
  raw: unknown,
): { ok: true; value: unknown } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === "") {
    return { ok: true, value: {} };
  }
  if (typeof raw === "object") {
    return { ok: true, value: raw };
  }
  if (typeof raw !== "string") {
    return { ok: false, error: "Tool arguments were not an object." };
  }
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false, error: "Tool arguments were not valid JSON." };
  }
}

async function askAnthropic(
  apiKey: string,
  turns: ChatTurn[],
  model: string,
  library?: AssistantLibraryReader,
): Promise<AssistantReply> {
  const client = new Anthropic({
    apiKey,
    baseURL: "https://api.anthropic.com",
    dangerouslyAllowBrowser: true,
  });
  const messages: Anthropic.MessageParam[] = turns.map((turn) => ({
    role: turn.role,
    content: turn.content,
  }));
  const receipts: AssistantReadReceipt[] = [];
  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    const response = await client.messages.create({
      model,
      max_tokens: 4096,
      system: systemPrompt(library),
      messages,
      tools: buildAnthropicTools(library !== undefined),
    });
    if (response.stop_reason === "refusal") {
      return { text: "I can't help with that request.", receipts };
    }
    const parts: string[] = [];
    for (const block of response.content) {
      if (block.type === "text") {
        parts.push(block.text);
      }
    }
    const text = parts.join("\n").trim();
    const toolUses = response.content.filter(
      (block): block is Anthropic.ToolUseBlock => block.type === "tool_use",
    );
    if (!library || toolUses.length === 0) {
      return { text, receipts };
    }
    if (round === MAX_TOOL_ROUNDS - 1) {
      return { text: text || TOOL_LIMIT_MESSAGE, receipts };
    }
    messages.push({ role: "assistant", content: response.content });
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const use of toolUses) {
      const outcome = await executeReadTool(library, use.name, use.input);
      receipts.push(outcome.receipt);
      results.push({
        type: "tool_result",
        tool_use_id: use.id,
        content: outcome.content,
        is_error: outcome.isError,
      });
    }
    messages.push({ role: "user", content: results });
  }
  return { text: TOOL_LIMIT_MESSAGE, receipts };
}

function providerErrorMessage(body: unknown, status: number): string {
  return typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof (body as { error?: { message?: unknown } }).error?.message ===
      "string"
    ? (body as { error: { message: string } }).error.message
    : `HTTP ${status}`;
}

interface ResponsesTransportOptions {
  endpoint: string;
  apiKey: string;
  turns: ChatTurn[];
  model: string;
  library?: AssistantLibraryReader;
  reasoning?: Record<string, unknown>;
}

/**
 * The Responses API used by OpenAI and DeepSeek. Both declare the server-side
 * `web_search` tool: the provider decides when a search is needed and folds
 * the results into the answer. Client function calls (library reads) run in a
 * bounded loop.
 */
async function askResponses({
  endpoint,
  apiKey,
  turns,
  model,
  library,
  reasoning,
}: ResponsesTransportOptions): Promise<AssistantReply> {
  const input: Array<Record<string, unknown>> = turns.map((turn) => ({
    role: turn.role,
    content: turn.content,
  }));
  const receipts: AssistantReadReceipt[] = [];

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        instructions: systemPrompt(library),
        input,
        tools: buildResponsesTools(library !== undefined),
        ...(reasoning ? { reasoning } : {}),
        max_output_tokens: 4096,
        stream: false,
      }),
    });
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    if (!response.ok) {
      throw new AssistantProviderError(
        response.status,
        providerErrorMessage(body, response.status),
      );
    }
    if (
      isRecord(body) &&
      body.status === "failed" &&
      typeof body.error === "object" &&
      body.error !== null
    ) {
      throw new AssistantProviderError(
        response.status,
        providerErrorMessage(body, response.status),
      );
    }
    const output =
      isRecord(body) && Array.isArray(body.output) ? body.output : [];
    const text = extractResponsesOutputText(body);
    const calls = output.filter(
      (item): item is Record<string, unknown> =>
        isRecord(item) && item.type === "function_call",
    );
    if (!library || calls.length === 0) {
      if (text === "") {
        throw new AssistantProviderError(
          response.status,
          "The provider returned an empty response.",
        );
      }
      return { text, receipts };
    }
    if (round === MAX_TOOL_ROUNDS - 1) {
      return { text: text || TOOL_LIMIT_MESSAGE, receipts };
    }
    for (const call of calls) {
      input.push(call);
    }
    for (const call of calls) {
      const name = typeof call.name === "string" ? call.name : "";
      const parsed = parseToolArguments(call.arguments);
      const outcome = parsed.ok
        ? await executeReadTool(library, name, parsed.value)
        : toolErrorOutcome(`Invalid ${name || "tool"} call`, parsed.error);
      receipts.push(outcome.receipt);
      input.push({
        type: "function_call_output",
        call_id: typeof call.call_id === "string" ? call.call_id : "",
        output: outcome.content,
      });
    }
  }
  return { text: TOOL_LIMIT_MESSAGE, receipts };
}

/**
 * Pull the assistant text out of a Responses API payload. Only `message`
 * items contribute; `output_text` parts are joined in order and `reasoning`
 * and `web_search_call` items are skipped.
 */
export function extractResponsesOutputText(body: unknown): string {
  if (!isRecord(body) || !Array.isArray(body.output)) {
    return "";
  }
  const parts: string[] = [];
  for (const item of body.output) {
    if (!isRecord(item) || item.type !== "message") {
      continue;
    }
    if (!Array.isArray(item.content)) {
      continue;
    }
    for (const part of item.content) {
      if (
        isRecord(part) &&
        part.type === "output_text" &&
        typeof part.text === "string"
      ) {
        parts.push(part.text);
      }
    }
  }
  return parts.join("\n").trim();
}

/**
 * DeepSeek's Responses API. Unlike its OpenAI-compatible chat-completions
 * endpoint, this surface offers a server-side `web_search` tool: DeepSeek runs
 * the search itself and folds the results into the answer. Thinking is turned
 * off to match the chat behavior of the previous `deepseek-chat` model and to
 * keep the output budget for the visible reply.
 */
async function askDeepSeek(
  apiKey: string,
  turns: ChatTurn[],
  model: string,
  library?: AssistantLibraryReader,
): Promise<AssistantReply> {
  return askResponses({
    endpoint: providerDefinition("deepseek").endpoint,
    apiKey,
    turns,
    model,
    library,
    reasoning: { effort: "none" },
  });
}

async function askOpenAi(
  apiKey: string,
  turns: ChatTurn[],
  model: string,
  library?: AssistantLibraryReader,
): Promise<AssistantReply> {
  return askResponses({
    endpoint: providerDefinition("openai").endpoint,
    apiKey,
    turns,
    model,
    library,
  });
}

/**
 * Send the conversation directly to the selected provider from the webview.
 * Keys are the user's own, live only in this browser profile per provider, and
 * never reach the local FSRS backend.
 */
export async function askAssistant(
  provider: AssistantProvider,
  apiKey: string,
  turns: ChatTurn[],
  requestedModel?: string | null,
  library?: AssistantLibraryReader,
): Promise<AssistantReply> {
  const model = resolveAssistantModel(provider, requestedModel);
  if (provider === "anthropic") {
    return askAnthropic(apiKey, turns, model, library);
  }
  if (provider === "deepseek") {
    return askDeepSeek(apiKey, turns, model, library);
  }
  return askOpenAi(apiKey, turns, model, library);
}
