---
title: "0060 — AI Inbox and schema-aware note proposals"
summary: "Note types are user-editable. Built-in keys can be materialized into a user-owned copy with a new key, fields can be renamed or reordered, and Cloze/Multiple…"
status: "Accepted"
date: "2026-11-04"
---

# 0060 — AI Inbox and schema-aware note proposals

- **Status:** Accepted (2026-11-04); implementation follows slices A2–A7.
- **Related:** ADR 0059 (broker boundary), ADR 0032 (editable fields), ADR 0033 (editable
  templates), ADR 0046/0050 (Multiple Choice), ADR 0052/0053 (import and content hashing),
  `REQ-ASSIST-004`…`006`, `REQ-ASSIST-009`/`010`.
- **Schema:** new tables start at migration `0023_assistant_proposals` and schema 23.

## Context

The learner wants generated questions to become studyable notes without copy-paste. Direct
creation is unsafe for three reasons found in the current code:

- Note types are user-editable. Built-in keys can be materialized into a user-owned copy
  with a new key, fields can be renamed or reordered, and Cloze/Multiple Choice roles are
  encoded in templates. Hardcoding `front`/`back`/`text` fails.
- `POST /v1/notes` always inserts. It does not detect duplicates, and `ContentService`
  opens one UnitOfWork per call, so there is no batch create.
- Note updates have no version or compare-and-set. A proposal approved after a manual edit
  would overwrite the edit.

The import engine already validates notes, hashes content, and reports structured errors,
but it writes immediately, is row-atomic, and is scoped to one note type and deck per
request. It is a source of validation primitives, not the proposal store.

## Decision

### Proposal model

Three append-only-friendly tables, all `user_id`-scoped:

- `assistant_proposal_batches` — `id`, `user_id`, `client_request_id` (unique per user),
  `kind`, `status`, `title`, `source_provider`, `source_model`, `context_hash`, timestamps,
  `error`.
- `assistant_proposal_items` — `id`, `batch_id`, `user_id`, `ordinal`, `kind`, `status`,
  target note/deck/note-type ids, `payload_json`, `validation_json`, `before_json`,
  `result_json`, `content_hash`, timestamps.
- `assistant_proposal_events` — insert-only audit: batch/item, event, actor, timestamp,
  detail JSON. No update or delete repository methods.

Statuses: `pending`, `needs_fix`, `approved`, `applied`, `rejected`, `failed`, `undone`.
Kinds: `create_notes`, `update_fields`, `add_tags`, `remove_tags`, `replace_tags`,
`create_deck`, `move_notes`.

### Field contract

- Schema discovery is authoritative. The assistant reads the target note type from
  `GET /v1/note-types` on every write turn. Proposals store a `fields` object keyed by real
  field names.
- The assistant's `list_note_types` read shaper gains a write mode that exposes each
  field's `name`, `ordinal`, `required`, `field_type`, `exclude_from_search`, and the
  template `render` keys that define roles. CSS and unrelated presentation data stay out.
- Role hints (`question`, `answer`, `explanation`, `choices`, `correct`, `cloze`) are
  inferred from `render.kind`, field references, `choice_fields`, and `correct_field`.
  They are advice, never storage keys. If the map cannot describe a type, the assistant
  asks and the Inbox lets the learner map fields.
- Note-type keys are read fresh. A materialized built-in changes the key and hides the
  built-in; the assistant never assumes `basic` still exists.
- The assistant cannot create or edit note types, fields, or templates.

### Validation

Validation runs at proposal time and again at approval. The approval run is authoritative.

- **create_notes:** deck exists and is user-owned; note type exists; every key is real;
  required fields are non-empty; at least one template generates a card; Cloze syntax is
  valid; field-based Multiple Choice has at least two non-empty slots, unique choice text,
  and a correct set that references non-empty slots (exactly one correct unless
  `allows_multiple_correct`); legacy option-row Multiple Choice is rejected in v1;
  per-field and per-batch caps apply; `note_content_hash` marks duplicates.
