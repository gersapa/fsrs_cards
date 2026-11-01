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

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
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
