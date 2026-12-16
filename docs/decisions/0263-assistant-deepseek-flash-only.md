---
title: "0263 — Assistant DeepSeek Flash only with DeepSeek web tools"
summary: "DeepSeek V4 Pro is removed; deepseek-flash is the sole DeepSeek assistant model and declares the deepseek_web_search and deepseek_read_url web tools instead of the Pro-only web_search."
status: "Accepted"
date: "2026-12-16"
---

# 0263 — Assistant DeepSeek Flash only with DeepSeek web tools

- **Status:** Accepted
- **Date:** 2026-12-16
- **Related:** ADR 0041 (DeepSeek web search), ADR 0042 (read-only library tools),
  ADR 0044 (assistant web search across providers)

## Context

ADRs 0041 and 0044 declared the Responses API `web_search` tool, which DeepSeek
supports only with `deepseek-v4-pro`; `deepseek-flash` ignored it. DeepSeek has since
added the `deepseek_web_search` and `deepseek_read_url` web tools, documented for
`deepseek-flash` across its Messages, Responses, and Chat Completions APIs. These tools
cannot be declared together with `web_search`. The app kept Pro as the DeepSeek default
with Flash labelled "no search" and a hint to switch, which no longer matches the
provider.

## Decision

1. **Flash only.** The DeepSeek provider offers only `deepseek-flash` (labelled
   "V4.1 Flash"), and it is the default. `deepseek-v4-pro` is removed from the app's
   model list; a conversation or setting that still names it falls back to
   `deepseek-flash` through the existing model resolution. The "no search" label and
   in-chat hint are removed.
2. **DeepSeek web tools.** DeepSeek requests to the Responses API declare
   `{"type": "deepseek_web_search"}` and `{"type": "deepseek_read_url"}` instead of
   `{"type": "web_search"}`, so Flash can search and read pages and the tools are never
   mixed with the Pro-only tool.
3. **OpenAI unchanged.** OpenAI still declares `{"type": "web_search"}` and Anthropic
   still declares `web_search_20250305`. DeepSeek keeps `reasoning: {effort: "none"}`,
   which still allows web search and matches the existing non-thinking behavior.
4. Search remains provider-side, model-initiated, and free of per-search charges beyond
   token usage. There is no backend, schema, CSP, or API-contract change.

## Consequences

- DeepSeek chats always use Flash, with lower cost and faster replies than Pro.
- Flash can search and read web pages; sources appear as links the model writes, and
  server-side `web_search_call`/`reasoning` items are still ignored by the parser.
- Existing conversations saved with `deepseek-v4-pro` continue to load and use Flash.
- ADR 0041's two-model list and ADR 0044's Pro requirement are superseded for the
  DeepSeek provider.
