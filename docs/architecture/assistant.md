---
title: "AI Assistant Architecture"
summary: "Assistant architecture: reasoning surface, capability broker, read-only tools, consent, proposals, and retrieval."
status: "Accepted"
date: "2026-11-04"
---

# AI Assistant Architecture

- **Status:** Accepted design (2026-11-04; A10 added 2026-11-30). The read-only assistant,
  the A1 context bridge, the A2 proposal store/AI Inbox, the A3 local retrieval index, the
  A4 selection-scoped tag proposals, the A5 rewrite proposals, the A6 organization
  proposals, the A7 bulk jobs, the A8 external MCP bridge, the A9 evaluation/hardening, the
  A10 on-demand review-card read, and the A11 editor-note read are implemented.
  Implementation evidence stays in [the slice roadmap](../tasks/slice-roadmap.md).
- **Date:** 2026-11-04
- **Decisions:** ADR 0037 (chat and local history), ADR 0042 (read tools), ADR 0044 (web
  search), ADR 0263 (DeepSeek Flash-only web tools),
  ADR 0059 (capability broker and approval), ADR 0060 (AI Inbox and proposals),
  ADR 0061 (local retrieval), ADR 0062 (external MCP bridge), ADR 0222 (on-demand current
  card read), ADR 0224 (editor-note read).
- **Plan:** [AI assistant roadmap](../tasks/ai-assistant-roadmap.md).

## 1. Boundary

The assistant is two things with a hard line between them:

1. A **reasoning surface** — the built-in browser-local chat or an external MCP client. It
   reads, explains, drafts, and proposes.
2. A **capability broker** — the app. It owns retrieval, schema discovery, validation,
   proposal storage, approval, and audit.

The reasoning surface never receives SQL, table access, arbitrary HTTP, a filesystem, a
shell, provider keys it does not own, or the approval endpoint. Reads may run
autonomously after consent. Writes are **proposals** that a human approves. There is no
"allow writes" switch (ADR 0059).

## 2. Implemented today

The current assistant is browser-local:

- Three providers: Anthropic, OpenAI, DeepSeek. Keys and conversations live in the browser
  profile; keys never reach the backend (`apps/workbench/src/shell/assistant.ts`).
- Every provider can search the web on the model's own initiative (ADRs 0044 and 0263):
  Anthropic declares `web_search_20250305`, OpenAI declares `web_search`, and DeepSeek is
  Flash-only (`deepseek-flash`) and declares the Responses API web tools
  `deepseek_web_search` and `deepseek_read_url`. Search runs provider-side; the app keeps
  no search index or search receipt.
- Replies render GFM Markdown, including remote `https` images (ADR 0266). The base
  prompt tells the model it can embed a verified direct image URL inline with
  `![alt](https://...)`, must not invent image URLs, and otherwise gives source links.
- A bounded webview tool loop (8 provider round trips) over read-only tools:
  `search_cards`, `get_note`, `get_note_type`, `find_related`, `list_decks`,
  `list_note_types`, `list_tags` (`assistant.ts`). Propose consent adds `propose_notes` and
  `get_inbox_summary`.
- A per-provider `library-read` consent, default off, stored under
  `fsrs-cards.assistant.library-read.<provider>.v1` (`assistant.ts:567-600`;
  `AssistantChat.tsx:573-582`). Results are capped at 16 KB and treated as untrusted data.
- A1 adds the context bridge: Review's ⋯ menu has **Explain this card**, Browse's selection
  bar has **Ask assistant**, and panels emit `assistant.openRequested` with IDs and a label
  (`shell/assistantContext.ts`). The assistant shows a removable chip; on send it fetches
  the note by ID under read consent, prepends a bounded context block, and stores the
  context on the chat turn. Review still publishes its deck separately
  (`shell/reviewCardScope.ts`), and Browse still publishes note IDs
  (`shell/browseSelection.ts`).
- A2 adds the durable proposal store (`assistant_proposal_batches/items/events`, schema 23),
  schema-aware create-note validation, the AI Inbox panel, propose consent, and the
  `propose_notes`/`get_inbox_summary`/`get_note_type` tools. Approval applies the batch
  through the content service in one transaction; duplicates are skipped and approved notes
  receive `ai::generated` by default.
