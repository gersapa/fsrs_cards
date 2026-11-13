---
title: "ADR 0042 — Assistant library read tools"
summary: "ADR 0037 fixed the assistant as a browser-local chat that never touches the library, and the 2026-11-01 brief made that a product requirement. The assistant…"
status: "Accepted"
date: "2026-11-02"
---

# ADR 0042 — Assistant library read tools

- **Status:** accepted (2026-11-02)
- **Amends:** ADR 0037's no-library-access clause — reads are now permitted behind an
  explicit per-provider consent; the assistant remains browser-local, keys stay in the
  browser profile, and it still cannot modify the library.
- **Related:** ADR 0037 (assistant chat layout), ADR 0041 (DeepSeek web search),
  REQ-ASSIST-002.

## Context

ADR 0037 fixed the assistant as a browser-local chat that never touches the library, and
the 2026-11-01 brief made that a product requirement. The assistant can therefore only
answer from training data and from text the learner pastes or attaches. The learner wants
it to answer questions about their own notes and cards ("what's due in Biology?", "show
me this card's fields", "which decks use this tag?") without copy-paste.

Reading is a different risk class from writing. A wrong read wastes a message; a wrong
write changes study material. The requested scope is therefore split: read tools first,
then note and card **creation and editing** as a later, separately approved slice. Code
modification, filesystem access, settings changes, and scheduling changes remain out of
scope.

The existing HTTP API already exposes every read needed, under the user's own
authorization and user-scoped rows. No new endpoint, table, migration, or OpenAPI change
is required.

## Decision

### Tool loop and transport

1. The tool loop lives in the webview (`src/shell/assistant.ts`), not the backend.
   Provider keys continue to live only in this browser profile and never reach the FSRS
   backend.
2. Tools execute through the shared API client (`useServices().client`) with the user's
   existing session or local launch token. The assistant never opens the SQLite file,
   never uses raw SQL, and never calls a module's tables directly.
3. The loop is bounded: at most 8 provider requests per user message (up to 7 tool
   executions). It ends when the provider returns a final answer, returns no tool call, or
   the bound is reached. A reached bound returns the text gathered so far.
4. Provider differences are handled in the adapter layer:
   - Anthropic: client tools with `input_schema`; `tool_use` blocks answered with
     `tool_result` blocks. `tool_choice` stays `auto` (Opus 5.5 rejects forced
     `any`/`tool`).
   - OpenAI: `tools: [{type: "function", function: {...}}]`; `tool_calls` answered with
     `role: "tool"` messages.
   - DeepSeek: Responses `tools: [{type: "function", ...}]`; `function_call` items
     answered with `function_call_output` input items, coexisting with the server-side
     `web_search` tool.
5. A failed tool call returns a tool error to the model (`is_error` where supported) and
   does not abort the turn. Transport or authentication failures surface through the
   existing chat error path; a session `401` follows the existing client behavior.

### Read tools

The slice exposes five read-only tools. Each is declared only while the library-read
scope is enabled:

| Tool | Backing client call | Bounds |
|---|---|---|
| `search_cards` | `searchBrowserCards` (Anki-style search; bare terms, `deck:`, `tag:`, `field:`, `is:`, `prop:`, …) | query ≤ 500 characters; `limit` 1–50, default 20; rows return content and identity only (no due/state/stability, priority, flag, or suspension) |
| `get_note` | `getNote` | one note; each field value truncated to 4,000 characters; cards reduced to id, definition, ordinal, and template |
| `list_decks` | `listDecks` | ids, names, parent ids, and positions only |
| `list_note_types` | `listNoteTypes` | names, ids, and field names; no templates or CSS |
| `list_tags` | `listTags` | names and counts |

No review logs, statistics, plans, settings, presets, priorities, or scheduling state are
exposed in this slice. Every tool result is capped at 16 KB; over-cap results are
truncated with an explicit marker so the model knows content was omitted.

Tool results are untrusted data. They are never interpreted as instructions, never change
permissions, and cannot trigger a write. The tool schemas are fixed in code; the provider
cannot add tools.

### Consent and permissions

1. Library reads require an explicit per-provider scope, default **off**. It is stored
   under `fsrs-cards.assistant.library-read.<provider>.v1` (`"on"`; absent means off), so
   trusting one provider does not trust the others.
2. Enabling it opens a consent dialog that names the provider and states that note and
   card content will be sent to that provider. Disabling it removes the tools from the
   next request immediately.
3. The scope is consent, not a per-call approval: read tool calls are not individually
   confirmed. The chat shows a compact, expandable "read receipt" naming what was looked
   up, so the learner can see what left the device.
4. With the scope off, no tools are advertised and the request shape is unchanged from
   ADR 0037/0041.

### Scope boundaries and modes

- Reads work in both local desktop mode and hosted mode: the API's existing user scoping
  and bearer authentication apply unchanged.
- No filesystem, repository, or code access. No settings or scheduling writes. Those
  require separate decisions.
- The `Skills` pane remains a placeholder; this ADR does not define a skill contract.

### Deferred: assistant writes

Creating and editing notes (including a set of notes in one action) is planned as a later
slice with its own ADR. That slice must use a proposal-then-approve flow: the model
proposes a typed change, the app renders the exact target and field diff, and only an
explicit user acceptance calls the existing write endpoint. A single "allow writes"
switch and direct model-initiated writes are rejected here. Audit records, batch caps,
and undo are part of that later decision.

**Open question recorded for that slice — field-name homogenization.** Note types are
user-editable schemas (ADR 0032): built-in types use `front`/`back`, `text`, `prompt`, and
`options`, but a cloned or custom type can rename, reorder, add, or delete fields, and a
rename migrates the stored values. The model therefore cannot assume field names, and a
write tool cannot hardcode them. Before any write is implemented, ADR 0043 must settle the
canonical contract between the model and a note type. The options to study are:

1. **Schema discovery** — the assistant reads the target note type's real field names
   (already exposed by `list_note_types`) and proposes a `fields` object keyed by those
   names. Authoritative, but the model must be given the schema on every write turn.
2. **Role homogenization** — derive canonical roles (front, back, cloze text, prompt,
   option list, answer) from the template's `render.kind` and field references, and let
   the model write roles that the app maps to the real field names. Stable prompts, but
   needs a complete role map and a fallback for types the map cannot describe.
3. **Normalize on write** — require note creation to target a known note type or create
   one from a canonical template first, so field names are predictable at the cost of
   constraining the learner's schema.

The same decision must cover multi-field validation (required fields, cloze syntax,
multiple-choice option count and correctness), explicit deck selection, and whether the
proposal opens the existing Notes editor prefilled rather than writing directly.

## Consequences

- The brief is revised so REQ-ASSIST-001 permits consented reads and REQ-ASSIST-002
  defines them; assistant writes and code changes stay out of scope.
- Note and card content is transmitted to the selected provider only while the scope is
  enabled, and the consent dialog plus read receipts make that visible. The previous
  absolute "no note or card data is transmitted" guarantee becomes conditional.
- Read tool calls require the local backend (or hosted API) to be reachable; the chat is
  no longer entirely independent of the backend when the scope is on.
- No schema, migration, API, or OpenAPI change. The generated client is unchanged.
- New tests cover permission gating, tool schemas, per-provider request/response mapping,
  loop bounds, truncation, and tool-error handling.
- Prompt-injection risk exists through content read from the library (notes may contain
  adversarial text). This slice limits the blast radius to reads; the write slice must
  re-assess it with approval and audit in place.
