---
title: "0044 — Assistant web search across providers"
summary: "It kept deepseek-flash as the DeepSeek default. DeepSeek's reference states that web_search is honoured only by deepseek-v4-pro; Flash silently ignores the…"
status: "Accepted"
date: "2026-11-02"
---

# 0044 — Assistant web search across providers

- **Status:** Accepted
- **Date:** 2026-11-02
- **Related:** ADR 0037 (assistant chat layout), ADR 0041 (DeepSeek web search),
  ADR 0042 (read-only library tools)

## Context

ADR 0041 gave DeepSeek's Responses API a server-side `web_search` tool, but two gaps kept
the assistant from searching in practice:

- It kept `deepseek-flash` as the DeepSeek default. DeepSeek's reference states that
  `web_search` is honoured only by `deepseek-v4-pro`; Flash silently ignores the tool. The
  default assistant therefore still answered “I can't search the web”. Its own model
  picker did not say which models can search.
- Anthropic and OpenAI were left on transports with no search tool: Anthropic messages
  carried only client functions (and only with library consent), and OpenAI used
  chat completions, whose plain `gpt-4o` models do not expose server-side search. Those
  providers could never search.

The requirement is search on demand and when the model judges it necessary, using the
user's own provider key, without a backend search service.

## Decision

1. **Search is provider-side and automatic.** Every request declares the provider's
   server-side search tool, even when library access is off. The model decides when to
   search; the app keeps no search index, toggle, or receipt.
2. **DeepSeek** keeps the Responses API (`https://api.deepseek.com/responses`) and always
   sends `tools: [{"type": "web_search"}, ...]`. `deepseek-v4-pro` becomes the default
   because it honours the tool. `deepseek-flash` stays selectable, is labelled
   “V4.1 Flash (no search)”, and shows an in-chat hint pointing at V4 Pro when chosen.
3. **Anthropic** requests declare the server-side `web_search_20250305` tool
   (`name: "web_search"`, `max_uses: 5`) alongside the read-only library functions while
   that consent is on. The Anthropic client pins its base URL to
   `https://api.anthropic.com` so an ambient `ANTHROPIC_BASE_URL` cannot redirect the
   user's key.
4. **OpenAI** moves from chat completions to the Responses API
   (`https://api.openai.com/v1/responses`) and declares `{"type": "web_search"}` there,
   sharing the Responses transport with DeepSeek. OpenAI requests omit DeepSeek's
   `reasoning` field.
5. **Responses parsing is shared.** Only `message` items with `output_text` parts become
   the reply; `reasoning`, `web_search_call`, and other items are ignored. A provider-side
   search adds no in-app receipt; sources appear only as links the model writes into its
   answer. Client function calls continue through the bounded library loop (ADR 0042).
6. Search usage (per search, plus tokens) is billed by the user's provider account.
   Building a local search service or proxying search through the FSRS backend remains out
   of scope, and no backend, schema, CSP, or API-contract change is involved.

## Consequences

- The DeepSeek default changes from Flash to V4 Pro, so out-of-the-box DeepSeek replies
  can search but cost and latency may rise. Flash remains available for cheaper chats and
  is explicitly marked as unable to search.
- OpenAI requests now use the Responses API rather than chat completions, so model
  behavior, error shapes, and response parsing can differ from the previous transport.
- Searches can slow replies and incur provider charges; the app cannot force a search for
  a single turn beyond asking the model in the message.
- All three provider hosts stay the only outbound hosts; keys and chat text still never
  reach the FSRS backend.
- Anthropic search availability depends on the model and account; a rejection surfaces as
  the existing provider-error message.