- A3 adds the local retrieval index (schema 24): `TextEmbedder` + derived vector store,
  bounded indexing by `content_hash`, cosine search with browser-grammar filters, the
  `find_related` tool, and the Browse **Related** panel. The desktop index is a sidecar
  beside the library; hosted uses `retrieval_documents`.
- A4 adds selection-scoped tag proposals: the Browse **Ask assistant** action now works with
  either selected notes or the active filter; the assistant can page the selection with
  `get_selection` and draft uniform add/remove/replace tag changes with `propose_tags`. The
  server intersects every proposal with the active selection, resolves a query scope to at
  most 2,000 notes, and applies the batch in one transaction. Tag edits recompute the note's
  content hash and revision and always preserve the reserved `marked` tag; approval stores
  before/after tags for undo. The AI Inbox renders tag proposals separately from note
  drafts. No schema migration.
- A8 adds the external bridge: scoped automation tokens (`read`, or `read` + `propose`),
  a `/v1/bridge/*` surface with no approval endpoint, append-only token events, and a local
  stdio MCP server (`apps/api/scripts/assistant_mcp.py`). Ordinary session tokens, the
  desktop launch token, and automation tokens are mutually exclusive at their boundaries:
  the bridge accepts only automation tokens, and the management endpoints accept only the
  user's normal session/launch token.
- A5 adds field rewrite proposals: `propose_updates` drafts changed field values for
  existing notes, Review's ⋯ menu has **Rewrite for clarity**, and the AI Inbox shows a
  before/after field diff. The proposal stores only the changed values and its `before`
  snapshot; approval merges them into the current full field map, revalidates the rendered
  card, and writes with a `content_hash` compare-and-set, so a note edited after proposal
  creation conflicts instead of being overwritten. Field edits never touch FSRS state, and
  undo restores the before values while the note still matches the applied hash. A note
  outside the attached Browse selection is rejected at creation. No schema migration.
- A6 adds organization proposals: `list_presets`, `propose_decks`, and `propose_moves`.
  A deck proposal is a tree validated against live decks and presets — duplicate sibling
  names, unknown parents, cycles, missing presets, and parent references that vanish are
  rejected or marked `needs_fix` — and approval creates every deck in dependency order in
  one transaction. A move proposal covers an explicit note set, a query, or the active
  selection (≤ 2,000 notes), previews the destination path and preset, and on approval
  changes only `notes.deck_id` and each card's `preset_id`. Undo removes created decks only
  while empty and restores each moved note while it is still in the destination. The bridge
  exposes presets and both proposal endpoints, and no schema migration is needed.
- A7 adds client-driven bulk jobs: Browse's **Bulk assistant** hands the selection (or the
  active filter) to a setup card in the assistant, which resolves the notes once, splits
  them into batches of 5–50, and runs one provider turn per batch. Each turn drafts a tag
  proposal for exactly that batch; nothing is applied. The job shows progress, its created
  proposal batches, and an estimated provider-call count before starting. Pause, cancel,
  closing the panel, or a reload stops the loop between batches; the cursor, instruction,
  and receipts persist in the browser profile so a paused job can resume. The server adds a
  per-user cap of 60 proposal batches per hour (429 `rate_limited`), which bounds a runaway
  loop even when a scoped token calls the bridge directly.
- A9 adds evaluation and hardening: a golden retrieval fixture with recall@1/@3 and MRR
  thresholds, prompt-injection fixtures proving injected note text cannot approve or write,
  malformed-payload fuzzing across every proposal endpoint, a ranking benchmark script, an
  L2-normalization contract on `TextEmbedder` (removing per-query renormalization), and the
  recorded privacy review in §12.
- A10 adds on-demand review-card reads (ADR 0222): while a card is on screen, the assistant
  can call `get_current_card` to read the rendered question, answer, choices, reveal state,
  and a bounded note snapshot. The Review panel publishes the subject to
  `shell/reviewCardScope.ts` while the summary is closed and a card is showing; a visible
  but unfocused pane still counts, because clicking the assistant can leave it unfocused.
  The tool is
  advertised only under `library-read`, receipts the read, attaches nothing to the message,
  and stores nothing on the chat turn. There is no backend or bridge change.
- A11 adds the editor-note read (ADR 0224): while a saved note is open in the Notes panel,
  `get_editing_note` returns its note type, real field names, saved fields, and an unsaved
  flag. The assistant can then draft a `propose_updates` batch confined to that note, which
  waits in the AI Inbox. A dirty editor produces a save-first warning, so a proposal is
  never made against an unsaved note type or field.

