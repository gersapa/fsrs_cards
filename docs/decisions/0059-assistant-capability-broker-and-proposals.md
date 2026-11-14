---
title: "0059 — Assistant capability broker and proposal approval boundary"
summary: "ADR 0037 made the assistant a browser-local chat. ADR 0042 added five read-only tools behind a per-provider consent and explicitly deferred writes to a later…"
status: "Accepted"
date: "2026-11-04"
---

# 0059 — Assistant capability broker and proposal approval boundary

- **Status:** Accepted (2026-11-04); implementation follows slices A1–A9.
- **Amends:** ADR 0042's deferred write clause. Reads remain as ADR 0042 defines them.
- **Related:** ADR 0037 (assistant chat), ADR 0044 (web search), ADR 0060 (AI Inbox and
  note proposals), ADR 0061 (local retrieval), ADR 0062 (external MCP bridge),
  `REQ-ASSIST-003`…`011`.

## Context

ADR 0037 made the assistant a browser-local chat. ADR 0042 added five read-only tools behind
a per-provider consent and explicitly deferred writes to a later decision with a
proposal-then-approve flow. The learner now wants the assistant to explain the current card,
draft new questions, find related material, tag or rewrite a selected set, and propose a
deck structure. The product brief still forbids any AI write, so this decision must both
admit the capability and define the safety boundary before code changes.

A read error wastes a message. A write error changes study material and, if it moves a note,
changes which preset schedules its cards. The assistant must therefore never be able to
write directly, and the learner must see the exact effect before it is applied.

The requested "two agents" idea is useful as a boundary, not as two language models: an
outside model reasons, while the app owns retrieval, schema validation, proposal storage,
and approval. A second LLM inside the app would add key management, cost, latency, prompt
injection surface, and audit complexity without removing the need for the boundary.

## Decision

### The broker boundary

1. The assistant receives a fixed, typed tool surface defined in code. It never receives
   SQL, table access, arbitrary HTTP, a filesystem, a shell, provider keys, or the approval
   endpoint.
2. Read tools execute through the existing authenticated API under the learner's own
   identity, exactly as ADR 0042 defines. Their results are untrusted data and never change
   permissions.
3. Write-shaped tools do not write. They create **proposals** in a durable, user-scoped
   store (ADR 0060). A proposal is inert until a human approves it in the app.
4. There is no "allow writes" switch and no tool that applies a proposal. Approval is a
   separate human action with its own endpoint and audit record.
5. The built-in assistant and the external bridge (ADR 0062) use the same tool schemas and
   the same validation. Neither model can see the other's prompt, conversation, or key.

### Allowed and forbidden operations

Allowed as proposals:

- create notes, including a set of notes in one batch;
- update note field values (rewrite, clarify, add an explanation);
- add, remove, or replace tags on a bounded selection;
- create decks and move notes between decks.

Forbidden in every mode, including proposals:

- delete notes, cards, or decks; merge decks; rename tags in bulk;
- create or edit note types, fields, templates, presets, or settings;
- submit reviews, change scheduling, change desired retention, or modify plans;
- run code, read or write files, open sockets, or change the app configuration;
- approve, undo, or otherwise act on a proposal.

### Consent and data flow

1. Library reads keep the per-provider `library-read` consent of ADR 0042.
2. Proposals require a separate per-provider `library-propose` consent, default off.
   Enabling it requires read consent and a dialog that states: drafts are stored in this
   library, nothing is written until approval, and the learner can reject or undo.
3. Context chips (current card, browse selection, active filter) are reads. They require
   read consent and produce a receipt; they are removable before sending.
4. Revoking either consent takes effect on the next message. Pending proposals remain in
   the Inbox for manual approval or rejection.

### Bounds, atomicity, and audit

- Every tool call has a hard item and payload cap. A batch is validated in full before any
  write, applied in one transaction, and idempotent by `client_request_id`.
- Approval revalidates because decks, note types, and notes can change while a proposal
  waits. A conflict is reported, never silently overwritten.
- Applying a proposal uses the existing content service and shares its transaction; it does
  not add a second write path to notes.
- Every state change appends an audit event. Raw prompts are not stored.
- The assistant cannot retry a failed approval into a partial write; a failed batch stays
  pending for correction.

### Why not an in-app LLM agent

The app's "in-app agent" is deterministic: retrieval, schema discovery, validation,
proposal storage, and approval. It does not reason and has no provider key. If a future
"librarian" model is wanted to summarize retrieved notes, it requires its own ADR, consent,
and key, sees only already-scoped results, and still cannot write. It is not part of this
decision.

## Consequences

- The product brief is revised to admit proposal-based authoring and the external bridge,
  and to remove the absolute prohibition on AI-generated cards while keeping direct writes
  and destructive operations out of scope.
- New user-visible surfaces: AI Inbox, proposal previews/diffs, context chips, and a
  per-provider propose consent. New backend tables and endpoints arrive with ADR 0060.
- Note content may now leave the device through read tools and context, as ADR 0042 already
  allows, and proposal content is stored locally. Egress remains consent-gated and receipted.
- Prompt injection through note content can at most create an inert proposal. The approval
  screen shows the exact target and diff; destructive operations are absent.
- Tests must cover tool absence without consent, proposal-only writes, approval conflicts,
  idempotency, audit, and prompt-injection fixtures.
- No direct-write, delete, scheduling, settings, filesystem, or approval tool may be added
  later without a new ADR that supersedes this boundary.
