---
title: "0264 — DeepSeek thinking mode when assistant client tools are declared"
summary: "DeepSeek rejects client function tools with deepseek_web_search unless thinking is on, so requests send reasoning effort low when library consent adds tools and none for plain chats."
status: "Accepted"
date: "2026-12-16"
---

# 0264 — DeepSeek thinking mode when assistant client tools are declared

- **Status:** Accepted
- **Date:** 2026-12-16
- **Related:** ADR 0041 (DeepSeek web search), ADR 0042 (read-only library tools),
  ADR 0263 (DeepSeek Flash only with DeepSeek web tools)

## Context

ADR 0263 moved DeepSeek to `deepseek-flash` with the `deepseek_web_search` and
`deepseek_read_url` web tools, while keeping `reasoning: {effort: "none"}`. DeepSeek rejects
a request that declares client function tools (the library read/propose tools added by
library consent) together with `deepseek_web_search` when thinking is disabled:

> Provider error 400: tools: client tools can only be used together with
> `deepseek_web_search` in thinking mode

Plain chats without library consent declare only the web tools and work with thinking
disabled.

## Decision

DeepSeek requests send `reasoning: {effort: "none"}` when library consent is off, and
`reasoning: {effort: "low"}` when library consent adds client function tools. Any effort
other than `none` enables thinking mode, which DeepSeek accepts alongside the web tools;
`low` keeps reasoning tokens and latency modest. OpenAI and Anthropic requests are
unchanged.

## Consequences

- DeepSeek chats with library access on can search the web without the 400 error; the
  provider may use deep thinking search, which makes up to about 20 tool calls before
  answering.
- Plain DeepSeek chats stay non-thinking and keep the existing response budget.
- Reasoning items in the reply are still ignored by the parser, and the shared
  `max_output_tokens` budget is unchanged.
