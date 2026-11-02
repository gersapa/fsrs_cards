import Anthropic from "@anthropic-ai/sdk";

export const ASSISTANT_PROVIDER_STORAGE =
  "fsrs-cards.assistant.provider.v1";
const LEGACY_API_KEY_STORAGE = "fsrs-cards.assistant.api-key.v1";
const ASSISTANT_MODEL = "claude-opus-5-5";

export type AssistantProvider = "anthropic" | "openai" | "deepseek";

export const ASSISTANT_PROVIDERS: ReadonlyArray<{
  id: AssistantProvider;
  label: string;
  model: string;
  endpoint: string;
}> = [
  {
    id: "anthropic",
    label: "Anthropic",
    model: ASSISTANT_MODEL,
    endpoint: "https://api.anthropic.com/v1/messages",
  },
  {
    id: "openai",
    label: "OpenAI",
    model: "gpt-4o-mini",
    endpoint: "https://api.openai.com/v1/chat/completions",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    model: "deepseek-chat",
    endpoint: "https://api.deepseek.com/chat/completions",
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

function providerDefinition(provider: AssistantProvider) {
  const definition = ASSISTANT_PROVIDERS.find(
    (candidate) => candidate.id === provider,
  );
  if (!definition) {
    throw new Error(`Unknown assistant provider: ${provider}`);
  }
  return definition;
}

export interface AssistantAttachment {
  id: string;
  name: string;
  content: string;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
  attachments?: AssistantAttachment[];
}

export interface AssistantConversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  pinned: boolean;
  archived: boolean;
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
  return turn;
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

const SYSTEM_PROMPT =
  "You are the built-in study assistant inside FSRS Cards, a local-first " +
  "spaced-repetition app. Help the user understand their cards, study habits, " +
  "FSRS scheduling, exam planning, and how to use the app. Be concise and " +
  "practical. You cannot read or modify the user's library unless they paste " +
  "details into the conversation.";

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

async function askAnthropic(
  apiKey: string,
  turns: ChatTurn[],
): Promise<string> {
  const client = new Anthropic({
    apiKey,
    dangerouslyAllowBrowser: true,
  });
  const messages: Anthropic.MessageParam[] = turns.map((turn) => ({
    role: turn.role,
    content: turn.content,
  }));
  const response = await client.messages.create({
    model: ASSISTANT_MODEL,
    max_tokens: 4096,
    system: SYSTEM_PROMPT,
    messages,
  });
  if (response.stop_reason === "refusal") {
    return "I can't help with that request.";
  }
  const parts: string[] = [];
  for (const block of response.content) {
    if (block.type === "text") {
      parts.push(block.text);
    }
  }
  return parts.join("\n").trim();
}

/** OpenAI-compatible chat completions (OpenAI and DeepSeek). */
async function askOpenAiCompatible(
  provider: AssistantProvider,
  apiKey: string,
  turns: ChatTurn[],
): Promise<string> {
  const definition = providerDefinition(provider);
  const response = await fetch(definition.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: definition.model,
      max_tokens: 4096,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        ...turns.map((turn) => ({
          role: turn.role,
          content: turn.content,
        })),
      ],
    }),
  });
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    const message =
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof (body as { error?: { message?: unknown } }).error?.message ===
        "string"
        ? (body as { error: { message: string } }).error.message
        : `HTTP ${response.status}`;
    throw new AssistantProviderError(response.status, message);
  }
  const content =
    typeof body === "object" && body !== null
      ? (body as { choices?: Array<{ message?: { content?: unknown } }> })
          .choices?.[0]?.message?.content
      : undefined;
  if (typeof content !== "string") {
    throw new AssistantProviderError(
      response.status,
      "The provider returned an empty response.",
    );
  }
  return content.trim();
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
): Promise<string> {
  if (provider === "anthropic") {
    return askAnthropic(apiKey, turns);
  }
  return askOpenAiCompatible(provider, apiKey, turns);
}
