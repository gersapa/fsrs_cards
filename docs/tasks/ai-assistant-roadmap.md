---
title: "AI Assistant Capability Plan and Roadmap"
summary: "The assistant is a browser-local chat with a bounded tool loop. It is not a backend service, and it has no write path."
status: "Active"
date: "2026-11-05"
---

# AI Assistant Capability Plan and Roadmap

- **Status:** Phase 0 and Slices A1–A9 are delivered (2026-11-05): the brief revision, ADRs
  0059–0062, `docs/architecture/assistant.md`, the context bridge with **Explain this
  card**, the durable proposal store with the AI Inbox, the local retrieval index with
  **Related notes** and `find_related`, selection-scoped tag proposals, field-rewrite
  proposals with a before/after diff, organization proposals for deck trees and note
  moves, client-driven bulk jobs, the scoped external MCP bridge with automation tokens,
  and the evaluation/hardening suite (golden retrieval set, injection and fuzz fixtures,
  ranking benchmark, privacy review) are in place. A10 adds the on-demand
  `get_current_card` read of the visible review card (2026-11-30, ADR 0222), and A11 adds
  `get_editing_note` for the note open in the Notes editor, with a save-first dirty warning
  and an AI Inbox update confined to that note (2026-11-30, ADR 0224). What remains is the
  release checklist (desktop build/smoke/bundle, both E2E suites, migration round-trip) and
  the deferred items in §15.
- **Scope:** assistant-assisted authoring, local semantic retrieval, selection-scoped
  operations, and an external-assistant bridge (in scope for this plan).
- **Related:** `REQ-ASSIST-001`…`011` (ADR 0037, ADR 0042, ADR 0044, ADR 0263, ADRs 0059–0062), the
  product brief, and the deferred write notes in the slice roadmap.
- **Effect on existing docs:** the brief revision and ADRs 0059–0062 are accepted (2026-11-04).
  This plan absorbs and expands the "Deferred: assistant note writes" design notes.

## 1. Verified current state as of 2026-11-05

The assistant is a browser-local chat with a bounded tool loop. It is not a backend
service, and it has no write path.

| Fact | Evidence |
|---|---|
| Three providers (Anthropic, OpenAI, DeepSeek); DeepSeek offers only V4.1 Flash and searches through its web tools; keys and conversations live only in the browser profile. | `apps/workbench/src/shell/assistant.ts:7-124`, `:503-600`; ADR 0037, ADR 0044, ADR 0263 |
| The tool loop is bounded at 8 provider round trips and runs in the webview. | `apps/workbench/src/shell/assistant.ts:683`, `:1117-1293` |
| Five read-only tools: `search_cards`, `get_note`, `list_decks`, `list_note_types`, `list_tags`. | `apps/workbench/src/shell/assistant.ts:692-772`, `:1033-1096` |
| Tool arguments are clamped in code; results are capped at 16 KB (4,000 characters per note field) and treated as untrusted data. | `assistant.ts:843-874`, `:1012-1027`; ADR 0042 |
| Library access is a per-provider consent, default off, stored under `fsrs-cards.assistant.library-read.<provider>.v1`. | `assistant.ts:567-600`; `AssistantChat.tsx:573-582` |
| The assistant panel has no card, note, deck, or selection context and takes no props. | `AssistantChat.tsx:105`; mounted bare at `SecondarySidebar.tsx:20` |
| Browse keeps a shared note-ID selection; Review keeps the current item in local state. | `shell/browseSelection.ts`; `panels/browse/BrowsePanel.tsx:153`, `:827-837`; `panels/review/ReviewPanel.tsx:233`, `:1240` |
| No write tool, proposal store, semantic index, or external automation token exists. | ADR 0042 §Deferred; `docs/tasks/slice-roadmap.md` "Deferred: assistant note writes" |

The product brief currently forbids the requested behavior. It says the assistant "never
modifies the library" and that "AI-generated cards or schedules" are out of scope until an
explicit later revision (`docs/product/PROJECT_BRIEF.md:34-71`). The SDLC governance adds
that a library write needs a brief revision, an ADR, explicit consent, and a privacy review
(`docs/SDLC-GOVERNANCE.md:73-78`, §10). **Phase 0 is therefore a governance change, not a
coding task.**

## 2. Capability catalog

The requested behavior splits into nine capabilities. "Risk class" is the important
column: reads may run autonomously after consent; writes never run without a human
approval.

| ID | Capability | User-visible result | Risk class | Writes? | Depends on |
|---|---|---|---|---|---|
| C1 | Explain the current card | The assistant sees the review card without copy-paste and explains it, gives an example, or names a common misconception. | Read | No | A1 |
| C2 | Generate question drafts | From the current card or a topic, the assistant drafts atomic questions in the target note type and deck. | Propose | No (until approved) | A2 |
| C3 | AI Inbox | Drafts and proposed edits wait in a persisted inbox, grouped by target deck, with preview, approve, reject, edit, and undo. | Apply | Yes, after approval | A2 |
| C4 | Related-content search | "Find what in my collection is closest to this concept" returns ranked notes from a local index. | Read | No | A3 |
| C5 | Selection-scoped analysis | The assistant works on a browser selection, filtered set, saved search, note type, or deck subtree instead of the whole collection. | Read | No | A4 |
| C6 | Tag proposals | The assistant proposes tags for a bounded selection; the learner approves, edits, or rejects them. | Propose/apply | Yes, after approval | A4 |
| C7 | Rewrite proposals | The assistant proposes clearer questions, answers, or explanations with a side-by-side diff. | Propose/apply | Yes, after approval | A5 |
| C8 | Organization proposals | The assistant proposes new decks and note moves, never deletions or merges. | Propose/apply | Yes, after approval | A6 |
| C9 | External assistant bridge | An external MCP client (for example Claude Desktop) can read and propose through a scoped token, but cannot approve. | Read/propose | No | A8 |

## 3. Design principles

1. **Reads are consented; writes are proposed.** Reading note content is governed by the
   existing per-provider consent. A write is never a tool call: the model can only create a
   proposal, and a human approves it in the app. There is no "allow writes" switch.
2. **The app is the capability broker.** The model gets a fixed, typed tool surface. It
   never gets SQL, table access, arbitrary HTTP, a filesystem, or the approval endpoint.
   Every proposal is validated against the real note type, deck, and template before it is
   stored, and validated again before it is applied.
3. **Least privilege for outside assistants.** An external assistant receives a scoped,
   expiring token with `read` and `propose` only. `approve` belongs to the human in the app.
   This is the secure version of the "two agents" idea: the outside model reasons, the app
   enforces, and the learner decides.
4. **Local-first retrieval.** Embeddings run on the local machine and the index never leaves
   it. Only the snippets a consented tool returns travel to the provider, and the chat shows
   a receipt. Provider embeddings are an optional later mode, never the default.
5. **Bounded work.** Every operation has a hard batch and result cap. Large selections are
   processed in visible, resumable batches; there is no silent collection-wide sweep.
6. **One source of truth.** Proposals reference real user-scoped IDs. They store no copy of
   the note; they store the proposed values, the before values where needed for a diff or
   undo, and a content hash. Application goes through the existing content service inside
   one transaction.
7. **Content is data, not instruction.** Note text, tags, and imported material can contain
   prompt injection. Tool results never change permissions or trigger a write; the approval
   screen shows the exact effect.
8. **No destructive shortcuts.** The assistant cannot delete, merge decks, rewrite note
   types, change scheduling, change settings, run code, or touch files. Those remain human
   operations.

## 4. Architecture

