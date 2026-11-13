---
title: "ADR 0041 — DeepSeek web search for the assistant"
summary: "ADR 0037 fixed the assistant as a browser-only chat that calls the selected provider directly from the webview. Every provider was called as a plain…"
status: "Accepted"
date: "2026-11-02"
---

# ADR 0041 — DeepSeek web search for the assistant

- **Status:** accepted (2026-11-02)
- **Related:** ADR 0037 (assistant chat layout and local conversation history)

## Context

ADR 0037 fixed the assistant as a browser-only chat that calls the selected provider
directly from the webview. Every provider was called as a plain completion: Anthropic
through `@anthropic-ai/sdk`, and OpenAI/DeepSeek through their OpenAI-compatible
`/chat/completions` endpoints. No request declared tools, so the assistant could only
answer from the model's training data. Asking it to look up a current page or find an
image produced a refusal to fetch the web rather than a search.

DeepSeek's chat-completions endpoint still offers only client-defined `function` tools.
Its Responses API (`POST https://api.deepseek.com/responses`) adds a server-side
`web_search` tool: DeepSeek runs the search itself, folds the results into the model
context, and continues the answer. The tool is supported only by `deepseek-v4-pro`;
`deepseek-flash` silently ignores it. The endpoint is the same host the desktop CSP
already permits, so no backend, CSP, or schema change is involved.

## Decision

1. The DeepSeek provider uses the Responses API at
   `https://api.deepseek.com/responses`. Its offered models are `deepseek-flash`
   (DeepSeek-V4.1 Flash, the default) and `deepseek-v4-pro`.
2. Every DeepSeek request declares `tools: [{"type": "web_search"}]`. The model decides
   when a search is needed; there is no separate in-app toggle. Search billing
   (per 1,000 searches) is the user's own provider account. The official reference still
   names `deepseek-v4-pro` as the model that honours the tool and says other models
   ignore it; independent integrations report it working on Flash, and declaring an
   ignored tool is harmless, so both models receive it.
3. Thinking is sent as `reasoning: {effort: "none"}` to preserve the concise,
   non-thinking behavior of the previous `deepseek-chat` model and to keep the
   `max_output_tokens` budget available for the visible reply.
4. Only `message` items with `output_text` parts are rendered; `reasoning` and
   `web_search_call` items are ignored. This endpoint does not return separate citation
   blocks, so sources appear only as links the model writes into its answer.
5. Anthropic and OpenAI keep their current transports. Their own server-side search tools
   can be added later without revisiting this decision.
6. Model choice is part of the assistant configuration. Each provider declares an
   ordered model list and one default. Assistant settings store a default per provider
   under `fsrs-cards.assistant.model.<provider>.v1`; the chat page carries a compact
   model picker that overrides the default for the active conversation, and the choice
   persists with that conversation. A stored conversation model that does not belong to
   the active provider falls back to that provider's default.

## Consequences

- DeepSeek answers can now reflect current web content and cite pages as links.
- DeepSeek requests become somewhat slower and may incur search charges.
- `deepseek-flash` replaces `deepseek-chat` as the DeepSeek default, so previous model
  behavior and pricing change even for questions that trigger no search.
- Users can trade cost and latency against capability per provider and per chat without
  editing code or re-entering keys.
- The assistant still cannot display remote images: the endpoint returns text, and the
  desktop CSP restricts `img-src` to local, `data:`, and `blob:` sources.