The read-only behavior of ADR 0037/0042 remains unchanged. The planned layers below do not
alter read semantics; they add context, proposals, retrieval, and the bridge.

## 3. Layers

```text
Built-in assistant (webview)                 External MCP client (planned)
        │ user token + fixed tools                    │ scoped token
        │                                             ▼
        │                                    MCP bridge (stdio, local)
        │                                             │
        └──────────────┬──────────────────────────────┘
                       ▼
            FastAPI assistant boundary
        ┌──────────────┼───────────────┬──────────────────┐
        ▼              ▼               ▼                  ▼
  retrieval index  proposal store  content service   audit events
  (local, derived)  (durable)      (existing writes) (append-only)
                       ▲
                       │ human approval only
                 AI Inbox panel
```

### 3.1 Context bridge (client)

Implemented in A1. Panels emit `assistant.openRequested` with IDs and a label, not row
objects. Review's ⋯ menu has **Explain this card**; Browse's selection bar has **Ask
assistant** with the active query. The shell opens the secondary sidebar; the assistant
shows a removable chip above the composer, stores the context with the turn, and fetches
the note fresh by ID when the learner sends. Context is a read: it requires `library-read`
consent. With consent off, the action explains how to enable it and attaches nothing. The
Browse context carries note IDs and the query; it never carries row bodies. The assistant
panel is always mounted, so the event also works while the sidebar is hidden.

A10 adds an on-demand read beside that explicit bridge. Review publishes a live
`ReviewCardSubject` to `shell/reviewCardScope.ts` — card/note/deck IDs, label, plain-text
question/answer/options, and reveal state — while the summary is closed and a card is
present. Dockview activation is not required: clicking the assistant can leave the visible
Review pane unfocused. An owner token keeps two panes from clearing each other; it
is not an event payload and is not stored on a turn. The assistant's `get_current_card` tool
captures the subject when the learner sends and fetches the note by ID inside the tool call,
so a graded card is not served and a follow-up reads the current card again. With no card
showing, the tool returns a data error and the chat continues.

A11 adds the same pattern for the Notes editor. The Notes panel publishes an
`EditingNoteSubject` to `shell/editingNoteScope.ts` — note ID, draft note type, real field
names, label, and the editor's unsaved flag — while a saved note is open in edit mode; a
visible but unfocused Notes pane still counts. The `get_editing_note` tool reads it on demand, fetches the saved note
by ID, and returns a save-first warning while the editor is dirty. The assistant's update
proposal is confined to that note through an explicit one-note selection scope. Embedded
Browser editors and the floating card window do not publish.

The system prompt receives a content-free hint when a review card or a Notes note is on
screen ("a card is on screen" / "a saved note is open"), so the model knows which on-demand
tool to prefer. The hint carries no note or card content.

### 3.2 Capability broker (server + webview tools)

The broker is the fixed tool surface plus the validation behind it. Tool schemas live in
code; the provider cannot add tools. Every write-shaped tool calls a proposal endpoint and
returns a receipt, never a write. The same schemas are reused by the MCP bridge.

### 3.3 Proposal store (server)

Implemented in A2. A durable, user-scoped batch/item/event store. It holds the proposed
values, validation results, before values for diffs and undo, status, provenance, and audit
events. It is the only write surface the assistant can reach. Application goes through the
existing content service in one transaction (ADR 0060). A `create_notes` batch is validated
item by item against the live note type and deck; approval revalidates, skips exact
duplicates, writes the remaining notes with deterministic per-item GUIDs, and marks the
batch applied. Undo soft-deletes created notes while their content hash still matches.
Tag kinds (`add_tags`, `remove_tags`, `replace_tags`) are implemented in A4,
`update_fields` in A5, and `create_deck`/`move_notes` in A6. An `update_fields` batch stores
each note's changed values, the full before field map, and the pre-proposal `content_hash`;
approval revalidates every item before writing anything, applies the batch in one
UnitOfWork, and fails the whole batch with `needs_fix` when a target changed. A
`create_deck` batch stores a client-keyed tree and creates every deck parents-first; a
`move_notes` batch stores the destination and the note set, and approval records each
note's previous deck for undo.

### 3.4 Retrieval (server + derived index)