- **update_fields:** the note and note type still exist; proposed keys are real; merging the
  changes into the current full field map still satisfies the same rules; the note's
  `content_hash` matches the proposal's `before` hash (a new compare-and-set, because note
  updates have none today); duplicates are flagged.
- **tag kinds:** notes exist; tags are trimmed, lowercased, `::`-normalized, deduplicated,
  at most 64 characters and a per-note cap; the reserved `marked` tag is preserved unless
  the learner explicitly removes it.
- **create_deck / move_notes:** parent and target exist; no name collision; no cycle;
  depth cap; the move warns that the destination deck's preset now governs the cards.

A proposal with any invalid item is `needs_fix` and cannot be approved until corrected.
Validation reuses `validate_note_fields`, `generation_specs`, the Cloze and Multiple Choice
validators, and `note_content_hash`; it does not call the import endpoints.

### Update semantics

`ContentService.update_note` replaces every field; an omitted known field becomes empty.
The proposal stores only the changed values and the apply path re-reads the note, merges
them into the current full map, validates, and writes the full map. Omission never blanks a
field. Tag updates replace the full tag set, so the batch apply reads the current set and
preserves `marked`.

### Approval, atomicity, and undo

- A batch is capped initially at 20 create/update items and 50 tag/move items.
- All items are validated before the transaction. One UnitOfWork writes all notes, cards,
  tags, or moves and updates the batch status; a crash cannot leave an applied batch marked
  pending.
- `client_request_id` makes creation retry-safe. Approving an applied batch returns its
  stored result; a changed target returns a conflict naming the item.
- Creates are soft-deleted on undo. Field edits restore `before_json` only when the current
  `content_hash` still matches the applied value. Tag changes restore the previous set.
  Moves move back. A created deck is deleted only when empty. Undo appends an event.
- Approved creates add `ai::generated` by default; approved edits may add `ai::edited`.
  The learner can turn this off and can remove the tag.

### Inbox

The Inbox is a persisted, **virtual** view grouped by target deck. It does not create a
real deck per deck, because inbox items are not notes or cards and must not enter queues,
counts, or statistics. The deck row shows `AI Inbox (N)` and opens the panel filtered to
that deck. An optional setting routes approved notes through a real `AI Inbox::<Deck>`
staging deck for learners who want a physical holding area; default off.

The panel shows a rendered card preview for creates, a field-by-field diff for updates, tag
chips for tag proposals, and a deck-path change with a preset warning for moves. Actions:
Approve, Edit & approve (opens the real Notes editor prefilled), Reject, Approve all safe,
Undo. Empty, loading, error, conflict, and partial states are explicit.

### Module and API

New `modules/assistant/` and `infrastructure/assistant/`, wired in `composition.py`,
`app_factory.py`, and `migrations/env.py`. Endpoints:

```text
POST   /v1/assistant/proposals
GET    /v1/assistant/proposals
GET    /v1/assistant/proposals/{batch_id}
POST   /v1/assistant/proposals/{batch_id}/approve
POST   /v1/assistant/proposals/{batch_id}/reject
POST   /v1/assistant/proposals/{batch_id}/undo
GET    /v1/assistant/inbox/summary
```

The content service gains a UoW-scoped create internal and a batch create method; its
existing public methods and single-note behavior remain unchanged.

## Consequences

- New schema 23 and a reversible migration; no existing table changes. Notes, cards, review
  logs, and scheduling tables are untouched.
- The content service gains a batch path and a content-hash compare-and-set. This is a
  behavior change only for proposal approval; ordinary note edits keep their current
  semantics.
- Proposal drafts survive reloads and restarts; they are data, not browser state.
- The Inbox must handle stale targets, duplicates, and partial failures visibly.
- Legacy option-row Multiple Choice note types are not supported by AI proposals in v1;
  field-based Multiple Choice is supported.
- Tests cover every kind, field discovery, validation, duplicate detection, atomic
  failure, idempotency, CAS conflicts, undo, user scoping, migration round-trip, OpenAPI,
  and the Inbox flows.