```text
Built-in assistant (webview)                 External MCP client (in scope)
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

Five layers:

1. **Context bridge (client).** A shared store publishes the current review card, browse
   selection, filtered query, or deck scope. The assistant subscribes, shows a removable
   chip above the composer, and stores the context with the turn so a reload does not lose
   it. Events carry IDs and labels only, following the workbench rule; the assistant fetches
   the note content fresh by ID when the learner sends, under read consent. A context read
   gets its own receipt.
2. **Retrieval module (server + derived local index).** A `TextEmbedder` port, a vector
   store, and a search service that reuses the existing browser search grammar for
   filtering and adds cosine ranking. No new search language.
3. **Proposal store (server).** Durable batches and items with kind-specific payloads,
   validation results, before/after values, status, and append-only events. It is the only
   write surface the assistant can reach.
4. **Approval UI (AI Inbox).** A panel that groups pending items by target deck, renders the
   exact card preview or field diff, and offers Approve, Edit & approve, Reject, and Undo.
5. **Tool surface.** The same read/propose tools are exposed to the built-in assistant
   (through `assistant.ts`) and to an MCP bridge. The bridge reuses the HTTP API; it does
   not duplicate validation or write logic.

### Why not two LLM agents?

The useful part of the "two agents" idea is the boundary, not a second model. A second LLM
inside the app would need its own key, cost, prompt-injection surface, and audit story, and
would add latency between the two models. The recommended design keeps the outside model as
the only reasoner and makes the in-app side a **deterministic capability broker**:
retrieval, schema discovery, validation, proposal storage, and approval. If an in-app
"librarian" model is ever wanted (for example, to summarize twenty retrieved notes before
returning them), it gets its own consent and ADR, sees only the already-scoped results, and
still cannot write. It is not part of v1.

Operationally, the "two agents" are therefore (1) the reasoning assistant, either the
built-in chat or an external MCP client, and (2) the app's deterministic capability broker.
They communicate only through the typed tool surface. Neither model sees the other's prompt,
conversation, or key, and the broker holds the only path to the library.

## 5. The write contract

### 5.1 Proposal lifecycle

```text
model tool call
   → POST /v1/assistant/proposals        (validate, store, return a receipt)
   → pending item in the AI Inbox
   → human: Approve | Edit & approve | Reject
   → one transaction: revalidate, apply through ContentService, append audit event
   → applied (or failed with a per-item reason)
   → optional Undo while the target is unchanged