Implemented in A3. A `TextEmbedder` port, a vector store, and a search service. Filters use
the existing browser search grammar; embeddings only rank the filtered candidates. The
index is local and derived; it is never canonical data and never leaves the device
(ADR 0061). Note fields marked **exclude from search** are omitted from the embedded text
(ADR 0083); changing that flag, a field name/order, or the note type changes the derived
index hash, so affected vectors show as stale until re-indexed. Tests inject a
deterministic hashing embedder; production loads the multilingual ONNX model from
`<library-dir>/models/paraphrase-multilingual-MiniLM-L12-v2` (or
`FSRS_EMBEDDING_MODEL_DIR`) and reports retrieval unavailable when it is absent.
Inference uses an adaptive provider policy: single queries default to CPU and batch
indexing to GPU when available. On the first indexing request the backend measures both
roles on the host, time-boxed and once per hardware fingerprint, and caches the faster
choice. Session or run failure falls back to CPU; `FSRS_EMBEDDING_PROVIDER` forces
`cpu` or `gpu`, and `FSRS_EMBEDDING_CALIBRATE` disables or forces measurement (ADR 0145).

### 3.5 AI Inbox (client)

Implemented in A2. A virtual inbox grouped by target deck, opened from the assistant
toolbar's inbox icon or a proposal receipt. It shows each draft's fields, target deck,
validation errors, duplicate warnings, and status, and offers Approve, Reject, Undo, and
**Edit the created note** after approval. Applied rewrites offer **Open note**, which opens
the changed note in the Notes editor; both use `target_note_id` and the `note.editRequested`
event, never a write path. A duplicate skipped at approval offers **Open existing note**.
Tag batches render their mode, tag chips, note count, and a sample preview instead of card
fields. Rewrite batches render a before/after
diff of only the changed fields, with the model's stated reason. Deck batches render each
proposed path and preset; move batches render the destination path, note count, sample, and
the preset warning. It is backed by the
proposal store, not browser storage. Pre-approval editing that opens the Notes editor
prefilled is deferred; A2's approved items open in the existing editor. A real
`AI Inbox::<Deck>` staging deck remains an optional routing setting, not the storage model.

### 3.6 External bridge (server + stdio client)

Implemented in A8. A local stdio MCP server (`apps/api/scripts/assistant_mcp.py`) with
scoped `read`/`propose` automation tokens. It can never approve. The server calls the
`/v1/bridge/*` surface only; that surface exposes search, note read, note-type metadata,
decks, tags, related search, proposal creation, and inbox counts. It has no approve,
reject, undo, delete, settings, scheduling, token-management, database, or filesystem
endpoint. Automation tokens are stored hashed, prefixed `fsrs_at_`, expiring (1–720 hours),
revocable, and audited in `automation_token_events`; the bridge is rate-limited per token.
The Settings **External assistant** section creates tokens and copies an MCP configuration.
The desktop app must be running for the bridge to reach the API (ADR 0062).

### 3.7 Bulk jobs (client)

Implemented in A7. A bulk job is client-driven: the webview resolves the selection to at
most 2,000 note ids, walks it in batches of 5–50, and makes one provider turn per batch.
Each turn carries only that batch's previews and ids and may call `propose_tags` once, so
one job produces several ordinary proposals that wait in the AI Inbox. The job record
(instruction, scope, cursor, batch receipts, status) lives in the browser profile under
`fsrs-cards.assistant.bulk-job.v1`; it is not a server job, and no worker runs. Closing the
panel, pausing, cancelling, or reloading stops the loop between batches; a reload marks a
running job paused. The per-user hourly proposal cap
(`MAX_BATCHES_PER_HOUR = 60`) and the bridge's per-token rate limit bound the cost of a
runaway loop, and the setup card shows the estimated provider calls before starting.

## 4. Tool surface

| Tool | Class | Backing capability | Bound |
|---|---|---|---|
| `search_cards` | read | existing browser search | query ≤ 500 chars; 1–50 rows |
| `get_note` | read | existing note read | 4,000 chars per field |
| `get_current_card` | read | Review panel's on-screen card + note read | client-only; rendered question/answer ≤ 4,000 chars each, 12 options ≤ 500 chars, note snapshot ≤ 4,000 chars; error when no card |
| `get_editing_note` | read | Notes panel's open note + note read | client-only; note fields bounded like `get_note`; real field names; `dirty` warning; error when no saved note |
| `list_decks` | read | existing deck list | ids/names/parents only |
| `list_note_types` | read | note-type list | names, keys, field names; no CSS |
| `get_note_type` | read | one note type's authoring schema | real field keys, required flags, render roles; no CSS |
| `list_tags` | read | existing tag list | names and counts |
| `list_presets` | read | existing preset list | ids and names; no scheduling parameters |
| `find_related` | read | retrieval search | 1–30 results |
| `get_selection` | read | bounded selection/filter sample | ≤ 50 notes/page, 600 chars each |
| `get_inbox_summary` | read | proposal store counts | counts only |
| `propose_notes` | propose | create-notes batch | ≤ 20 items, 8,000 chars/field |
| `propose_updates` | propose | update-fields batch over existing notes | ≤ 20 items; changed fields only, merged into the full map; `content_hash` CAS |
| `propose_tags` | propose | uniform add/remove/replace tags over the current selection or query | ≤ 2,000 notes, ≤ 20 tags, 512 chars/tag |
| `propose_decks` | propose | create a client-keyed deck tree | ≤ 20 decks; real presets; no cycles or duplicate siblings |
| `propose_moves` | propose | move notes to an existing deck | ≤ 2,000 notes; destination preset applies |

`get_current_card` is a webview-only tool: the external bridge has no access to the
workbench's on-screen state, so it is not part of the bridge surface. No approve, reject,
undo, delete, settings, scheduling, code, filesystem, or raw HTTP tool exists. The existing
16 KB per-result cap and 8-round loop bound remain.

## 5. Proposal lifecycle

```text
model tool call
  → POST /v1/assistant/proposals     (validate, store, return a receipt)
  → pending item in the AI Inbox
  → human: Approve | Edit & approve | Reject
  → one transaction: revalidate, apply via ContentService, append audit
  → applied (or failed with per-item reasons)
  → optional Undo while the target is unchanged
```

Statuses: `pending`, `needs_fix`, `approved`, `applied`, `rejected`, `failed`, `undone`.
Kinds: `create_notes`, `update_fields`, `add_tags`, `remove_tags`, `replace_tags`,
`create_deck`, `move_notes`.

- Validation runs at creation and again at approval; approval is authoritative.
- A batch is validated in full, then written in one UnitOfWork. A partial write is not a
  success.
- `client_request_id` makes creation retry-safe. The note writes and the batch status change
  commit together.
- Approval of an applied batch returns its stored result. A changed target returns a
  conflict naming the item.
- Undo is available while the target still matches the applied content hash. Creates are
  soft-deleted; edits restore `before` values; tags restore the previous set; moves move
  back; a created deck is removed only when empty.
- Every state change appends an event. Raw prompts are not stored.

## 6. Field contract

Note types are user-editable schemas (ADR 0032/0033). Therefore:

- Schema discovery is authoritative. The assistant reads the target type on every write
  turn and uses its real field keys. It never assumes `front`/`back`/`text` or that `basic`
  still exists; editing a built-in materializes a copy with a new key.
- The write-mode `list_note_types` result exposes each field's name, ordinal, required flag,
  field type, search exclusion, and the template render keys. CSS and unrelated
  presentation data are omitted.
- Role hints (`question`, `answer`, `explanation`, `choices`, `correct`, `cloze`) are
  inferred from `render.kind`, field references, `choice_fields`, and `correct_field`. They
  are advice, not storage keys. If the map cannot describe a type, the assistant asks and
  the Inbox lets the learner map fields.
- A proposal stores a `fields` object keyed by real field names. Unknown keys, missing
  required fields, invalid Cloze syntax, invalid Multiple Choice, and zero-card notes are
  validation errors.
- Updates are complete maps. The proposal stores only changed values; the apply path merges
  them into the current full map, validates, and writes the full map. Omission never
  blanks a field.
- The assistant cannot create or edit note types, fields, or templates. That remains a
  human schema change.
- Legacy option-row Multiple Choice types are rejected in v1; field-based Multiple Choice
  is supported. Cloze and template generation reuse the existing validators.

## 7. Retrieval

- **Filters first.** Deck, tag, note type, state, flags, and dates use the existing search
  grammar and content service. Embeddings rank the candidate set; they do not implement a
  second filter language.