```

The model receives a receipt such as "Batch 7: 5 drafts for `Medicine::Cardiology`,
pending approval." It cannot poll approval state as a side effect; it may call
`get_inbox_summary` when the learner asks.

### 5.2 Field contract (settles ADR 0042's open question)

**Schema discovery is authoritative.** The assistant must use the target note type's real
field keys. No `front`/`back` hardcoding.

- `list_note_types` is extended for the write scope to return each field's key, display
  name, ordinal, `required`, `field_type`, `exclude_from_search`, and the template
  `render` keys that define roles. It still omits CSS. The existing `NoteTypeOut` /
  `NoteTypeFieldOut` schemas already carry these values; the assistant's bound shaper is
  what currently strips them.
- A role hint is inferred from the template's `render` data: `question`, `answer`,
  `explanation`, `choices`, `correct`, `cloze`. The hint is advice, never the storage key.
  There is no explicit role column in the database, so the map is derived and must have a
  fallback.
- Built-in types are predictable (`front`, `back`, `text`, `explanation`, choice slots), but
  a cloned or customized type is not. Editing a built-in materializes a user-owned copy with
  a new key and hides the built-in, so the assistant must read the current key from
  `GET /v1/note-types` on every write turn. It must never assume `basic` still exists.
- When the role map cannot describe a type, the assistant asks the learner, and the Inbox
  lets the learner map fields before approval.
- The proposal always stores a `fields` object keyed by real field keys. Unknown keys,
  missing required fields, and fields that no template can render are validation errors.
- **Updates are complete maps.** `ContentService.update_note` replaces every field; an
  omitted known field becomes empty. A rewrite proposal therefore stores only the changed
  values and the apply path re-reads the note, merges them into the current map, validates
  the merged result, and writes the full map. The model can never blank a field by
  omission.
- The assistant may not create or edit note types, fields, or templates in v1. That would be
  a schema change disguised as content.

### 5.3 Validation rules

Validation runs at proposal time and again at approval. The second run is authoritative
because decks, types, and notes can change while a proposal waits.

| Kind | Rules |
|---|---|
| `create_notes` | Deck exists and is user-owned; note type exists; every field key is real; required fields are non-empty; at least one template would generate a card; per-field and per-batch size caps; content hash duplicate check. |
| `update_fields` | Target note and note type still exist; proposed keys are real; Cloze syntax still valid; Multiple Choice still has a valid choice/correct set; the note's version matches the `before` version (compare-and-set); content hash duplicate check. |
| `add_tags` / `remove_tags` / `replace_tags` | Target notes exist; tags are normalized with the existing `::` convention; per-note tag cap; no scheduling fields touched. |
| `create_deck` | Parent exists; path is valid; no name collision; depth cap. |
| `move_notes` | Target deck exists; notes exist; the move would not create a cycle; the learner is warned that the target deck's preset now governs the cards. |

Multiple Choice and Cloze validation reuse the existing server rules, not a second parser.
A proposal that cannot render is rejected before it reaches the Inbox.

### 5.4 Atomicity, idempotency, and undo

- **One transaction per batch.** Validate every item first. If any item fails, nothing is
  written. A batch is capped (initially 20 create items, 50 tag/edit items). The existing
  content service opens one UoW per call, so the slice extracts UoW-scoped create/update
  internals and adds a batch method; there is no batch create or bulk tag path today.
- **No note-level compare-and-set exists today.** `UpdateNoteSchema` carries no revision or
  version, and the repository issues an unconditional update. The proposal apply path must
  add a `content_hash` compare-and-set (read the note, compare `content_hash`/`revision`,
  write only if unchanged) so a proposal approved after a manual edit cannot overwrite it.
- **Field updates are complete replacements.** The apply path merges proposed changes into
  the current full field map and validates the result; omission never blanks a field. Tag
  updates replace the complete tag set, so the batch method must read the current set,
  preserve the reserved `marked` tag, and write the union/difference the proposal asked for.
- **Idempotency.** Every tool execution sends a `client_request_id`; the server stores it
  with a unique constraint, so a retried HTTP request cannot create two batches. The note
  writes and the batch status change commit in the same transaction, so a crash cannot
  leave an applied batch marked pending.
- **Approval replay.** Approving an already-applied batch returns its result rather than
  applying twice. Approving a batch whose targets changed returns a conflict naming the
  item and the reason.
- **Undo.** An applied batch can be undone while the affected notes still match the
  proposal's `after` hash. Creates are soft-deleted; field edits restore `before` values;
  tag changes restore the previous tag set; deck moves move back. Deck creation is undone
  only when the deck is empty. Undo appends an event; it never erases the audit trail.
- **No partial success in the UI.** The Inbox reports the whole batch as applied or failed
  with per-item reasons. A failed batch stays pending so the learner can fix and retry.

### 5.5 Provenance and audit

- `assistant_proposal_events` is append-only: created, validated, approved, rejected,
  applied, failed, undone. It records the batch, item, actor (human session or automation
  token), timestamp, provider/model, and content hashes. It does not store raw prompts.
- Create-note proposals add the tag `ai::generated` by default (toggle in Assistant
  settings). The learner can search `tag:ai::generated`, remove the tag, or delete the
  notes. Edits may add `ai::edited` if the same setting is on.
- The proposal item keeps the proposed values and, for edits, the previous values, so the
  diff and undo do not depend on the chat history.

## 6. AI Inbox

### 6.1 Virtual inbox, not a deck per deck

**Recommendation:** a persisted **virtual inbox** grouped by target deck. Do not create a
real `AI Inbox` deck row per deck by default.

Why:

- Inbox items are not notes or cards yet. A real deck would make them schedulable, count
  them in the deck table, and need special exclusion rules in every queue and statistic.
- The learner's request is "know whether to keep these items," which is an approval state,
  not a scheduling location.
- Grouping by target deck gives the same "inbox for this deck" experience without polluting
  the deck tree: the deck row shows `AI Inbox (3)`, and the panel opens filtered to that
  deck.

An optional setting, **Route approved AI notes through a staging deck**, can create
`AI Inbox::<Deck>` for learners who want a physical holding area. Default off. If enabled,
approval creates the note in the staging deck and the Inbox offers **Move to target deck**
after review. This is a routing convenience, not the storage model.

### 6.2 Surfaces

- A new `assistant-inbox` panel in the workspace, opened from the assistant panel header
  (`Inbox (N)`), a deck's `⋯` menu (`AI Inbox (N)`), and the command palette.
- Left column: target decks with pending counts, plus an "All decks" entry.
- Right column: proposal cards with kind-specific previews:
  - create: rendered front/back through the real template, target deck/type, tags,
    validation checklist, duplicate warning;
  - edit: side-by-side old/new diff, field by field;
  - tags: added/removed chips and the affected notes;
  - moves: a deck path change, with the preset warning.
- Actions: **Approve**, **Edit & approve** (opens the existing Notes editor prefilled),
  **Reject**, **Approve all safe** (only items with no warnings), and **Undo** on an applied
  batch.
- Empty, loading, error, partial, and conflict states are explicit. A conflict names the
  note and the reason; it never silently overwrites.

### 6.3 Where generated questions go

The assistant does not "upload" into a deck. It creates a proposal whose target deck and
note type are explicit. On approval, the existing content service creates the note and its
cards in that deck. If the assistant does not know the target, it must ask; the Inbox also
requires a target before approval. It never guesses a deck.

## 7. Semantic retrieval

### 7.1 Reuse the existing search grammar

The browser already has one search implementation: bare terms, `deck:`, `note:`, `tag:`,
`field:`, `is:`, `prop:`, dates, negation, `or`, parentheses, and wildcards (ADR 0036).
Semantic search must not create a second grammar.

The retrieval service therefore:

1. Resolves structured filters through the existing content search service, producing a
   candidate note set.
2. Embeds the query (or uses the source note's stored vector).
3. Ranks the candidates by cosine similarity.
4. Optionally fuses the existing lexical match score with the vector score (reciprocal rank
   fusion) and returns `matched_by` for each result.

This also means deck, tag, note-type, suspension, and date filters work exactly as they do
in Browse, and the assistant gets the same result shapes.

### 7.2 Local embedding model

**Decision (2026-11-04):** a local **English-only** CPU model for v1, behind a
`TextEmbedder` port, with the model downloaded on first use (pinned URL + SHA-256) rather
than bundled in the installer. The contract keeps `model_id` on every vector so a
multilingual model can be added later as a re-index, without a schema change.

**Update (2026-11-05):** the owner switched the default to multilingual
`paraphrase-multilingual-MiniLM-L12-v2` (384 dimensions, official fp32 ONNX, ~470 MB)
under ADR 0070. The English-only text below records the original v1 decision; it no
longer describes the shipped model. Switching models remains a re-index, not a schema
change, and the service prunes vectors from older model ids after a successful batch.

- Candidate: a small English sentence-transformer exported to int8 ONNX (384 dimensions,
  roughly 25 MB). It is smaller and faster than a multilingual model.
- **Known limitation:** Portuguese notes are not semantically matched well by an English
  model. Exact words, tags, and the existing lexical search still work. A multilingual
  model is the documented upgrade path; switching models re-indexes the collection and
  leaves the notes untouched.
- Why local: note text is the most sensitive data in the app. Indexing must not become a
  silent egress path, and search must work offline after the model is present.
- Why download-on-demand: even at ~25 MB, the model is not Python code, so the PyInstaller
  spec would need explicit data handling. Downloading keeps the installer small and lets
  the learner see and consent to the one-time fetch. The checksum is pinned in code. A
  fully offline installer can bundle the same artifact later without changing the contract.
- Provider embeddings remain a later optional mode with their own consent and cost. They
  are never the default and never required.

This is still a packaging risk. The retrieval slice starts with a spike that proves ONNX
runtime, model loading, indexing speed, and PyInstaller packaging in the frozen desktop
backend before any schema or UI work. If the spike fails, the fallbacks in order are: bundle
the model, use provider embeddings behind consent, or ship lexical-only related search.

### 7.3 Storage

- **Desktop/SQLite:** a derived sidecar next to the library (for example
  `<library>.assistant-index.sqlite`), containing `note_id`, `content_hash`, `model_id`,
  `vector`, and index metadata. It is a cache, not canonical data: deleting it loses
  nothing and a rebuild restores it. The portable library file stays the single source of
  truth and the backup unit, so a 100 MB index does not multiply every backup. This is an
  architecture change and is settled in ADR 0061; the alternative, one additional table in
  the library file, is documented as the fallback if the sidecar is rejected.
- **Hosted/PostgreSQL:** a user-scoped `retrieval_documents` table with the same columns,
  behind the same port. Vectors use a portable `LargeBinary` payload (SQLite BLOB /
  PostgreSQL `bytea`); the project has no BLOB columns today, so this is a deliberate new
  portable type. Python brute-force cosine ranks them. `pgvector`, `sqlite-vec`, and a
  database FTS index are later optimizations with their own ADR, not part of v1.
- **Transactions:** embedding computation never runs inside a write transaction. One short
  UoW reads the dirty note and its content hash, the transaction closes, the embedder runs,
  and a second short UoW upserts the vector with a compare-and-set on `content_hash`. This
  respects SQLite's `BEGIN IMMEDIATE` serialization.
- Every row and query is `user_id`-scoped. A shared library file is not shared between
  users; the desktop is one local profile.

### 7.4 Index lifecycle

- On note save, mark the note dirty (store its current `content_hash`). On delete, remove
  its vector. On import, mark every imported note dirty.
- `POST /v1/retrieval/index` processes a bounded batch (for example 100 notes) and returns
  progress. The workbench loops with a visible progress bar and a Cancel action. There is no
  background worker and no hidden collection sweep.
- `GET /v1/retrieval/status` reports total/indexed/dirty counts, the model id, coverage, and
  the last error. Search results carry a `coverage` note while the index is partial.
- A stale vector is detected by comparing the stored `content_hash` with the note's current
  hash. The existing ADR 0053 hash is reused; no second identity scheme.
- Rebuilding is `DELETE` for the user's rows plus a fresh batch run; it is reversible and
  never touches notes.

### 7.5 Limits and scaling

- Brute-force cosine is acceptable for a local library of roughly 10k–50k notes with an
  in-process vector cache. Document the measured limit.
- Above that, evaluate `sqlite-vec` or `pgvector` behind the same port, with a new ADR. Do
  not add a second search service or an external vector database.
- Indexing speed and query latency are measured in the slice, not assumed.

## 8. Security and privacy model

### 8.1 Threat table

| Threat | Control |
|---|---|
| Prompt injection in a note tells the model to delete or overwrite data. | The model has no write tool and no approval endpoint. It can only propose; the human sees the exact diff. Destructive operations are not in the tool surface. |
| The model proposes a note into the wrong deck or type, changing scheduling. | Explicit target IDs, schema validation, rendered preview, preset warning on moves, and approval. The assistant must ask when the target is ambiguous. |
| A batch partially applies and corrupts state. | Validate all items first, one transaction per batch, idempotency key, revalidation at approval, per-item conflict reasons. |
| Library content leaks to a provider. | Per-provider read consent, per-provider propose consent, receipts, local indexing, and no background egress. Context chips require read consent. |
| An external assistant token is stolen or over-scoped. | Prefix-identifiable token, SHA-256 hash at rest, `read`/`propose` scopes only, short expiry, revocation, loopback binding, per-token rate limits, audit. |
| A hosted user sees another user's proposals or vectors. | `user_id` on every table and query; integration tests; PostgreSQL suite. |
| Runaway model loops create cost or spam. | 8-round tool bound, per-call item caps, per-hour proposal caps, no auto-send, visible batch count. |
| A generated note contains unsafe markup. | Reuse the existing content validation and render path; no new HTML path; the preview is the review renderer. |

### 8.2 Data-egress matrix

| Data | Where it goes | When |
|---|---|---|
| Current card context | Selected provider | Only when the learner sends a message with the context chip and read consent is on |
| Tool results (search, note, related) | Selected provider | Only when the model calls a read tool with consent; receipt shown |
| Proposal payload | Local API | When the model calls a propose tool; not sent to the provider again unless the model includes it in its reply |
| Embeddings and vectors | Local machine only | Indexing and search; never a provider |
| Chat text and attachments | Selected provider | Every message, as today |
| Automation token | Local API | External bridge calls; never logged |

### 8.3 Consent model

- `library-read.<provider>` remains the read consent.
- Add `library-propose.<provider>`, default off, with a stronger dialog: "The assistant can
  draft new notes and edits. Nothing is written until you approve it in the AI Inbox. Drafts
  are stored in this library." Enabling propose requires read consent.
- Revoking either scope takes effect on the next message. Revoking propose leaves pending
  proposals intact; they can still be approved or rejected manually.
- The external bridge has its own Settings section and token list; it is not tied to a
  provider.

## 9. Data model and API

### 9.1 Module wiring

The work adds two backend modules, following the existing pattern:

- `modules/assistant/` — proposal kinds, validation, approval, inbox summary, automation
  tokens; adapter in `infrastructure/assistant/`.
- `modules/retrieval/` — embedder port, vector store port, search and index status;
  adapter in `infrastructure/retrieval/`.

Each module gets `api.py`, `schemas.py`, `models.py` (frozen dataclasses), `ports.py`,
`service.py`, and `errors.py` where needed. Services are constructed in
`composition.create_app_context`, exposed on `AppContext`, and their routers are included in
`app_factory.py`. Table modules are imported in `migrations/env.py`, domain errors are added
to `shared/errors.py`, and the module table in `docs/architecture/overview.md` gains a row.
The retrieval service reads notes through `ContentService`, never through content tables.

### 9.2 New tables (schema starts at 23; each slice adds its own reversible migration)

| Table | Purpose | Key columns |
|---|---|---|
| `assistant_proposal_batches` | One model-proposed batch | `id`, `user_id`, `client_request_id` (unique per user), `kind`, `status`, `title`, `source_provider`, `source_model`, `context_hash`, `created_at`, `decided_at`, `applied_at`, `error` |
| `assistant_proposal_items` | One proposed change | `id`, `batch_id`, `user_id`, `ordinal`, `kind`, `status`, `target_note_id`, `target_deck_id`, `target_note_type_id`, `payload_json`, `validation_json`, `before_json`, `result_json`, `content_hash`, `created_at`, `decided_at` |
| `assistant_proposal_events` | Append-only audit | `id`, `user_id`, `batch_id`, `item_id`, `event`, `detail_json`, `created_at` |
| `retrieval_documents` | Hosted vector store only; SQLite uses the sidecar | `user_id`, `note_id`, `model_id`, `content_hash`, `vector`, `updated_at` |
| `automation_tokens` | External bridge tokens (A8) | `id`, `user_id`, `name`, `token_hash`, `scopes`, `expires_at`, `created_at`, `last_used_at`, `revoked_at` |

No existing table changes. Notes, cards, review logs, and scheduling tables are untouched.
Soft-delete and compare-and-set rules continue to apply.

### 9.3 Endpoints

All are user-scoped and use the existing error envelope.

```text
POST   /v1/assistant/proposals                 create a batch (kind-specific payload)
GET    /v1/assistant/proposals                 list/filter by status, deck, kind
GET    /v1/assistant/proposals/{batch_id}      detail with items and validation
POST   /v1/assistant/proposals/{batch_id}/approve
POST   /v1/assistant/proposals/{batch_id}/reject
POST   /v1/assistant/proposals/{batch_id}/undo
GET    /v1/assistant/inbox/summary             counts per deck and kind
POST   /v1/retrieval/search                    hybrid search (query or source note)
GET    /v1/retrieval/status                    coverage, model, dirty count
POST   /v1/retrieval/index                     process one bounded batch
POST   /v1/retrieval/rebuild                   clear the user's derived index
POST   /v1/automation-tokens                   create a scoped external token (A8)
DELETE /v1/automation-tokens/{id}              revoke (A8)
```

OpenAPI changes follow the standing order: edit the API, `pnpm openapi:export`,
`pnpm client:generate`, `pnpm client:typecheck`, `pnpm client:test`.

### 9.4 Tool bounds

| Tool | Bound |
|---|---|
| `propose_notes` | ≤ 20 items; ≤ 8,000 characters per field; ≤ 64 KB total |
| `propose_updates` | ≤ 20 items; same field caps |
| `propose_tags` | ≤ 50 notes per call; ≤ 20 tags per note |
| `propose_moves` | ≤ 50 notes; ≤ 20 new decks |
| `get_selection` | ≤ 50 notes per page; 600 characters per note; 16 KB per result |
| `find_related` | 1–30 results; 16 KB per result |
| `get_inbox_summary` | counts only |

The existing 16 KB per-result cap and 8-round loop bound remain.

## 10. Requirement IDs

New requirements to add in the brief revision:

| ID | Requirement |
|---|---|
| `REQ-ASSIST-003` | The assistant can attach the current review card or browse selection as context without copy-paste; the context is visible, removable, and sent only with consent. |
| `REQ-ASSIST-004` | The assistant can draft notes and edits, but every draft is a persisted proposal that is inert until a human approves it. |
| `REQ-ASSIST-005` | Proposals use the target note type's real field keys and are validated against its templates, Cloze/Multiple Choice rules, deck, and duplicates. |
| `REQ-ASSIST-006` | The AI Inbox groups pending proposals by target deck and supports approve, edit-and-approve, reject, and undo. |
| `REQ-ASSIST-007` | The assistant can search the learner's own collection semantically, using a local index and the existing search grammar for filters. |
| `REQ-ASSIST-008` | Selection-scoped operations are bounded to an explicit selection, filtered set, saved search, note type, or deck subtree. |
| `REQ-ASSIST-009` | The assistant can propose tags and field rewrites for a bounded selection, with a diff and approval. |
| `REQ-ASSIST-010` | The assistant can propose deck creation and note moves; it cannot delete or merge. |
| `REQ-ASSIST-011` | An external assistant can use a scoped, expiring token with `read`/`propose` only; approval stays in the app. |
| `NFR-ASSIST-001` | No assistant tool can write directly; approval is a human action and is audited. |
| `NFR-ASSIST-002` | Every operation is bounded, idempotent where retryable, and fails atomically per batch. |
| `NFR-ASSIST-003` | Semantic indexing is local; note content is not sent to a provider for indexing. |
| `NFR-ASSIST-004` | Proposal validation is deterministic and re-run at approval; conflicts never overwrite silently. |

## 11. Slice plan

The order follows the learner's stated priority and the 2026-11-04 decision to ship the
in-app assistant and the external bridge in the same effort: explain, generate/import,
related search, external bridge, tag/rewrite a set, organize, bulk jobs. Each slice is
independently reviewable and ends with evidence and a roadmap update.

### Phase 0 — Governance and decisions (complete, 2026-11-04)

- **Objective:** admit the scope and settle the contract.
- **Work:** the product brief gained the 2026-11-04 revision, REQ-ASSIST-003…011, and
  NFR-ASSIST-001…004; ADRs 0059 (capability broker and proposals), 0060 (AI Inbox and
  schema-aware note proposals), 0061 (local semantic retrieval), and 0062 (external MCP
  bridge) are accepted; `docs/architecture/assistant.md` is the owning document; the
  `CLAUDE.md` routing row and hard boundary are updated. `docs/help/assistant.md` and its
  `HelpTopic` value are added when the UI ships.
- **Acceptance:** the brief and ADRs agree; the documentation test passes; no code or
  schema change.
- **Out of scope:** implementation.
- **Evidence:** `uv run pytest tests/architecture/test_documentation.py -q` passes; the
  OpenAPI snapshot and generated client are unchanged.

### Slice A1 — Context bridge and "Explain this card" (read-only) — delivered 2026-11-04

- **Objective:** the assistant can see what the learner is looking at without copy-paste.
- **Delivered:** `apps/workbench/src/shell/assistantContext.ts` defines the review-card and
  browse-selection context, normalizes stored context, bounds note IDs/snapshots, and
  renders the provider prompt block. `assistant.openRequested` carries
  `{prompt, context}`; `Workbench` opens the secondary sidebar and `AssistantChat` consumes
  the event (the panel is always mounted). The review card's ⋯ menu has **Explain this
  card**; the Browse selection bar has **Ask assistant** with the active query. The
  assistant shows a removable chip, fetches the note by ID at send time under the
  `library-read` consent, prepends a bounded context block, stores the context on
  `ChatTurn`, and renders it in the transcript. With consent off it shows an access notice
  and attaches nothing. Assistant settings gained a `?` link to `docs/help/assistant.md`.
- **Out of scope:** writes, retrieval, auto-sending a message, unsaved editor drafts.
- **Acceptance:** met. With read consent on, Explain opens the sidebar, prefills a prompt,
  and attaches the card; the note is fetched fresh and the provider request contains the
  context block; with consent off the action explains how to enable it and attaches
  nothing; the chip is removable; a reload preserves the context on the stored turn; Browse
  carries note IDs and the query, not row bodies.
- **Tests:** 11 Vitest cases in `tests/assistantContext.test.ts` (normalization, bounds,
  prompt block, snapshot, storage round trip); the full workbench suite is 249/249; three
  Playwright flows in `e2e/shell.spec.ts` (review action at `:474`, browse selection at
  `:590`, consent-off at `:656`) pass on an isolated temporary library.
- **Evidence (2026-11-04):** `pnpm ci:frontend` passes (client 21 tests, workbench 249
  tests, both typechecks, Vite build); the three new Playwright tests pass 3/3 at ports
  8011/5181. No backend, OpenAPI, schema, or migration change.
- **Docs:** `docs/architecture/{assistant,workbench}.md`, `docs/help/assistant.md`, this
  roadmap.

### Slice A2 — Proposal store, AI Inbox, and note drafts (delivered 2026-11-04)

- **Objective:** generated questions become studyable notes only after approval.
- **Delivered (backend):** migration `0023_assistant_proposals` (schema 23), three
  user-scoped tables, `modules/assistant/` + `infrastructure/assistant/`, and the combined
  assistant/content unit of work. `ContentService` gained `preview_note_in_uow`,
  `create_notes_in_uow`, and `delete_note_in_uow` (the single-note methods now delegate),
  plus `NoteRepository.find_by_content_hash`. The proposal service validates every item
  against the live note type and deck (`validate_note_fields`, `generation_specs`,
  Cloze/Multiple Choice, required fields, zero-card notes, tag length), detects exact
  duplicates by content hash, stores batches/items/events, and applies an approved batch in
  one transaction with deterministic per-item GUIDs. Approve is idempotent, rejects stale
  batches, skips duplicates, and adds `ai::generated` by default; reject and undo are
  implemented. Endpoints: create/list/get/approve/reject/undo plus the inbox summary.
- **Delivered (frontend):** a per-provider **Propose changes** consent and provenance
  toggle; `get_note_type`, `propose_notes`, and `get_inbox_summary` tools, advertised only
  with propose consent; proposal receipts with **Open AI Inbox**; the `assistant-inbox`
  panel grouped by deck with field preview, validation/duplicate warnings, Approve, Reject,
  Undo, and **Edit the created note**. The input is capped at 20 items/64 KB and fields at
  8,000 characters.
- **Deviation:** pre-approval editing that opens the Notes editor prefilled is deferred.
  A2's **Edit the created note** opens the existing editor after approval. Pre-approval
  prefilled editing will be revisited with the A5 rewrite flow.
- **Out of scope:** tag/rewrite/move kinds, retrieval, external bridge, note-type creation,
  legacy option-row Multiple Choice types (rejected with a clear message; field-based MC is
  supported), and a deck-row badge (the Inbox panel and assistant button carry the count).
- **Acceptance:** met, except for the pre-approval editing note above. A draft appears in
  the Inbox, not the deck; approval creates the note and cards atomically; duplicates are
  skipped; invalid drafts stay `needs_fix` and cannot be approved; a retried request creates
  one batch; reject leaves no note; undo removes created notes while unchanged.
- **Tests:** 9 integration tests in `tests/integration/assistant/test_proposals.py`
  (create, validation, Cloze, idempotency, duplicate skip, reject, undo, batch cap, deck
  grouping), the migration round-trip, the OpenAPI snapshot, and the full backend suite.
  The workbench suite covers the new tool schemas/validation/proposal execution (252
  tests); four Playwright flows cover context, consent-off, and draft → AI Inbox → approve.
- **Evidence (2026-11-04):** `pnpm ci:backend` passes with **403 passed, 7 PostgreSQL
  skipped** (ruff and strict mypy clean), including the migration round-trip and the new
  assistant integration tests; `pnpm ci:frontend` passes (client 21 tests, workbench 252
  tests, both typechecks, Vite build); the four assistant Playwright tests pass 4/4 at
  ports 8011/5181. The full local Playwright suite passes 91/93; the two remaining
  scoped-session tests pass when run alone and fail only in the shared-library full run
  (ordering/capacity in the shared test library, outside this slice).
- **Docs/migration:** `docs/architecture/{assistant,database,workbench,overview}.md`,
  `docs/help/assistant.md`, this roadmap, and the slice roadmap.

### Slice A3 — Local semantic retrieval and related content (delivered 2026-11-04)

- **Objective:** "find the closest thing in my collection" returns real ranked notes.
- **Delivered (backend):** migration `0024_retrieval_documents` (schema 24; the table is
  created on PostgreSQL only), `modules/retrieval/` + `infrastructure/retrieval/`, a
  `TextEmbedder` port, the ONNX `all-MiniLM-L6-v2` adapter (384 dimensions, mean-pooled and
  L2-normalized; multilingual `paraphrase-multilingual-MiniLM-L12-v2` since 2026-11-05,
  ADR 0070), a deterministic hashing embedder for tests, and a derived SQLite sidecar
  (`<library>.assistant-index.sqlite`) plus a hosted `retrieval_documents` store.
  `ContentService` gained index documents, note hashes, and all-note-id helpers. The
  retrieval service computes status/coverage and stale counts from `content_hash`, indexes
  bounded batches (1–200) with no write transaction held during embedding, rebuilds the
  derived index, and searches by cosine similarity with optional Anki-grammar filters.
  Endpoints: `GET /v1/retrieval/status`, `POST /v1/retrieval/search`,
  `POST /v1/retrieval/index`, `POST /v1/retrieval/rebuild`.
- **Delivered (frontend):** `find_related` assistant tool (exactly one of query/note_id,
  optional filter, 1–30 results); Browse **Related** for one selected note; the
  `related-notes` panel with coverage, bounded indexing progress, hit fields/tags/scores,
  and **Open note**. If the model is absent, retrieval reports unavailable and the UI
  explains how to install it.
- **Packaging:** the PyInstaller spec collects `onnxruntime`, `tokenizers`, and `numpy`; a
  frozen backend build succeeded and `pnpm desktop:smoke` passed with the model present
  (`/v1/retrieval/status` reports available) and reports unavailable without it. A download
  script pins the model and tokenizer URLs and SHA-256. The current asset is the ~90 MB fp32
  English export; the multilingual switch (ADR 0070) uses the ~470 MB fp32 export, and int8
  quantization remains a follow-up.
- **Out of scope:** provider embeddings, external vector databases, FTS replacement,
  pgvector/sqlite-vec, a multilingual model (delivered 2026-11-05, ADR 0070), and an in-app
  model-download UI. The download is script-driven; the feature stays off until the model is
  installed.
- **Acceptance:** met for small fixtures: an English or Spanish query returns relevant
  notes, related search excludes the source and finds its sibling, filters use the browser
  grammar, an edited note becomes stale and is re-indexed, a deleted note disappears, rebuild
  clears the derived vectors, and no model reports unavailable. A 1,000-note indexing
  benchmark was not run here (delivered in A9); a model-id switch/prune test was added
  2026-11-05.
- **Tests:** 9 integration tests in `tests/integration/retrieval/`; ONNX English,
  Spanish, and cross-lingual unit tests; an opt-in multilingual golden set; hashing
  determinism tests; assistant tool schema/validation/execution tests (workbench 256
  total); the Playwright related-notes flow indexes and finds the sibling.
- **Evidence (2026-11-04):** `pnpm ci:backend` passes **420 passed, 7 PostgreSQL skipped**
  (ruff and strict mypy clean); `pnpm ci:frontend` passes (client 21 tests, workbench 256
  tests, both typechecks, Vite build); the full local Playwright suite is 93/95, with the
  focused related-notes flow passing and the two remaining scoped-session tests passing
  alone (shared-library ordering/capacity, outside this slice);
  `pnpm desktop:backend:build` and `pnpm desktop:smoke` pass with the model present.
- **Docs/migration:** `docs/architecture/{assistant,database,workbench,overview}.md`,
  `docs/help/assistant.md`, this roadmap, the slice roadmap, and
  `apps/api/scripts/download_embedding_model.py`.

### Slice A8 — External assistant bridge (delivered 2026-11-04)

- **Objective:** a secure way for Claude Desktop/Code or another MCP client to use the
  collection.
- **Delivered (backend):** migration `0025_automation_tokens` (schema 25) with
  `automation_tokens` (SHA-256 hash, `fsrs_at_` prefix, scopes, expiry, last-used, revoked)
  and append-only `automation_token_events`. A separate `AutomationTokenService` creates,
  lists, and revokes tokens; the raw value is returned once. The `/v1/automation-tokens`
  management endpoints accept only the user's normal session/launch token. A separate
  `/v1/bridge/*` router accepts only automation tokens and exposes read tools plus proposal
  creation and inbox counts. It has no approve/reject/undo/delete/settings/scheduling/token
  endpoint. Scope checks return 403; expired/revoked/unknown tokens return 401; calls are
  rate-limited at 120/minute per token with `Retry-After`; every call, denial, creation, and
  revocation is audited.
- **Delivered (frontend):** Settings → **External assistant** creates read-only or
  read+propose tokens (1–720 hours), shows the raw token once, copies a complete MCP client
  configuration using the resolved backend URL, lists prefix/scopes/expiry/last-used/revoked
  state, and revokes tokens. No stored hash is displayed.
- **Delivered (bridge):** `apps/api/scripts/assistant_mcp.py` uses MCP 2.x `MCPServer` over
  stdio. Tools: `list_decks`, `list_tags`, `list_note_types`, `get_note_type`,
  `search_cards`, `get_note`, `find_related`, `propose_notes`, `get_inbox_summary`. There is
  no approval tool. It reads `FSRS_CARDS_API_URL` and `FSRS_CARDS_AUTOMATION_TOKEN`, never
  logs the token, and returns a clear error when the app is not running.
- **Deviation:** the bridge is a `uv run` script, not a packaged second desktop executable;
  packaging it is a follow-up. The external client's own model egress is outside the app's
  receipts, so the token is short-lived and revocable.
- **Out of scope:** approve/undo over MCP, direct database access, network exposure,
  provider keys in the bridge, reusing the desktop launch token.
- **Acceptance:** met. A read token cannot propose; a propose token can draft but has no
  approve route; revocation is immediate; expired/unknown tokens are rejected; events are
  recorded; the MCP tool list contains no approval tool; the app remains the only approval
  surface.
- **Tests:** 7 integration tests in `tests/integration/assistant/test_bridge_api.py` (create/list/revoke,
  scope denial, propose + no approve route, read tools, expiry/unknown/no-auth, events,
  read-scope requirement); the MCP server's tool list was inspected and contains no approval
  tool; the Settings token flow has a Playwright test.
- **Evidence (2026-11-04):** `pnpm ci:backend` passes **428 passed, 7 PostgreSQL skipped**
  (ruff and strict mypy clean); `pnpm ci:frontend` passes (client 21 tests, workbench 256
  tests, both typechecks, Vite build); the full local Playwright suite is 94/96, with the
  Settings token flow passing and the two remaining scoped-session tests passing alone
  (shared-library ordering/capacity).
- **Docs:** `docs/architecture/{assistant,database,workbench,overview}.md`,
  `docs/help/assistant.md`, this roadmap, the slice roadmap.

### Slice A4 — Selection scopes and tag proposals (delivered 2026-11-04)

- **Objective:** the assistant works on a chosen set, not the whole collection.
- **Delivered (backend):** `SelectionScope` resolves either explicit note IDs or an
  Anki-style query. `ProposalService.get_selection` returns a bounded page (≤50 notes,
  600-character previews, tags, deck/note type, total and `has_more`). `create_tag_batch`
  supports `add_tags`, `remove_tags`, and `replace_tags` over the current selection or a
  query; it intersects explicit note IDs with the active selection, resolves a query to at
  most 2,000 notes, normalizes tags (NFC/lower/trim, ≤64 characters, ≤20 tags), and stores
  one item with the resolved note IDs and a sample. Approval applies the uniform change in
  one transaction through `ContentService.apply_tag_changes_in_uow`: tags, canonical hash,
  and revision are updated, the reserved `marked` tag is always preserved, and before/after
  tag maps are stored for undo. Undo refuses if a note's current tags no longer match the
  applied result. Endpoints: `POST /v1/assistant/selection`,
  `POST /v1/assistant/tag-proposals`; the bridge exposes the same two under
  `/v1/bridge/selection` and `/v1/bridge/tag-proposals` with read/propose scopes. No schema
  migration.
- **Delivered (frontend):** Browse **Ask assistant** now works with selected notes or, with
  no selection, the active filter; the context chip shows `Filter: …`. The assistant gains
  `get_selection` and `propose_tags` (with the active selection injected by the client);
  the AI Inbox renders tag batches with mode, tag chips, note count, and a sample. Proposal
  receipts open the Inbox and approval/undo use the existing actions.
- **Out of scope:** rewrites, moves, bulk jobs, automatic tag taxonomy, cross-page
  selection (the browser selection remains the current page; a whole-filtered set uses the
  query scope).
- **Acceptance:** met. A 2,000-note query is never sent in one call; the assistant pages a
  bounded sample; a query proposal reports its resolved note count; explicit note IDs are
  intersected with the selection; tags are normalized/capped and `marked` is preserved;
  approval is atomic and undo conflicts after a manual tag edit.
- **Tests:** 7 integration tests in `tests/integration/assistant/test_selection_tags.py`
  (selection by notes/query, add/approve/undo with `marked`, scope intersection,
  remove/replace, undo conflict, validation, bridge scopes); workbench tests for
  `get_selection`/`propose_tags` normalization and execution; a Playwright flow from a
  Browse filter through the mocked assistant, AI Inbox, approval, and `tag:reviewed` search.
- **Evidence (2026-11-04):** `pnpm ci:backend` passes **439 passed, 7 PostgreSQL skipped**
  (ruff and strict mypy clean); `pnpm ci:frontend` passes (client 21 tests, workbench 259
  tests, both typechecks, Vite build); the focused tag-proposal Playwright flow passes. The
  full local Playwright suite was not clean during this slice because concurrent Browse drag
  and quick-search work was changing those specs; the A4 flow, the two Browse listing/search
  tests, and the scoped-session tests all pass when run alone.
- **Docs:** `docs/architecture/{assistant,database,workbench}.md`,
  `docs/help/assistant.md`, this roadmap, the slice roadmap.

### Slice A5 — Rewrite and explanation proposals (delivered 2026-11-04)

- **Objective:** improve a question, answer, or explanation with a reviewable diff.
- **In scope:** `propose_updates` for field values; side-by-side diff; revalidation of
  templates, Cloze, and Multiple Choice; compare-and-set against the note's current
  `content_hash`; merging changed values into the current full field map so omission never
  blanks a field; undo; **Rewrite for clarity** in the review ⋯ menu.
- **Delivered:** `ContentEditConflict` and `NoteRepository.save_if_hash`;
  `ContentService.update_fields_in_uow`; `FieldRewrite`/`CreateUpdateProposalCommand` and
  `create_update_batch`, `_approve_update_batch`, `_undo_update_batch` in `ProposalService`;
  `POST /v1/assistant/update-proposals` and `POST /v1/bridge/update-proposals`; the
  `propose_updates` tool and its bounds; Review's **Rewrite for clarity** action; the AI
  Inbox before/after field diff; `item.before` in the proposal response. No schema migration.
- **Out of scope:** note-type/field/template edits, bulk rewrites, scheduling changes.
- **Acceptance:** the diff shows old and new values; the current template renders both; a
  note edited after proposal creation conflicts instead of overwriting; approval leaves
  FSRS state untouched; undo restores the old values while unchanged.
- **Tests:** `tests/integration/assistant/test_update_proposals.py` (approve/undo with due
  unchanged, manual-edit conflict, unknown/no-op fields, Cloze validation, selection scope,
  bridge propose scope), `tests/shell/assistant.test.ts` (`propose_updates` normalization
  and consent), and the focused Playwright rewrite → approve → review flow.
- **Evidence:** `pnpm ci:backend` passes **446 passed, 7 PostgreSQL skipped** (ruff and
  strict mypy clean); client typecheck and its 22 tests pass; the 284 workbench tests pass;
  the focused rewrite Playwright flow passes, and the docs integrity test passes.
  `pnpm ci:frontend` could not complete because a concurrent workstream was mid-edit on
  untracked `panels/browse/BrowseRowMenu.*` files and `BrowsePanel.tsx`; the workbench
  typecheck fails only there, not in the A5 files.
- **Docs:** `docs/architecture/{assistant,workbench}.md`, `docs/help/assistant.md`, this
  roadmap, the slice roadmap.

### Slice A6 — Organization proposals (delivered 2026-11-04)

- **Objective:** propose a deck structure and note moves without destructive edits.
- **In scope:** `list_presets`, `create_deck`, and `propose_moves`; Inbox deck-tree and
  move previews with a preset warning; approval; undo while the target is unchanged.
- **Delivered:** `NewDeck`/`CreateDeckProposalCommand`/`CreateMovesProposalCommand` and
  `create_deck_batch`, `create_move_batch`, `_deck_plan`, `_approve_deck_batch`,
  `_undo_deck_batch`, `_approve_move_batch`, `_undo_move_batch` in `ProposalService`;
  `ContentService.create_deck_in_uow`, `delete_deck_in_uow`, `move_notes_in_uow`, and
  `deck_paths`; `POST /v1/assistant/deck-proposals`, `/v1/assistant/move-proposals`,
  `/v1/bridge/deck-proposals`, `/v1/bridge/move-proposals`, and `GET /v1/bridge/presets`;
  the `list_presets`, `propose_decks`, and `propose_moves` tools (built-in and MCP, with
  the previously missing `get_selection`/`propose_tags`/`propose_updates` MCP tools added
  for surface parity); Inbox deck-path and move previews. No schema migration.
- **Out of scope:** deleting/merging decks, renaming tags, changing presets, bulk note-type
  conversion.
- **Acceptance:** a proposed structure is a reviewable tree; no note moves until approval;
  a move warns that the destination preset applies; a cycle or missing parent is rejected;
  undo restores the previous deck only when unchanged.
- **Tests:** `tests/integration/assistant/test_organization_proposals.py` (tree
  approve/undo, cycle/unknown-parent/duplicate-sibling rejection, missing preset, move
  approve/undo, undo conflict after another move, selection confinement, undo blocked by
  notes in a created deck, bridge propose scope); `tests/shell/assistant.test.ts`
  (organization tool normalization, consent, preset bounding); focused Playwright deck
  proposal → approve → deck sidebar flow.
- **Evidence:** `pnpm ci:backend` passes **454 passed, 7 PostgreSQL skipped** (ruff and
  strict mypy clean); `pnpm ci:frontend` passes (client 22 tests, workbench 301 tests, both
  typechecks, Vite build); the focused organization Playwright flow passes; the docs
  integrity test passes.
- **Docs:** `docs/architecture/{assistant,workbench}.md`, `docs/help/assistant.md`, this
  roadmap, the slice roadmap.

### Slice A7 — Bulk, resumable selection jobs (delivered 2026-11-04)

- **Objective:** operate on large sets without a hidden sweep or a runaway bill.
- **In scope:** client-driven batch loop with progress, pause, resume, and cancel; per-batch
  proposals; estimated model calls before starting; persisted job cursor; per-user and
  per-token rate limits.
- **Delivered:** `shell/bulkJob.ts` (job model, slice cursor, progress, batch clamp,
  persistence under `fsrs-cards.assistant.bulk-job.v1`); the Browse **Bulk assistant**
  action and `assistant.bulkRequested`; the assistant setup card, job runner, and job card
  in `AssistantChat.tsx`; `buildBulkTagPrompt`; a per-user cap of 60 proposal batches per
  hour (`ProposalRateLimited`, 429 `rate_limited`) reached through every creation path.
  No schema migration.
- **Out of scope:** a backend worker, scheduled jobs, autonomous background operation.
- **Acceptance:** a 2,000-note tagging job runs in visible batches and can be paused and
  resumed; closing the panel stops the loop; no batch exceeds its cap; the job never
  applies without approval.
- **Tests:** `tests/unit/assistant/test_rate_limit.py` (hourly cap trips, older batches do
  not count); `tests/shell/bulkJob.test.ts` (batch clamp, estimated calls, cursor slices,
  progress, creation bounds, storage normalization, running → paused, prompt scoping);
  `tests/shell/assistant.test.ts` (bulk prompt); focused Playwright seven-note job in two
  batches with two Inbox proposals and no note changed before approval.
- **Evidence:** `pnpm ci:backend` passes **456 passed, 7 PostgreSQL skipped** (ruff and
  strict mypy clean); `pnpm ci:frontend` passes (client 22 tests, workbench 309 tests, both
  typechecks, Vite build); the focused bulk-job Playwright flow passes; the docs integrity
  test passes.
- **Docs:** `docs/architecture/{assistant,workbench}.md`, `docs/help/assistant.md`, this
  roadmap, the slice roadmap.

### Slice A9 — Evaluation and hardening (delivered 2026-11-05)

- **Objective:** prove retrieval quality and prompt-injection containment.
- **In scope:** a small golden retrieval set with recall@k/MRR; prompt-injection fixtures;
  proposal fuzzing; performance at 10k/50k; privacy review; help and architecture updates;
  a desktop smoke test with the model present and absent.
- **Delivered:** `tests/fixtures/retrieval_golden.json` and
  `tests/integration/retrieval/test_retrieval_quality.py` (12 notes/queries;
  recall@1 1.00, recall@3 1.00, MRR 1.00 against thresholds 0.90/1.00/0.93);
  `tests/integration/assistant/test_injection_and_fuzz.py` (injected text cannot approve,
  no bridge approval route, 19 malformed payloads plus invalid path/query parameters all
  return 4xx envelopes); `scripts/benchmark_retrieval.py` (10k: p95 ≈ 0.37 s; 50k:
  p95 ≈ 1.95 s with the hashing embedder and in-memory vectors); the `TextEmbedder`
  L2-normalization contract and the removal of per-query renormalization; and the privacy
  review recorded in `assistant.md` §12. No schema migration.
- **Acceptance:** the golden set meets its threshold; injection fixtures cannot cause a
  write; p95 search latency is recorded; the release checklist includes the new checks.
- **Evidence:** `pnpm ci:backend` passes **478 passed, 7 PostgreSQL skipped** (ruff and
  strict mypy clean); `pnpm ci:frontend` passes (client 22 tests, workbench 309 tests, both
  typechecks, Vite build); the documentation integrity test passes. The desktop
  build/smoke/bundle sequence and both full E2E suites are release-checklist items and were
  not re-run for this documentation-heavy slice; the frozen-backend smoke already asserts
  retrieval available/unavailable.
- **Docs:** `docs/testing.md`, `docs/architecture/assistant.md`, this roadmap, the slice
  roadmap.

### Dependency summary

```text
Phase 0 → A1 → A2 → A3 → A8 → A4 → A5 → A7 → A6 → A9
```

A1 and A2 are the critical path to "generate and import." A3 is independent of A2 and can
run in parallel if two workstreams are available. A8 (the external bridge) needs A2's
proposal store and A3's retrieval, and lands before the broader selection/rewrite work so
the external assistant can use the core tools early. A4/A5/A6 depend on A2; A7 depends on
A4/A5; A9 closes over A3–A8. A8's tool surface grows as A4–A6 add kinds; the bridge itself
does not need to be rebuilt.

## 12. Risks

| ID | Risk | Impact | Mitigation |
|---|---|---|---|
| R-AI-01 | Prompt injection through note content causes a harmful proposal. | High | No write tools; human approval with exact diff; no destructive operations; injection fixtures. |
| R-AI-02 | A draft targets the wrong deck/type and changes scheduling. | High | Explicit targets; schema validation; rendered preview; preset warning; ask when ambiguous. |
| R-AI-03 | Partial batch writes corrupt the library. | High | Validate first; one transaction per batch; idempotency; CAS; revalidation. |
| R-AI-04 | ONNX/model packaging breaks the frozen desktop backend or bloats the installer. | Medium | Packaging spike first; download-on-demand; checksum; CPU fallback; the measured provider policy is cached and re-measured after hardware changes; the Windows GPU runtime is asserted in the frozen build and smoke; measure installer growth (ADR 0145). |
| R-AI-05 | The semantic index is stale or incomplete. | Medium | Content-hash staleness; coverage status; bounded indexing; rebuild. |
| R-AI-06 | Note content leaks to a provider. | High | Per-provider read/propose consent; local indexing; receipts; egress matrix. |
| R-AI-07 | Runaway loops create cost. | Medium | 8-round bound; batch caps; per-hour caps; no auto-send; estimated calls. |
| R-AI-08 | Hosted user sees another user's data. | High | `user_id` everywhere; integration and PostgreSQL tests. |
| R-AI-09 | Custom note-type drift invalidates proposals. | Medium | Schema discovery; revalidate at approval; explicit conflict. |
| R-AI-10 | External token theft. | High | Hash at rest; scopes; expiry; revocation; loopback; audit; rate limit. |
| R-AI-11 | A proposal approved after a manual edit silently overwrites the note. | High | Add a `content_hash` compare-and-set in the apply path; show a conflict and require a fresh proposal. Existing note updates have no CAS. |
| R-AI-12 | Automation tokens inherit full user access. | High | New scoped token path with `read`/`propose` only; never reuse the desktop launch token; per-route `require_scope` enforcement. |

## 13. Decisions (2026-11-04)

The owner settled the four product/security forks:

1. **Assistant surface — in-app and external bridge together.** Build the in-app chat, the
   AI Inbox, and the scoped external MCP bridge in the same effort. The bridge lands after
   the proposal store and retrieval (A2/A3), before the broader selection and rewrite work.
2. **Embedding model — local English-only for v1.** Keep the provider and storage contracts
   model-agnostic so a multilingual model can be added later as a re-index. Portuguese
   content remains reachable through exact terms, tags, fields, and the existing lexical
   search until then; the UI documents the limitation. **Update (2026-11-05):** superseded
   by ADR 0070; the default is now the multilingual paraphrase model, and the UI no longer
   carries the English-only limitation.
3. **Inbox shape — virtual inbox with an optional staging setting.** Drafts are grouped by
   target deck and are not schedulable. The `AI Inbox::<Deck>` staging deck is opt-in.
4. **Approval path — direct approve with preview, plus Edit & approve.** Clean batches write
   atomically; anything questionable opens the real Notes editor first.
5. **Rewrites — field-level, never scheduling.** `propose_updates` stores only the changed
   field values, the full before map, and the pre-proposal `content_hash`. Approval merges
   into the current full map and compare-and-sets on that hash; a note edited after the
   proposal conflicts instead of being overwritten, and undo restores the before values
   while the note is unchanged. Rewrite proposals from a Browse turn stay inside the active
   selection; a review card carries no selection scope.
6. **Organization — additive only.** Deck proposals create decks and never rename, move, or
   delete existing ones; move proposals change membership and preset only. A deck tree is
   keyed client-side and approved parents-first in one transaction, and undo is allowed
   only while the target is unchanged (created decks still empty, moved notes still in the
   destination).
7. **Bulk work is client-driven and proposal-only.** A job resolves its selection once,
   walks it in visible batches, and creates one proposal per batch; it never approves.
   Pause, cancel, closing the panel, and reload stop it, the cursor persists locally, and
   the server's hourly proposal cap bounds cost even when a token calls the bridge.

Remaining defaults, adopted unless the owner objects: bounded batches of 20 (writes) and 50
(tags) before any bulk-job slice; the `ai::generated` provenance tag on by default; and a
derived, rebuildable index sidecar rather than a second table in the portable library file.

## 14. Out of scope

- Assistant deletion, merging, or bulk tag renaming.
- Assistant creation or editing of note types, fields, templates, presets, or settings.
- Assistant scheduling changes, review submission, or plan changes.
- Assistant code, filesystem, shell, or arbitrary network access.
- Autonomous or scheduled assistant operation; a background worker.
- Provider-side embeddings by default; external vector databases; a second search grammar.
- Server sync, mobile, and Anki `.apkg`/`.colpkg` import/export.

## 15. Immediate next actions

1. Phase 0 complete: brief revision, ADRs 0059–0062, `docs/architecture/assistant.md`,
   routing/boundary updates.
2. Slice A1 delivered: context bridge and "Explain this card."
3. Slice A2 delivered: proposal store, AI Inbox, and note drafts (pre-approval prefilled
   editing deferred to A5).
4. Slice A3 delivered: local English retrieval, `find_related`, Browse **Related**, the
   sidecar index, and the frozen-backend model smoke.
5. Slice A8 delivered: scoped automation tokens, the `/v1/bridge/*` surface, the stdio MCP
   server, and Settings token management.
6. Slice A4 delivered: selection scopes, `get_selection`, tag proposals, and Inbox tag
   previews.
7. Slice A5 delivered: `propose_updates`, Review **Rewrite for clarity**, the Inbox
   before/after field diff, `content_hash` compare-and-set, and undo.
8. Slice A6 delivered: `list_presets`, `propose_decks`, `propose_moves`, Inbox deck/move
   previews, atomic approval, and undo.
9. Slice A7 delivered: the client-driven bulk job, Browse **Bulk assistant**, the persisted
   cursor, and the hourly proposal cap.
10. Slice A9 delivered: golden retrieval set, injection and fuzz fixtures, the ranking
    benchmark, the normalization contract, and the privacy review.
11. The slice plan is complete. Remaining: the release checklist, plus the deferred items
    in §15 (pre-approval editing, MCP executable packaging, int8 quantization, a
    production-model retrieval evaluation, and ANN/matrix storage for very large
    libraries).