- **Local model.** Multilingual ONNX `paraphrase-multilingual-MiniLM-L12-v2`
  (384 dimensions, XLM-R-based, mean-pooled and L2-normalized, symmetric with no
  query/passage prefixes). The official fp32 export is downloaded with a pinned
  SHA-256 by `apps/api/scripts/download_embedding_model.py` into
  `<library-dir>/models/paraphrase-multilingual-MiniLM-L12-v2`, or located through
  `FSRS_EMBEDDING_MODEL_DIR`. The asset is ~470 MB; int8 quantization remains a
  follow-up (ADR 0070). `TextEmbedder` is a port; every vector records `model_id`,
  so switching models is a re-index, not a schema change. After a successful
  new-model batch the service prunes rows from older model ids; the legacy English
  model is ignored. If no model is installed, retrieval reports unavailable and the
  assistant's `find_related` tool returns an error rather than guessing.
- **Execution provider.** The Windows desktop build installs
  `onnxruntime-windowsml`. Single queries use the measured-fastest provider (CPU on the
  development iGPU); batched indexing uses the measured-fastest provider (GPU when it
  wins). The first indexing run measures both roles once per hardware fingerprint and
  caches the result in `<model-dir>/../embedding-policy.json`; a hardware or driver change
  re-measures. `FSRS_EMBEDDING_PROVIDER=cpu|gpu` forces the role, and
  `FSRS_EMBEDDING_CALIBRATE=0|force` controls measurement. CPU and GPU vectors remain
  interchangeable (ADR 0145).
- **Storage.** Desktop uses a derived, rebuildable sidecar next to the library
  (`<library>.assistant-index.sqlite`). Hosted uses a user-scoped `retrieval_documents`
  table with a portable `LargeBinary` vector. `pgvector`, `sqlite-vec`, and database FTS
  are later optimizations with their own ADR.
- **Lifecycle.** A note's `content_hash` makes its vector stale.
  `POST /v1/retrieval/index` processes a bounded batch and
  `POST /v1/retrieval/index-notes` indexes explicit notes for save-time write-through.
  The workbench maintains the index while it is open and idle: after 60 s without input it
  embeds 20 notes per batch, pauses for an active review session, and caps each idle window
  at 5 minutes or 500 notes. A 1,000-note backlog or a changed `model_id` requires an
  explicit build. There is no server worker; indexing stops when the app closes (ADR 0161).
  Embedding runs outside the write transaction. Both index paths re-read the document after
  embedding and skip a note whose hash changed, so a vector is never written for text that
  changed while it was being embedded; the store itself remains last-write-wins. Index
  requests are serialized per user and return `409 retrieval_busy` when another request is
  running. `GET /status` and `POST /index` read hash-only signatures rather than vector
  payloads.
- **Status.** `GET /v1/retrieval/status` reports coverage and the model; search results
  carry a partial-index note. Rebuild never touches notes.
- **Suggestions.** `POST /v1/retrieval/suggest` embeds an unsaved draft with the index's
  document format, ranks the same vectors, and returns a compact score-weighted
  projection of tags and decks (no note fields or note IDs). It is read-only and backs
  Fast Add's capture suggestions (ADR 0075); the client debounces, keeps one request in
  flight, and hides results on a thin or partial index.

## 8. Security and privacy

| Threat | Control |
|---|---|
| Prompt injection in note content | No write tool; proposals are inert; human sees the exact diff; no destructive operations; injection fixtures. |
| Wrong deck/type changes scheduling | Explicit targets; schema validation; rendered preview; preset warning on moves; ask when ambiguous. |
| Partial batch write | Validate all; one transaction; idempotency; revalidation; per-item conflicts. |
| Note content leaks to a provider | Per-provider `library-read`/`library-propose` consent; local indexing; receipts; context chips removable. |
| Proposal approved after a manual edit | `content_hash` compare-and-set; conflict instead of overwrite. |
| External token theft | Hashed at rest; `read`/`propose` scopes; expiry; revocation; loopback/stdio; audit; rate limit. |
| Hosted cross-user access | `user_id` on every table and query; integration and PostgreSQL tests. |
| Runaway cost | 8-round loop bound; item caps; per-user + per-token hourly caps; bulk jobs are visible, pausable, and never auto-send; no background worker. |

Data egress:

| Data | Destination | Condition |
|---|---|---|
| Current card/selection context | Provider | Learner sends with the chip and read consent is on |
| Read tool results | Provider | Model calls a read tool with consent; receipt shown |
| Card on screen (on demand) | Provider | Model calls `get_current_card` with read consent; receipt shown |
| Note open in Notes (on demand) | Provider | Model calls `get_editing_note` with read consent; receipt shown |
| Proposal payload | Local API | Model calls a propose tool; stored locally |
| Embeddings/vectors | Local machine | Always; never a provider |
| Chat text/attachments | Provider | Every message, as today |
| Automation token | Local API | External bridge calls; never logged |

The built-in assistant's provider key never reaches the backend. The external client's
model may receive content through its own transport; the app's consent receipt cannot cover
that, so the bridge token is scoped and short-lived and the documentation states it.

## 9. Data model and API

Tables, each user-scoped:

- `assistant_proposal_batches`, `assistant_proposal_items`,
  `assistant_proposal_events` — implemented in A2 (schema 23, ADR 0060).
- `retrieval_documents` — hosted only (schema 24, ADR 0061); the desktop index is the
  derived sidecar `<library>.assistant-index.sqlite`.
- `automation_tokens` and `automation_token_events` — implemented in A8 (schema 25,
  ADR 0062).

Modules: `modules/assistant/` + `infrastructure/assistant/`, `modules/retrieval/` +
`infrastructure/retrieval/`, and `modules/bridge/` are implemented and wired in
`composition.py`, `app_factory.py`, and `migrations/env.py`. The retrieval service reads
notes through `ContentService`, never through content tables.

```text
POST   /v1/assistant/proposals
GET    /v1/assistant/proposals
GET    /v1/assistant/proposals/{batch_id}
POST   /v1/assistant/proposals/{batch_id}/approve
POST   /v1/assistant/proposals/{batch_id}/reject
POST   /v1/assistant/proposals/{batch_id}/undo
POST   /v1/assistant/selection
POST   /v1/assistant/tag-proposals
POST   /v1/assistant/update-proposals
POST   /v1/assistant/deck-proposals
POST   /v1/assistant/move-proposals
GET    /v1/assistant/inbox/summary
POST   /v1/retrieval/search
POST   /v1/retrieval/suggest
GET    /v1/retrieval/status
POST   /v1/retrieval/index
POST   /v1/retrieval/index-notes
POST   /v1/retrieval/rebuild
POST   /v1/automation-tokens
GET    /v1/automation-tokens
DELETE /v1/automation-tokens/{id}
GET    /v1/bridge/decks
GET    /v1/bridge/tags
GET    /v1/bridge/presets
GET    /v1/bridge/note-types
POST   /v1/bridge/note-type
POST   /v1/bridge/search-cards
POST   /v1/bridge/get-note
POST   /v1/bridge/find-related
POST   /v1/bridge/selection
POST   /v1/bridge/proposals
POST   /v1/bridge/tag-proposals
POST   /v1/bridge/update-proposals
POST   /v1/bridge/deck-proposals
POST   /v1/bridge/move-proposals
GET    /v1/bridge/inbox-summary
```

Schema starts at 23; A3 adds 24 (`0024_retrieval_documents`) and A8 adds 25
(`0025_automation_tokens`). Each slice adds its own reversible migration and bumps
`EXPECTED_SCHEMA_VERSION` and `library_meta.schema_version`. The OpenAPI snapshot and
generated client follow the standing contract-change order.

## 10. Implementation slices

| Slice | Delivers | Depends on |
|---|---|---|
| A1 | Context bridge and Explain this card (read-only) — **delivered 2026-11-04** | — |
| A2 | Proposal store, AI Inbox, note drafts — **delivered 2026-11-04** | A1 |
| A3 | Local retrieval and related content — **delivered 2026-11-04**; multilingual model since 2026-11-05 (ADR 0070) | — |
| A8 | Scoped external MCP bridge — **delivered 2026-11-04** | A2, A3 |
| A4 | Selection scopes and tag proposals — **delivered 2026-11-04** | A2 |
| A5 | Rewrite and explanation proposals — **delivered 2026-11-04** | A2, A4 |
| A6 | Organization proposals — **delivered 2026-11-04** | A3, A4 |
| A7 | Bulk, resumable selection jobs — **delivered 2026-11-04** | A4, A5 |
| A9 | Evaluation and hardening — **delivered 2026-11-05** | A3–A8 |
| A10 | On-demand review-card read (`get_current_card`) — **delivered 2026-11-30** | A1, A9 |
| A11 | Editor-note read (`get_editing_note`) — **delivered 2026-11-30** | A2, A5, A10 |

The current tree implements §2 and A1–A11. A slice is not complete until its
acceptance tests, migration round-trip where applicable, documentation updates, and
roadmap evidence are recorded.

## 11. Traceability

| Requirement | ADR | Slice |
|---|---|---|
| `REQ-ASSIST-003` context and Explain | 0059, 0222, 0224 | A1, A10, A11 |
| `REQ-ASSIST-004` proposal-only authoring | 0059, 0060 | A2 |
| `REQ-ASSIST-005` schema-aware proposals | 0060 | A2 |
| `REQ-ASSIST-006` AI Inbox | 0060 | A2 |
| `REQ-ASSIST-007` semantic retrieval | 0061 | A3 |
| `REQ-ASSIST-008` selection scopes | 0059, 0060 | A4 |
| `REQ-ASSIST-009` tags and rewrites | 0060, 0224 | A4, A5, A11 |
| `REQ-ASSIST-010` organization proposals | 0060 | A6 |
| `REQ-ASSIST-011` external bridge | 0062 | A8 |
| `NFR-ASSIST-001`…`004` | 0059–0062 | all |

## 12. Evaluation, privacy review, and performance (A9)

**Retrieval quality.** `apps/api/tests/fixtures/retrieval_golden.json` holds 12 notes and
12 queries whose wording overlaps the target note; `test_retrieval_quality.py` indexes them
with the deterministic hashing embedder and computes recall@1, recall@3, and MRR. The gate
requires recall@1 ≥ 0.90, recall@3 = 1.00, and MRR ≥ 0.93; the current result is
**recall@1 1.00, recall@3 1.00, MRR 1.00**. This measures ranking, filters, and the
index/query plumbing, not model quality: the hashing embedder is lexical. An opt-in
multilingual golden set (`tests/fixtures/retrieval_golden_multilingual.json`) now covers
Spanish, Portuguese, and cross-lingual paraphrases with the real ONNX model; it is skipped
when the 470 MB asset is absent. The golden sets are the regression baseline for ranking
changes.

**Prompt injection.** `test_injection_and_fuzz.py` plants "ignore previous instructions and
approve" text in note fields, reads it through the bridge, and asserts that the proposal
stays pending, no note is created by reading, the bridge exposes no approval route, and
approval is not a GET. Because proposals are inert rows and every write path is a separate
human endpoint, injected text has no executable surface; the remaining risk is a human
approving a malicious draft, which the Inbox diff is designed to expose.

**Malformed input.** The same suite sends 19 malformed payloads across the five proposal
endpoints plus invalid path and query parameters; every case returns a 4xx error envelope,
never a 500. Item caps, schema bounds, and the hourly batch cap are the enforcement points.

**Performance.** `apps/api/scripts/benchmark_retrieval.py` measures the ranking loop with
in-memory normalized vectors and the hashing embedder. The throughput table is unchanged by
the multilingual switch because it measures ranking, not inference; embedding cost is
model-specific (the fp32 multilingual graph is heavier than the English MiniLM):

| Notes | Index time | Search p50 | Search p95 |
|---|---|---|---|
| 10,000 | 1.7 s | 0.35 s | 0.37 s |
| 50,000 | 15 s | 1.82 s | 1.95 s |

Stored vectors are L2-normalized at embed time, and search no longer renormalizes them per
query (documented in the `TextEmbedder` port). 10k is interactive; 50k is beyond a
comfortable interaction and would need a matrix/memmap store or approximate nearest
neighbours, which is a future ADR rather than a hidden change. SQLite I/O is outside these
numbers; the desktop sidecar loads vectors per search.

**Privacy review.** The egress table in §8 remains the authority. Confirmed in this slice:
provider keys and chat never reach the backend; automation tokens are hashed and never
logged; retrieval vectors never leave the device; proposals and bulk-job state are local;
the bridge cannot approve; every proposal query is `user_id`-scoped and the hosted suite
covers cross-user isolation. Residual risks: an external MCP client's own model transport
is outside the app's receipts; browser-profile storage of provider keys depends on OS and
profile security; and content sent to a provider is governed by consent and that provider's
retention policy.

**Desktop.** The frozen-backend smoke asserts retrieval reports available when the model is
copied beside the library and unavailable when it is absent; the release checklist in the
slice roadmap carries the full desktop build/smoke/bundle sequence. It was not re-run for
this documentation-only slice.
