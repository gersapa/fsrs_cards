---
title: "FSRS Cards — Product Brief"
summary: "FSRS Cards is a local-first, card-only spaced-repetition application for one learner per library. Hosted mode supports multiple accounts over PostgreSQL. It…"
status: "Active"
date: "2026-10-31"
---

# FSRS Cards — Product Brief

- **Status:** Canonical requirements for v1. Implemented state is tracked in
  `docs/tasks/slice-roadmap.md`; this brief defines scope and behavior.
- **Date:** 2026-10-31
- **Revision:** 2026-11-01 — the built-in study assistant is admitted to scope as the
  single AI feature (ADR 0037); standalone AI agents, knowledge graphs, and gap finders
  remain out of scope.
- **Revision:** 2026-11-02 — the assistant gains an opt-in, read-only view of the
  learner's notes and cards (REQ-ASSIST-002, ADR 0042). Assistant writes, assistant code
  changes, and AI-generated cards remain out of scope until an explicit later revision.
- **Revision:** 2026-11-04 — the assistant gains proposal-based authoring, local semantic
  retrieval, selection-scoped tag/rewrite/organization proposals, and a scoped external MCP
  bridge (REQ-ASSIST-003…011, ADRs 0059–0062). Direct writes, deletion, note-type/schema,
  scheduling, settings, code, and filesystem changes remain out of scope. The 2026-11-02
  write prohibition is superseded only by the proposal/approval boundary defined here.
- **Revision:** 2026-11-30 — the assistant can read the review card currently on screen
  through a consent-gated, read-only `get_current_card` tool (REQ-ASSIST-003, ADR 0222);
  nothing is attached to the conversation and a receipt names the read. Direct writes,
  deletion, note-type/schema, scheduling, settings, code, and filesystem changes remain out
  of scope.
- **Revision:** 2026-11-30 — the assistant can also read the saved note open in the Notes
  editor on demand and draft a field update confined to that note for AI Inbox approval
  (REQ-ASSIST-003/009, ADR 0224). The note must be saved first; a note-type change that is
  not saved is not visible to the assistant.
- **Revision:** 2026-11-11 — media bytes move out of the companion database into a
  content-addressed `library.media/` folder with friendly names and a small
  `library.media.sqlite` metadata store (ADR 0116); backups become incremental for images
  and use 30-minute/GFS tiers (ADR 0117). Audio, video, SVG, `.apkg` media, and media bytes
  in JSON/CSV export remain out of scope.
- **Revision:** 2026-11-12 — the Media Library adds resizable list columns, resizable
  thumbnail grids with a configurable 320 px default maximum, F2/context-menu display-name
  rename with a used-by impact preview, Zotero-style media tags (selector, multi-tag AND
  filtering, drag-to-tag, global rename/merge/delete) in companion schema 3, and live
  name+tag search. Semantic media search, colored/automatic tags, and media bytes in
  JSON/CSV export remain out of scope (ADR 0123).
- **Revision:** 2026-12-08 — SVG diagrams copied from a rendered explanation are stored
  as `image/svg+xml` media and rendered as image references, never as inline field
  markup (REQ-CONTENT-004, ADR 0240). The companion media schema moves to 7.
- **Revision:** 2026-11-12 — deleting media moves it to a Recycle Bin instead of removing
  it permanently. Every delete action is gated by an in-panel confirmation, Delete/
  Backspace works on the selected or focused unused image, and the bin supports restore,
  permanent delete, and Empty with in-use protection (companion schema 4, ADR 0124).
- **Revision:** 2026-11-09 — PNG, JPEG, and WebP images are admitted to card fields as a
  local media library (REQ-CONTENT-004, ADR 0105). Image bytes live in a companion
  `library.media.sqlite` beside the main library; backups, restore, and copies treat the
  two files as a pair.
- **Revision:** 2026-11-11 — the desktop app adds a per-profile external backup reminder
  (REQ-DATA-001, ADR 0119). It nudges manual portable copies on a configurable cadence and
  never writes to an external location by itself; automatic offsite copies and encryption
  remain out of scope.
- **Revision:** 2026-11-12 — the single-image Media Library tag editor suggests existing
  media tags from the image name, alt/link text, nearby note text, note tags, other images
  in the same notes, and optionally semantically similar notes (ADR 0130). Chips are
  advisory, use only the current media-tag vocabulary, and never write without Save tags.
  Multi-selection, new-tag invention, and automatic tagging remain out of scope.
- **Revision:** 2026-11-12 — Media Library tag suggestions gain profile-local advanced
  settings under Settings → Assistant & automation (ADR 0131): show/hide, maximum chips
  (default 8), semantic matching, semantic similarity threshold (default 30%), semantic-only
  cap (default 2), and context notes (default 5). The precedence tiers remain fixed.
- **Revision:** 2026-11-12 — card fields admit MP4 video up to 250 MB and MP3, WAV, M4A,
  AAC, OGG, and FLAC audio up to 80 MB beside the images (REQ-CONTENT-004, ADR 0129):
  an inline player chosen by kind, the floating link viewer, Media Library video posters
  and durations, and video/audio assets in `.fszc` containers. Other containers,
  transcoding, server thumbnails, progressive streaming, waveforms, SVG, `.apkg` media,
  semantic media search, and media bytes in JSON/CSV export remain out of scope.
- **Revision:** 2026-11-17 — a full collection `.fsz` archive adds a media-inclusive,
  section-based transfer format with full and fresh modes, restore/merge import, streamed
  saving, and progress/cancel (REQ-TRANSFER-001, ADR 0151). Media gains an editable
  description in companion schema 6, carried by the archive. `.apkg` stays out of scope;
  media bytes remain out of CSV, Notes JSON, and Library JSON.
- **Revision:** 2026-11-18 — deleted notes and cards move to a separate Recycle Bin with
  search, kind counts, batch restore by deletion batch, and a user-confirmed permanent
  delete that also erases their review history (REQ-CONTENT-006, schema 45, ADR 0152).
  There is no automatic expiry; restoring a note whose deck was deleted is blocked.
- **Revision:** 2026-11-18 — CSV/TSV is the one-note-type Q&A interchange with an advisory
  `#` header block and a drag/drop mapping preview; Notes JSON and full-metadata CSV are
  removed, and the AI record workflow uses scoped Library JSON (REQ-TRANSFER-001, ADRs
  0153 and 0154).
- **Revision:** 2026-11-18 — a deck/subdeck `.fszd` archive carries the `.fsz` sections
  scoped to a deck subtree or note set, with full/fresh modes, media, and split sets
  (REQ-TRANSFER-001, ADR 0155). Whole-collection `.fsz` splitting remains out of scope.
- **Revision:** 2026-11-19 — Transfer is one file-first Import surface and one five-format
  Export surface (REQ-TRANSFER-001, ADRs 0156 and 0157). Mixed positional CSV with per-row
  note type and deck, import reports with a full log and Show in Browser, notes/cards table
  exports, `.fszc` v2 with an embedded note type and app export, and `partNN` atomic split
  sets replace the format-first blocks. Library JSON is API-only; Notes JSON and the CSV/JSON
  export blocks are removed.
- **Revision:** 2026-11-20 — delimited transfer fields are Tab or Pipe only and tag lists are
  always comma-separated, with quoting for a tag that contains a comma or quote
  (REQ-TRANSFER-001, ADR 0160). The tag-separator option is removed; JSON and archive tag
  arrays are unchanged.

## 1. Product

FSRS Cards is a local-first, card-only spaced-repetition application for one learner per
library. Hosted mode supports multiple accounts over PostgreSQL. It keeps Anki's separation
between authored notes and scheduled cards and uses `fsrs-full` (import package `fsrs_core`)
as the authoritative memory scheduler. Exam optimization is provided by
`fsrs-exam-optimizer` through a read-only adapter, an advisory plan store, and an explicit
optimizer session.

The desktop application is a VS Code-like workbench: activity bar, contextual sidebar,
a single-pane dock with splits and detached panes, and a command palette. The same React
workbench must be able to ship as a webapp later.

## 2. Scope

In scope:

- Notes and cards, multiple built-in note types, decks, tags, scheduling presets.
- Standard reviews with FSRS ratings, previews, and review history.
- Multiple-choice reviews with reshuffled option positions.
- Read-only workload forecasting and retention simulation over the active collection or a
  deck/Browser-query scope (ADR 0109).
- Import/export: one file-first Import surface for Tab/Pipe-delimited text, `.fsz`/`.fszd` archives,
  split sets, and UWorld `.fszc` v2 containers, with a unified import report; one five-format
  Export surface for `.fsz`, `.fszd`, notes table, cards table, and `.fszc`, with a shared
  scope and live summary. Library JSON remains an API-only contract; Notes JSON and
  full-metadata CSV were removed in ADR 0154.
- One portable SQLite library per collection: `library.sqlite` for content and scheduling,
  plus a small `library.media.sqlite` metadata companion and the `library.media/` image
  folder once images are used.
- **REQ-ASSIST-001 — Built-in study assistant** (ADR 0037). An optional chat in the
  secondary sidebar helps the learner reason about FSRS scheduling, study plans, and app
  use, and — only when the learner explicitly enables the library-read scope — look up
  the learner's own notes and cards. The user supplies their own provider key (Anthropic,
  OpenAI, or DeepSeek); the workbench calls the provider directly from the webview, and
  keys and conversations stay in that browser profile. The assistant never writes directly;
  it may propose note, tag, and deck changes that the learner approves in the AI Inbox
  (REQ-ASSIST-004…006). It may use the selected provider's server-side web search when the model
  decides a search is needed; the browser sends that request directly to the provider and
  the app stores no search index. Acceptance: chat, conversation history (create, pin, rename, delete), settings
  (per-provider key, default model, and a panel-only text size), and the app's own zoom
  remain independent; with the library-read scope off, nothing requires a backend call,
  no note, card, review, or plan data is transmitted, and the chat itself adds nothing to
  the API contract (proposal and retrieval capabilities add their own scoped endpoints and
  tables); with the scope on, read tools use the existing authenticated API under
  the learner's own identity, library content sent to the provider is disclosed and
  consented to, and the read capability itself introduces no API, schema, or migration
  change.

- **REQ-ASSIST-002 — Assistant library read tools** (ADR 0042). When the learner enables
  the library-read scope for a provider, the assistant may call read-only tools over the
  existing API: search cards, get one note, list decks, list note types, and list tags.
  The scope is off by default, stored per provider, revocable at any time, and disclosed
  in a consent dialog naming the provider and the data that will be sent. Tool results are
  untrusted input, bounded per call, and can neither change permissions nor write.
  Acceptance: with the scope off no tools are advertised and no library data is
  transmitted; with it on the assistant can answer questions about the learner's notes and
  cards and the chat shows which lookup produced the answer; disabling the scope takes
  effect on the next message; and no write endpoint is ever called. Assistant creation or
  editing of notes and cards is governed by REQ-ASSIST-003…006 and requires proposal
  approval.

- **REQ-ASSIST-003 — Assistant context and explanation** (ADR 0059). The learner can attach
  the current review card, browse selection, or active filter to a message without
  copy-paste. The attachment is visible and removable, carries IDs and a label rather than
  stored content, and is fetched fresh under the read consent when the message is sent. An
  **Explain with assistant** action opens the assistant from the review card; **Ask about
  selection** does the same from Browse. While a review card is showing, the assistant can
  also read that card on demand through a consent-gated read tool, with a receipt and
  nothing attached to the turn. Acceptance: with read consent on, the action opens the
  secondary sidebar with a prompt and the context chip; the note content is fetched by ID
  and shown in a receipt; asking about "this card", "the question", or "the answer" reads
  the on-screen card and receipts the lookup; with consent off the action explains how to
  enable it, the read tool is not advertised, and sends nothing; removing the chip excludes
  the context; a reload preserves the context on a stored turn.

- **REQ-ASSIST-004 — Proposal-based authoring** (ADRs 0059, 0060). The assistant may draft
  notes, field edits, tag changes, and deck moves, but every draft is a persisted proposal
  that is inert until a human approves it. A separate per-provider propose consent, default
  off and requiring read consent, governs the propose tools. There is no direct write tool
  and no "allow writes" switch. Acceptance: a propose tool creates a pending proposal and
  returns a receipt; no note, card, tag, deck, or scheduling row changes before approval;
  approve applies the batch, reject discards it, and undo reverses it while the target is
  unchanged; no write endpoint is reachable by the model.

- **REQ-ASSIST-005 — Schema-aware note proposals** (ADR 0060). Proposals use the target
  note type's real field keys discovered at write time, not a hardcoded `front`/`back`/
  `text`, and are validated against required fields, template card generation, Cloze syntax,
  Multiple Choice rules, deck ownership, and duplicate content hashes. Validation is
  repeated at approval. Acceptance: a renamed or cloned note type works; an unknown field,
  an empty required field, a zero-card note, invalid Cloze, invalid Multiple Choice, a
  missing deck/type, and a duplicate are each reported without writing; the assistant
  cannot create or edit note types, fields, or templates; legacy option-row Multiple Choice
  is rejected in v1.

- **REQ-ASSIST-006 — AI Inbox** (ADR 0060). Pending proposals are grouped by target deck in
  a persisted AI Inbox and are not notes or cards. Approve writes the batch atomically;
  Edit & approve opens the real Notes editor prefilled; Reject and Undo are available. An
  optional setting may route approved notes through a real `AI Inbox::<Deck>` staging deck;
  it is off by default. Acceptance: the deck row shows a pending count; a create proposal
  renders the card preview before approval; a batch is all-or-nothing; a stale target is a
  conflict and is never overwritten; undo reverses creates, edits, tags, and moves while
  unchanged.

- **REQ-ASSIST-007 — Local semantic retrieval** (ADRs 0061, 0070). The assistant can find
  notes closest to a concept, using a local multilingual embedding index for ranking and
  the existing browser search grammar for filters. Indexing is local, bounded, resumable,
  and never sends note text to a provider. Acceptance: related notes are returned for
  English, Spanish, and Portuguese queries, including paraphrases and cross-language
  queries; exact terms, tags, and fields still work; an edited note is re-indexed and a
  deleted note disappears; status reports coverage; the index can be rebuilt from notes;
  no background worker runs.

- **REQ-ASSIST-008 — Selection-scoped operations** (ADRs 0059, 0060). The assistant works on
  an explicit browser selection, active filter, saved search, note type, or deck subtree,
  never the whole collection by default. Acceptance: a browser selection is bounded to the
  current page and passed as note IDs; a filtered-set operation resolves the query on the
  server, reports `M of N`, and respects a hard cap; a note outside the scope is rejected;
  the assistant can page through a bounded sample.

- **REQ-ASSIST-009 — Tag and rewrite proposals** (ADR 0060). The assistant can propose tag
  sets and field rewrites for a bounded selection, with a diff and the same approval rules.
  Tag changes preserve the reserved `marked` tag; rewrites merge into the current field map
  and compare the note's content hash so a later manual edit is not overwritten. Acceptance:
  the Inbox shows added/removed tags or a field-by-field diff; applying a tag batch
  normalizes and caps tags; applying a rewrite leaves FSRS state untouched; a note changed
  after proposal creation conflicts; undo restores the previous tags or fields while
  unchanged. While a saved note is open in the Notes editor, the assistant can read it on
  demand, including its real field names; unsaved changes produce a save-first warning, and
  the rewrite draft is confined to that note.

- **REQ-ASSIST-010 — Organization proposals** (ADR 0060). The assistant can propose new
  decks and note moves. It cannot delete or merge decks or notes. Acceptance: a proposed
  structure is a reviewable tree; no move happens before approval; a move warns that the
  destination deck's preset now governs the cards; a cycle or missing parent is rejected;
  undo moves notes back while the target is unchanged and removes a created deck only when
  it is empty.

- **REQ-ASSIST-011 — External assistant bridge** (ADR 0062). An external MCP client can
  read and propose through a local stdio bridge using a scoped, expiring, revocable token.
  The token may carry `read` and `propose`; it cannot approve, reject, undo, delete, change
  settings, or reach the database or filesystem. Acceptance: a `read` token cannot create a
  proposal; a `propose` token cannot approve; revocation is immediate; the app is the only
  approval surface; the bridge logs no token; the bridge fails closed when the desktop app
  is not running.

- **NFR-ASSIST-001 — No direct writes.** No assistant tool, built-in or external, may write
  directly. Approval is a human action and is audited. A change to this rule requires a new
  ADR superseding ADR 0059.

- **NFR-ASSIST-002 — Bounded and atomic.** Every operation has a hard batch/result cap,
  retry-safe idempotency where applicable, and all-or-nothing application per batch. A
  partial write is never reported as success.

- **NFR-ASSIST-003 — Local indexing and consented egress.** Embeddings and vectors are
  computed and stored locally and are never sent to a provider. Note content leaves the
  device only through a read/propose tool or context attachment covered by the
  per-provider consent and a visible receipt.

- **NFR-ASSIST-004 — Deterministic validation.** Proposal validation uses the existing
  server validators, is repeated at approval, and never overwrites a target that changed
  since the proposal was created; the conflict is reported to the learner.

Out of scope, permanently or until an explicit later decision:

- Incremental reading, article scheduling, extracts, and reading schedules. This is a
  card-only scheduling product; the SuperMemo distinction that matters here is that an
  article is not a note. ADR 0259 permits only the standalone ad hoc Documents panel
  (editable Markdown with no scheduling or review state); article scheduling, extracts,
  and reading schedules remain out of scope.
- Knowledge graphs, gap finders, autonomous study agents, AI-generated schedules, and any AI
  feature that bypasses the proposal/approval boundary or modifies the application code.
  The built-in assistant and the scoped external bridge are the only AI interfaces; both are
  limited to the read/propose tools of REQ-ASSIST-002…011. Direct writes, deletions,
  note-type/schema edits, scheduling/settings changes, code and filesystem access remain out
  of scope.
- Mobile applications.
- Anki `.apkg`/`.colpkg` import/export in v1.
- Server sync. Hosted multi-user accounts were added after v1 (slice 11); desktop local
  profiles (ADR 0118) keep separate libraries for different people on one machine. They
  are not server sync, are not shared with hosted accounts, and copying a profile folder
  is unsupported. Encryption at rest and password recovery are future work.

## 3. Core concepts

**Profile** — a desktop-local library: its own cards, decks, review history, statistics,
settings, media, and backups. Different people sharing one Windows account use different
profiles; nothing is shared at the data level. One profile is active per running app.
Switching restarts the app. A profile may have an optional password that locks the app
(not the files) on every start; deletion is password-gated and writes a final archive
outside the profile. Hosted accounts are separate and unchanged.

**Note** — the authored content: one value per field defined by its note type, plus its
deck and tags. Notes are divided by note types.

**Note type** — the content schema: field definitions and one or more templates, plus
per-type options. A note type presents a note's content through its templates.

**Template** — a presentation recipe inside a note type: which fields appear on the
question and answer, in what order and style, and the condition under which a card is
generated. Each template creates one card type.

**Card type** — the presentation shape a template creates (Forward, Reverse, Cloze,
Multiple Choice…). A card type is a definition, not a reviewable instance.

**Card** — one repetition unit produced from a note and a card type. It owns its
repetition data: `state`, `stability`, `difficulty`, `due`, `reps`, and `lapses` (owned by
`fsrs-full`), plus importance, retention override, flags, burial, and suspension. It renders
its content from the note's current field values through the template; content is not
copied into the card.

**Deck** — a content taxonomy bucket. A deck selects a scheduling preset and may carry a
retention override. Decks are not user folders in the filesystem sense; the library is a
database, not a directory tree.

**Tag** — a normalized, user-unique label; a note may have many. Tags use `::` for
hierarchy. Delimited text and every workbench tag input use a comma-separated list with
quoting for a tag that contains a comma or quote.

**REQ-CONTENT-001 — Hierarchical deck paths.** The new-deck input accepts
`Parent::Child::Leaf`; missing ancestors are created. Each deck row stores one segment in
`name` and links via `parent_id`, and the Decks tree renders the hierarchy. Drag-and-drop
moves are disabled by default and enabled only by the Decks ⋯ menu's “Organize decks”
toggle; dropping onto a deck nests it, dropping on an insertion line between sibling decks
reorders it, dropping on “Top level” moves it out, and self/descendant moves are rejected.
Deck labels are 120% size; top-level deck labels are bold. Acceptance:
`USMLE::Step1::Cardiology` creates three decks and a nested tree; a moved deck's derived
full path updates; a deck can be placed between two siblings.

**REQ-CONTENT-002 — Hierarchical tags.** Tag names use `::` for hierarchy, e.g.
`Medicine::Cardiology::Arrhythmias`. The full path is one normalized tag
(`lower(trim(name))`); there is no tag parent table. Delimited import splits a tags cell on
commas, quotes a tag that contains a comma or quote, and preserves `::` inside a tag.
Acceptance: `Medicine::Cardiology` round-trips as `medicine::cardiology` and remains one tag;
`cardio, "high yield, boards"` imports as two tags, the second containing a comma.

**REQ-CONTENT-003 — Notes always have a deck, with Default fallback.** Notes cannot live
at the tree's Top level; that level is grouping only. When no specific deck is selected, a
new note goes to the seeded Default deck. Acceptance: with “All decks” selected, creating
a note stores it in Default.

**REQ-CONTENT-004 — Local media in card fields.** The editor uploads PNG, JPEG, WebP, or
SVG images up to 10 MB, MP4 video up to 250 MB, and MP3, WAV, M4A, AAC, OGG, or FLAC audio
up to 80 MB from a file picker, clipboard paste, or drop, and inserts a stable `media:<uuid>`
Markdown reference. A diagram copied from a rendered explanation arrives as clipboard
HTML; the editor captures its inline SVG (or `data:` image), stores it as an SVG media
file, and inserts the same reference. SVG is rendered only as an image and never inlined
into a field. The reference renders an image, an inline video player, or an inline
audio player according to the stored type; video and audio never autoplay, and a
`[text](media:<uuid>)` link opens the same element in the floating viewer. Media is stored
in the companion media database, deduplicated per user by content hash, and served only to
its owner through an authenticated endpoint; the workbench renders it in the editor
preview, Review, Browse hover previews, Quick Search, and the Preview window. A **Media
Library** browser filters by type (All/Images/Audio/Video), usage, name, and tags; searches
names and tags as you type; sorts and pages a resizable-column list or a thumbnail grid
whose size is adjustable up to a profile maximum; shows created date, dimensions or
duration, size, usage, and tags; offers a hover preview (a video poster or an audio icon);
and opens an Info/Tags/Used-by details pane listing the notes/decks that use the item with
**Open note**. Video rows show a browser-generated first-frame poster; audio rows use the
kind icon. Media can be renamed from F2 or the row/tile menu after reviewing the notes that
use them; the display name changes without touching the UUID reference, stored blob path,
or backup manifest. Media tags are canonical labels shared per user, filterable with AND
semantics, editable in bulk, draggable from a selection, and renamable, mergeable, and
deletable across the library. The single-item tag editor suggests existing media tags from
the image name, alt/link and nearby note text, note tags, other images in the same notes, and
optionally semantically similar notes; chips stay advisory and are never applied without
Save tags. Settings → Assistant & automation exposes show/hide, maximum chips, semantic
matching, the semantic threshold/cap, and the context-note limit without changing the
precedence order. Used items cannot be deleted; unused items move to a Recycle
Bin individually, as a multi-selection, or in bulk for the current type/search/tag scope,
after an in-panel confirmation. The bin can restore a media item, delete one permanently
when no note uses it, or be emptied; in-use media is kept. Acceptance: an uploaded image,
video, or audio file previews immediately with the right player, survives a reload and a
paired backup and restore, is invisible to another user, appears under the correct
type/usage/name/tag filters with its duration, shows the notes that use it, can be renamed
without changing those references, keeps its tags through backup/restore, cannot be
deleted while a live note references it, and survives a Cancel in the delete confirmation.
Remote `https:` images remain supported. Other containers, transcoding, server thumbnails,
progressive streaming, waveforms, SVG, `.apkg` media, semantic media search,
colored/automatic tags, and media bytes in JSON/CSV export are out of scope.

**REQ-CONTENT-005 — Live-preview links in the field editor.** The note editor edits the
raw Markdown source but renders each complete inline link `[label](https://example.com)` as its label in
the card-link style (accent colour, underline) with the brackets and target hidden. The
label remains editable in place; emptying it removes the whole link; a per-field `<>`
toggle reveals the raw source. External links and `media:<uuid>` links both preview, and
Ctrl/Cmd+click on a rendered media link opens the floating viewer. Raw Markdown remains the
stored and exported value, and the field undo/redo model is unchanged. Fast Add keeps its
plain textareas in this scope. Acceptance: a link shows only its label; editing the label
leaves the target hidden; deleting the label removes the link; the `<>` toggle shows the
raw Markdown without changing the value; a media link opens its viewer on Ctrl/Cmd+click;
toolbar insertion and undo/redo still work; and a detached Notes pane keeps the behavior.

**REQ-CONTENT-006 — Content Recycle Bin.** Deleting a note or card moves it to a separate
Recycle Bin activity instead of removing it. The bin lists only user deletions, shows
All/Notes/Cards totals and note/card type, deck, card count, and deletion time, and supports
search and paging. Restoring a note returns the note and the cards deleted in the same
operation; a card deleted earlier stays in the bin. Restoring is blocked with a clear
reason when the deck was deleted, the card type was removed, or the parent note is still in
the bin. Permanent delete is confirmed, erases the content, FSRS cards, and the entire
review history in one transaction, and reports what it removed; Empty does the same for
every entry. System and automatic deletions never appear, there is no automatic expiry, and
cross-user ids never act or leak. Acceptance: delete → bin → restore round-trips for notes
and cards; a last-card note returns with its card; permanent delete removes the note,
definition, card, logs, session items, and presentations; blocked entries stay purgeable;
the confirmation warns about review history; and the full checks pass.

**REQ-CONTENT-007 — Capture shortcuts.** Fast Add and the note editor accept two authoring
shortcuts in the question/front field. `==answer==` and `==answer|hint==` become native
`{{cN::answer}}` / `{{cN::answer::hint}}` markers while typing; multiple pairs number in
order after existing deletions. A first top-level `::` splits `question::answer` into the
first two fields on paste or save, and a line containing only `::` does the same for a
multiline note. Existing cloze markers, code spans and fences, Markdown links, URLs, IPv6
literals, and escaped `\::`/`\==` markers are left alone; when both shortcuts appear, the
cloze sugar wins. A Basic note switches to Cloze only when a cloze type is available, the
answer is empty, and the type was not chosen by hand (Fast Add) or the note is new (editor);
the switch shows an Undo notice, while a saved note uses the existing type picker. If the
answer/second field is already filled, the shortcut stays literal and a notice explains
why. Two profile-local toggles in Settings → Study → Capture shortcuts turn each shortcut
off. Native markers and rendering are unchanged; no schema or API change. Acceptance: both
forms convert and render the hint; the type switch and Undo work; a pasted Q/A line fills
both fields; `::` inside code, links, and cloze markers is untouched; the toggles disable
each shortcut; and the existing cloze and Fast Add suites pass.

**Preset** — the FSRS-6 parameters, desired retention, learning/relearning steps, maximum
interval, fuzz, and daily limits. Presets are owned by `fsrs-full`.

**Review log** — an append-only record of a real review. Logs are the replay source of
truth for rescheduling and statistics.

**Revision simulation** — a synthetic forecast produced by `fsrs-exam-optimizer` from
tier counts, an FSRS preset, and an exam window. It is computed in memory, stored nowhere,
and never modifies cards, `due`, or review logs.

**Importance** — an app-owned ordering value expressed as three tiers: **a** (Vital, 9.0),
**b** (High-Yield, 5.0), and **c** (Testable, 2.0, the default). Labels and values are global
and editable, must stay ordered a > b > c, and are stored as integer tenths. Resolution is
explicit card tier > explicit note tier > c; there is no deck/subtree default tier, and the
Browser bulk menu sets note importance (all sibling cards inherit) or card importance
(selected cards override). It
orders and allocates cards within a session; it never changes FSRS memory state, due dates,
retention, intervals, daily limits, or review logs. A deck's branch importance (1–9.9,
default 5.0) composes with the card value only in a single-deck scope.

**Desired retention** — the FSRS target recall probability. It is the only retention term
stored or exposed; “forgetting index” is a legacy term. Precedence is card > temporary
session > persistent group > nearest subdeck > deck > preset, and a card-level value always
wins.

**Review stream** — the sessionless ordinary-review queue. It is recomputed from current
scheduler state each time it is opened and persists nothing; it is the Anki-style “review
what is due now” path.

**Session** — an explicit bounded block of repetitions over a scope (deck/subdeck, tag,
saved filter, explicit selection), with settings, an optional ahead mode, and a seed. Modes
are `normal` (a scoped block retained until Slice 15’s sets), `weighted`, and `filtered`.
Sessions are persisted with item-level kinds and statuses so they survive restarts and can
be audited. Ordinary review does not create one.

## 4. Note types (v1)

| Type | Fields | Cards generated |
|---|---|---|
| Basic | front, back, source | 1 |
| Basic + Reversed | front, back, source | 2 (forward, reverse) |
| Basic (optional reversed card) | front, back, source, add_reverse | 1, plus the reverse card while `add_reverse` holds text |
| Basic (type in the answer) | front, back, source | 1; Review shows a typed-answer input (ADR 0049) |
| Basic with user and AI note field | front, back, source, User Note, AI Note | 1; the two note fields follow the answer |
| Cloze | text with `{{c1::…}}` deletions and optional `{{c1::…::hint}}` hints, plus an optional `back_extra` shown below the revealed cloze, and source | 1 per cloze ordinal |
| Multiple Choice | front, choice_1…choice_12 (built-in six), correct, explanation, source | 1; choice_1 and choice_2 are required, up to 12 choices |
| Image Occlusion | occlusion (mask JSON), image, header, back_extra, comments, source | 1 per mask shape or grouped set; Hide All/Reveal All is 1 card (ADR 0108) |
| Uworld Qbank | front, stem_media, choice_1…choice_12, correct, explanation, explanation_media, user_notes, agent_notes, source, question_id | 1 Multiple Choice card; choices are discovered from the `choice_n` fields; the back shows the correct answer, explanation, notes, and Subject/System/Topic from UWorld tags |
| Uworld Tests | front, stem_media, choice_1…choice_12, correct, explanation, explanation_media, user_notes, agent_notes, source, question_id | 1 Multiple Choice card; the template lays out the question ID, question, media, choices, answer, explanation, notes, source, and question ID |

Every built-in back ends with the note's `source`, separated from the answer by a
blank line; the cloze and image-occlusion renderers append it after the generated
answer. Basic's `source` sits immediately after `back` (and `add_reverse` follows
it in Basic (optional reversed card)) so positional note-type conversion keeps
source aligned (ADR 0213).

Note types are managed in-app (ADR 0030): the Note Types panel's menu offers Clone,
Rename, Delete, and Restore, and a user can add a type by cloning an existing one, rename
it, delete it when no note uses it, restore a hidden or modified default, and set its LaTeX
header/footer and dvisvgm flag. Restoring a default clears the profile's name/option
overrides and hidden flag without touching customized copies; a name conflict uses
`<Name> (restored)`.

Fields are editable (ADR 0032): add, delete, rename, and reorder them, and set each
field's description, editing font and size, sort field, RTL, legacy HTML-editor, collapse,
and search-exclusion flags. Renames migrate note values and template references; deletions
remove both. Editing a built-in type copies it into the profile and moves the profile's
notes to the copy, so one user's changes never touch another's. Image Occlusion's
`occlusion` and `image` fields are structural and cannot be deleted; its mask document is
authored on the image canvas rather than as raw text (ADR 0108).

The editor carries a basic editing toolbar above the fields (ADR 0035) and previews the
card with Front and Back tabs (ADR 0113); the Back tab shows the card as Review does after
Show answer, and the preview applies the template CSS. The **Preview** button opens a
non-modal floating window with the card at real review size: it opens at 80% of the app
window, can be moved and resized within an 80% hard cap, scrolls the card face while the
tabs, review bar, and Close stay fixed, and remembers its position and size per profile
(ADR 0133).
Markdown formatting, safe HTML (underline, highlight/colour, alignment), lists, links,
remote image URLs (ADR 0058), and local PNG/JPEG/WebP images (ADR 0105) work. Uploaded
images are stored in the companion media database and referenced as `media:<uuid>`. Audio,
video, SVG, math, and a full WYSIWYG editor remain out of scope; inline links live-preview
in the field editor (ADR 0126). Fields are stored and exported as raw text. Image Occlusion
notes replace the field list with an image canvas: upload or
replace the image, draw rectangles, ellipses, and polygons, group shapes, choose the mode,
and fill Header, Back Extra, and Comments. Each shape or group becomes one card; Review
reveals the target mask (or all masks) on the answer.

Changing a note's type is supported (ADR 0047): fields map **positionally** (target field
*i* takes source field *i*), the editor keeps a per-type draft so switching away and back
restores typed values, and the conversion is applied on Save. A new note may switch between
every type. A saved note may change from any default type to Multiple Choice (with a warning
about the positional map), but not from Multiple Choice to a non-Multiple-Choice type; a
single-answer MC note may change to a multi-answer clone, but not the reverse. Image
Occlusion notes cannot change type in either direction (ADR 0108). Refused
directions return 422 and are disabled in the type picker. A target that generates no card,
or leaves a required/MC field invalid, is refused without changing the note. Note types are
also reachable by selecting the **Note types** activity and choosing **Open Note Types
panel** in its sidebar.

Card templates are editable (ADR 0033): add a card type by copying the selected template,
rename, remove (with confirmation; its cards are soft-deleted), reposition, edit the
front/back template text with field tokens, choose the field that must have text for the
card to exist, and mark a basic card type as typed-answer. Each template stores its own
CSS (ADR 0040), so one card type can be styled without changing the others. The app
supplies a default stylesheet for card content (ADR 0247); template CSS is applied after it
as overrides, and the Styling tab offers Customize and Reset.

Multiple Choice rules (ADRs 0046, 0050, and 0128):

- Choices are the fields named `choice_1` … `choice_12`, sorted numerically; the built-in
  ships `choice_1` … `choice_6`, and a clone may add the rest. At least two choices must be
  non-empty. `choice_1` and `choice_2` are required on the built-in. Empty choices are
  ignored. Choice text is unique case-insensitively; an `a.`/`a)`/`c)` prefix is stripped
  and must match the field number (`choice_5` expects `e)`).
- The stored `correct` field uses the letter for the field number (`choice_5` = `e`, up to
  `choice_12` = `l`).
- The built-in type accepts exactly one correct answer. A clone whose **Accepts multiple
  correct answers (Multiple Choice only)** setting is enabled accepts several; the setting is
  saved through the note-type options endpoint.
- `note_options` is a synchronized mirror with one row per non-empty choice field, so the
  presentation foreign keys and historical audit remain intact; sparse numbers are allowed.
- Field-based templates are template-driven: `{{choices}}` renders the choice list and
  `{{correct_answers}}` the correct display letters (`a)`, `b), d)`). They are virtual,
  computed at render time, and never stored. The label before the letters is ordinary
  template text, so it can be translated or removed; the built-in back reads
  `Correct answer(s): {{correct_answers}}` and then renders the optional `explanation`
  field below. The built-in template shows `{{front}}` and `{{choices}}` on the front and
  `{{front}}`, `{{choices}}`, the labelled answer, and `{{explanation}}` on the back. The
  built-in type has one optional `text` field named `explanation` after the choice fields.
- Review labels positions `a)`, `b)`, `c)`, … in display order. Correct options are assigned
  random display positions first and the distractors fill the rest; no option carried from
  the previous presentation keeps its old position.
- Selecting a choice is a visual reminder only; **Show answer** submits the selected option
  IDs and reveals the back. A card with one correct answer uses one radio group; a card
  with two or more correct answers uses checkboxes, independent of the note type's
  "accepts multiple correct answers" authoring setting. The back marks correct rows green
  and selected-wrong rows red and shows
  the correct letters. Multi-answer correctness is an exact set match. The learner then
  self-rates AGAIN/HARD/GOOD/EASY; correctness never picks a rating.
- A front template without `{{choices}}` is a self-graded free-recall card: the front shows
  only the question, Show answer reveals the template's label followed by the generated key
  rows (`a) text`), whose letters are assigned on the spot in authored order, and rating
  records no correctness.
- Previews use authored choice order; review uses the shuffled presentation order.
- The Cards window preserves the template's choice/correct marker, offers the generated
  tokens in its insert menu and a **Generated** chip row that inserts/removes them, and can
  restore the factory Multiple Choice template text.
  Choice/correct fields are structural and cannot be renamed out of the list or deleted.
- CSV uses one column per choice and a separate correct column (`(c)` or `(b)(c)`); export
  writes choice cells as `a) text` and import accepts `a)` or the legacy `a.` (ADR 0048,
  amended by ADR 0050).

## 5. Reviews and sessions

- **Review stream (REQ-SESS-010, REQ-SESS-011).** Opening Review with no active session
  shows the cards due now. The queue is recomputed on every load and nothing is persisted.
  A stream review is submitted with no session id, writes no session item, and claims the
  normal daily slot; statistics report it as `normal`. Multiple-choice presentations work
  without a session. `Study Now` from a deck scopes the stream to that deck’s subtree
  instead of creating a session.
- Typed-answer cards (`answer_mode: "typed"`) show a **Type the answer** input; Enter or
  Show answer reveals the back, compares case-insensitively and whitespace-insensitively,
  and still requires a manual rating. Cloze hints (`{{c1::text::hint}}`) show `[hint]` on the
  question and the text on the answer (ADR 0049); a non-empty Cloze Back Extra follows the
  revealed text on the answer (ADR 0106).
- A session is built by the app’s session queue from an arbitrary scope, not by
  `QueueService` alone. The actual review still flows through `ReviewService`.
- Ordering defaults to learning/relearning → review → new, with importance inside review and
  new; the category order and importance-first/due-first choice are configurable.
- **Composable sets (REQ-SESS-012, ADR 0045).** A bounded block is composed from
  independent axes: `scope`, optional deck `weights`, an optional `ahead` horizon/target,
  and an optional `target` count. The former `mode` enum is no longer an input. A set is
  ephemeral at start; named-set storage is deferred.
  - **Filtered** selects every matching card, not only due cards; new cards are included
    only when the request enables them, and its items bypass the daily allowance.
  - **Weighted** requires a positive target and allocates relative deck weights over due
    REVIEW cards; NEW cards are excluded and learning cards are shown outside the
    allocation. Filtered and weighted combine: the ratio resolves over the first-level deck
    branches present in the filtered universe, and the allocation reports its unallocated
    remainder.
  - **Ahead** is an axis on any due-driven set: future-due REVIEW cards within a
    calendar-day horizon, earliest due first, importance within the day.
- **Pause and resume (REQ-SESS-013, ADR 0045).** Starting a set pauses the running one
  instead of abandoning it; resuming pauses whichever set is running. Several sets may be
  paused with exactly one running. A filtered set no longer destroys the current set.
- **Reconciliation (REQ-SESS-014, ADR 0045).** On open and resume, each planned item is
  checked against current card state: missing/soft-deleted, suspended, or buried members
  drop; an ahead or filtered member drops when its card was reviewed after the set’s
  snapshot; a due-driven member drops when it is no longer due. A member that is due again
  — including a same-day learning repetition — stays pending, so a review performed outside
  the set is never repeated. A set with no pending item completes, and progress is shown as
  remaining rather than as an in-session reviewed count.
- Importance and randomization are session settings. Randomization modes are off,
  within-band shuffle, and an exploration quota; the default is
  within-band shuffle plus 10% exploration.
- Ahead and filtered reviews are real reviews and real logs. They are excluded from the
  normal daily allowances at the claim level and included in statistics and capacity with
  a kind breakdown.
- The ahead prompt is off by default; a warning is visible by default because early
  reviews can change future intervals.
- **One-step undo (REQ-SESS-015, ADR 0164).** The Card tab offers **Undo grade** for the
  learner's most recent review. The card returns to its exact pre-review scheduling state,
  the session item returns to pending (reopening a set that this review completed), a
  multiple-choice presentation becomes answerable again, an automatic leech side effect is
  reversed, and the review is removed from history, statistics, the optimizer, exports, and
  the daily allowance. Undo covers stream reviews and active or paused sets while no newer
  session exists; a superseded review, a manually ended set, a newer session, or a card
  changed since the review refuses.
- Standard flow: show prompt → reveal answer → choose a rating → persist card + log
  atomically.
- Keyboard-first controls; accessible focus management.
- Review history and scheduling previews are visible.
- Editing content never mutates FSRS memory state.
- Deleting a card removes only that card; deleting a note removes all its cards. Review
  history stays append-only except the one-step undo (REQ-SESS-015) and the user-confirmed
  Recycle Bin purge (REQ-CONTENT-006); v1 uses soft deletion for content.

## 6. Exam surface

The app exposes a single **Exam** activity with two windows:

- **Revision Simulator** — estimates exam-day recall and searches for a plan that meets
  recall targets. One global switch chooses between **My profile** (the real cards, decks,
  presets, and retention chain) and **Simulator defaults** (the shipped synthetic
  collection). Forward Planning covers the four strategies; Backward Planning covers
  lowest daily cap, latest start, catch-up, maximum new-card intake, and the start/workload
  tradeoff. Card Comparison shows sampled card timelines. Profile-mode backward planning is
  future-only, and catch-up means planned future misses (ADR 0225).
- **Revision Scheduler** — will turn a scenario into a dated study plan; its contract is
  still being designed and the window remains a placeholder.

The Simulator runs in a dedicated worker process and is read-only: it never writes cards,
`due`, review logs, presets, sessions, or plans. Its result is a forecast, never a study
plan. The archived 0.3.0 implementation is preserved at `archive/pre-reset-0.3.0` and
described by ADR 0215; it is history, not current behaviour.

## 7. Import and export

- **One surface.** The Transfer panel has **Import** and **Export** tabs. Import is
  file-first: the extension is a hint and the archive/container manifest is authoritative. A
  mismatch warns and requires confirmation; ambiguous or unsupported files stop before any
  write. One run imports one logical item; a split set is selected by its `part01` parent.
  The flow is File → Destination → Options → Field mapping with a compact preflight and a
  sticky action bar. Behavior settings are remembered; destination, tag text, and mapping are
  per run. Export is context-aware: a normal open defaults to Deck archive, a deck row opens
  Deck archive, and the Browser selection or Note Editor opens Notes table.
- **Tab/Pipe-delimited text** is the interchange (ADRs 0156 and 0160): one row per note, with
  an optional header row and one shared positional mapping. Regular column N feeds field N of
  the row's note type; six special columns are excluded from numbering: note type, deck, tags,
  GUID, importance, and retention. `#key:value` headers are hints. Fields use Tab or Pipe; tag
  lists always use commas, with quoting for a tag that contains a comma or quote. HTML is
  auto-detected with a toggle. Existing notes are Update, Preserve, or
  Duplicate; a supplied GUID is authoritative, and a duplicate-mode existing GUID is skipped.
  Importance accepts a tier letter, a configured label, or 1–3 (blank inherits), and retention
  accepts `90`, `90%`, or `0.90`. Missing decks are created;
  unknown note types and an empty first field are row errors. Import is one transaction with
  per-row savepoints; cancel or a fatal error rolls back every row.
- **Import reports** are one unified New / Updated / Skipped / Failed log with exact counts,
  up to 200 detail rows per group, and a downloadable full CSV log. **Show in Browser** opens
  the Browser on the group's note IDs; when the group exceeds 200 IDs, the first 200 open
  with a notice and the full log remains available. A cancelled delimited import reports that no
  changes were made and keeps the file and options ready to retry.
- **Collection archive (`.fsz`, ADR 0151).** One ZIP carries a manifest, one JSON table per
  user-owned section, and content-addressed media bytes. **Full collection** preserves notes,
  cards, FSRS state and due dates, review logs, note types, decks, tags, presets, settings,
  groups, sessions, importances, card actions, presentations, revision plans, assistant
  proposal history, referenced media, media tags, and media descriptions, including
  soft-deleted notes and cards. **Fresh copy** strips repetition data and resets presets,
  FSRS parameters, and settings to defaults while keeping notes, note types, decks, tags,
  media bytes, media tags, and descriptions; cards become new. Import supports restore into
  an empty library (full fidelity, internal IDs and media UUIDs preserved) or content-only
  merge (fresh cards, SHA-256 media dedupe and UUID remap). Merge accepts If newer / Always /
  Never update conditions and safe note-type copy-on-difference. Media inclusion and deck
  presets are optional at export. The archive is unencrypted and is not a substitute for the
  SQLite backup.
- **Deck archive (`.fszd`, ADR 0155).** The same section container scoped to a deck subtree,
  an exact deck, or an explicit note set. It carries the dependency closure, keeps ancestors
  and empty subdecks, and includes only active notes/cards/decks. Full mode keeps scheduling
  and review history; fresh mode strips repetition data and resets cards and presets.
  Auto/restore/merge import, media inclusion, progress/cancel, and media dedupe match `.fsz`.
- **UWorld container (`.fszc` v3, ADR 0157).** The manifest requires `qbank_id` and `year`,
  forbids `source_id`, and carries an embedded `note_type.json`; version 2 stays readable
  (its old priority resets to tier c) and version 1 is rejected. Import
  uses the embedded type by default with safe match-or-copy, or an existing Multiple Choice
  type. Every record requires a UUID `guid` and a non-empty `question_id`; import adds
  `qbank::<id>` and `year::<year>` tags. `deck_path` is an optional hint. The app exports
  version 3 from exactly one Multiple Choice type, including the embedded type, GUID,
  `question_id`, fields, tags, importance/retention, qbank/year, deck hint, and referenced
  media. Source fill and replace-source apply as before.
- **Notes table export.** Supports every scope and writes a visible header plus `#separator`,
  `#html`, `#tags`, `#guid`, `#importance`, `#retention`, `#note-type`, and `#deck` directives.
  Six optional special columns; a single note type uses real field names, mixed types use
  `Field 1`…`Field N` and force the note-type column. Tab is the default delimiter and Pipe
  is the alternative; tags use the comma codec. The table round-trips into the delimited
  importer.
- **Cards table export.** One row per active card with visible `Question` and `Answer`
  headers, tab delimiter, and HTML on; no metadata. It is presentation-only.
- **Shared export scope.** Collection archive covers the whole library; deck archive covers
  one deck or a deck with subdecks. Notes table, cards table, and UWorld containers accept
  collection, deck, deck + subdecks, search, Browser selection, saved search, and note GUID
  list scopes. UWorld export is offered only when the scope resolves to exactly one Multiple
  Choice note type. Export shows a live summary before saving and a result banner after
  saving, with the path, counts, Show in folder, and Export again. Filenames use a readable
  scope name and `YYYYMMDD`; the save dialog chooses the location.
- **Split sets.** `.fszc` and `.fszd` parts are `<base>.part01.<ext>`, `<base>.part02.<ext>`,
  and so on. Every part carries an in-archive `set` block; `part01` carries the full parts
  table and is written last. There is no sidecar JSON. The Browser selects the containing
  folder; the desktop selects `part01` and resolves siblings. Set import stages and validates
  every part, then imports once in one transaction; a failed part or cancel applies no set
  rows. Old sidecar sets are not supported. Whole-collection `.fsz` splitting is deferred.
- **Library JSON** (`fsrs-cards` v2) remains the structured, full-fidelity content document
  and an API-only contract for automation and the assistant record workflow. It carries note
  types and prefs, decks by path, notes with stable GUIDs, card definitions, scheduling
  state, priorities, groups, weight profiles, and retention overrides. It restores an empty
  library (preserving scheduling and review history) or merges content. Notes JSON
  (`fsrs-cards-notes` v1) is removed; old files are rejected with a clear message. The legacy
  `/v1/export/csv` route remains for automation during rollout, but the UI no longer offers
  the JSON/CSV blocks.
- Every note has a permanent GUID (UUID v7 for new notes), a master revision, and a canonical
  SHA-256 content hash over its fields, note type, and tags. Import matches a supplied GUID
  first and otherwise the normalized first field, so re-importing changed content updates
  the note instead of duplicating it; a stale base revision with different content is
  refused. This is the foundation for future master/student synchronization (ADR 0053).
- Delimited text and Library JSON carry `media:<uuid>` reference text like any other field text. Image
  bytes are not included there; `.fsz`, `.fszd`, and `.fszc` are the explicit
  media-inclusive formats. `.apkg` remains out of scope. Desktop backups include the paired
  media database.
- Session tags and session metadata are carried by a Library JSON restore so imported logs
  preserve daily-limit and statistics semantics.
- The SQLite schema is documented and directly readable by other applications.

## 8. Workbench

- Activity bar, contextual sidebar, a single-pane dock with explicit splits and detached
  panes, status bar, and `Ctrl/Cmd+K` command palette.
- **REQ-SHELL-001 — Activity bar toggles the primary sidebar.** Clicking an activity icon
  opens the contextual sidebar for that area or switches to it; clicking the already-active
  icon while the sidebar is open collapses it. Activity icons never open, focus, replace,
  or re-scope a middle pane. The active icon stays highlighted (and `aria-current`) while
  the sidebar is collapsed, with `aria-expanded="false"`; clicking it again only reopens the
  same sidebar. Every activity sidebar provides an explicit **Open <panel> panel** action
  for its companion pane (Decks: **Open Overview panel** in its `⋯` menu). Acceptance:
  closed → open; open A → click A collapses; open A → click B switches; the middle pane is
  unchanged by every icon click; the active icon remains selected while collapsed; the
  sidebar's explicit opener is the only activity-related action that changes the pane.
- **REQ-SHELL-002 — Resizable primary sidebar.** The sidebar can be resized by dragging its
  separator or with Arrow/Home/End keys, clamped to 160–600px (default 310px). At the
  160px minimum only the deck-name column fits; the table's count columns hide as the
  sidebar narrows — Learn first, then New, and finally Due — so deck names stay readable
  without truncating the hierarchy. The width persists in the versioned layout and is
  restored on reload; v1 layouts migrate to v2 with the default width, and v7 layouts
  migrate to v8 by raising a narrower stored width to the then-current minimum.
  Acceptance: drag changes the width; reload preserves it; out-of-range widths are
  rejected or clamped.
- **REQ-SHELL-003 — Decks activity and nested deck tree.** The activity bar includes a
  Decks entry; its primary-sidebar area lists decks and subdecks as a nested tree. Parent
  rows expand/collapse on click (Acrobat-bookmark style); leaves show without a disclosure
  control. Acceptance: parent/child decks render nested; collapsing hides descendants;
  deck changes refresh the tree; selecting the Decks activity does not open a dockview
  panel (its `⋯` menu's **Open Overview panel** does).
- **REQ-SHELL-004 — Header workspace controls and secondary sidebar.** Commands sits on
  the left of the header; the right side has six icon slots: notifications and help
  placeholders, Previous/Next pane, a primary-sidebar toggle, and a secondary-sidebar
  toggle. The secondary sidebar is a
  right-side auxiliary region, resizable from 200–600px (default 280px), with its open
  state and width persisted in the layout. Acceptance: both toggles work and reflect state;
  the secondary sidebar drags and restores after reload; v2 layouts migrate to v3.
- **REQ-SHELL-005 — Pinned decks section.** The Decks sidebar's first mandatory section
  is Pinned. Decks are pinned and unpinned explicitly from a deck row's right-click menu
  and are listed in pin order; the section is collapsed by default and expands/collapses
  from its header. Pins persist in the browser profile, and pins for deleted decks are
  removed. Pinned rows show the deck name with its full path as a tooltip and keep the
  table's counts and Overview scoping. Pin and unpin changes are undoable and redoable
  (session-local history) from the pinned row menu and from the Pinned section's ⋯ menu,
  so an accidental unpin is recoverable even when no pinned row remains.
  Acceptance: pinning a deck shows it in the section; expanding shows every pin;
  reload restores pins and the expanded state; unpinning or deleting a deck removes its
  row; Undo restores an accidental unpin and Redo removes it again.
- **REQ-SHELL-006 — Study Mode label.** The Decks sidebar header shows **SRS optimized**.
  FSRS due-based queues are the only scheduling mode; there is no Exam optimized session,
  attempt budget, live replan, or rollover. Exam planning lives in the separate Exam
  activity (section 6).
  Acceptance: the header shows SRS optimized and offers no session-mode switch.
- **REQ-SHELL-007 — Decks action list and resizable sections.** The Decks sidebar presents
  **All decks**, **Browser**, **Search**, and a disabled placeholder, followed by four
  vertically stacked sections: Pinned and Decks (mandatory), Tags and Today (configurable,
  on by default). **Search opens the compact Quick Search panel** (REQ-SHELL-009). Deck
  names and pinned names use the same 13px regular type as the action rows; the Decks
  section header carries no duplicate clickable title, only the New/Learn/Due labels. The
  Decks table begins with a virtual **All decks** row above the first real deck; it shows
  New/Learn/Due totals, opens the whole-collection Overview, is highlighted only while that
  scope is active, and has no deck drag, pin, or edit behavior. The action-list **All
  decks** button remains as the shortcut reachable while the section is collapsed. Each
  header has a rotating `>` disclosure and a hover-revealed menu icon: Pinned's ⋯ menu
  offers Undo/Redo for pin changes, and other sections keep a disabled placeholder. Every
  section header can be dragged to reorder the stack, with Alt+↑/↓ as the keyboard
  equivalent; the order persists in the browser profile independently of collapse and size
  state. Pinned rows carry the same New/Learn/Due header (plus the trailing pin column) and
  width-driven column hiding as the Decks table. Expanded
  sections share the sidebar height; draggable splitters between adjacent expanded sections
  resize only those two; a single expanded section fills the stack; collapsed sections show
  only their headers; each body scrolls independently. Today is capped at 40% (minimum
  20%) while another section is expanded, and Tags at 65% while Decks is expanded. Section
  states and sizes persist in the browser profile; organize decks mode hides Pinned and
  restores it afterward without changing its position.
  Acceptance: every section expands/collapses and can be dragged or moved with Alt+↑/↓;
  splitter drags and Arrow keys resize; reload restores order, states, and sizes; the stack
  never collapses below one open section; the All decks row sits above the first deck and
  resets the Overview to the whole collection.
- **REQ-SHELL-008 — Tags and Today rows.** The Tags section mirrors the Browser tag tree
  with rolled-up note counts. Clicking a tag opens a filtered Overview summary for the
  same Browser query (including descendant tags) with the normal summary, study, and
  heatmap widgets; its Add action opens the full editor with no deck preselected, and its
  Study Now starts a filtered session over
  that query with New cards included. The Today section mirrors the Browser's Today
  buckets and counts; clicking a row opens the same filtered Overview summary with a
  `Today: <bucket>` title and highlights the row, and its Study Now starts a filtered
  session over that query. The Today due buckets partition active (non-new,
  non-suspended, non-buried) cards by study day: All due is Due today plus Overdue,
  where Due today includes cards scheduled later today; Added, Edited, and Studied
  cover today and the previous study day. A row count can differ from the summary card
  total (Studied counts review logs). Deck,
  pinned, tag, and Today rows offer **Open in Browser** in a right-click context menu: the
  deck/pinned rows use `deck:<path>`, tags use `tag:<path>`, and Today rows use the bucket
  query. Deck rows use that context menu as their only row action surface (no per-row cog).
  Acceptance: a tag or Today row highlights and opens the filtered summary; Study Now
  reviews only matching cards; every row kind's Open in Browser opens the full Browser
  scoped to its deck, tag, or bucket query.
- **REQ-SHELL-009 — Quick Search panel.** The sidebar Search action opens or focuses one
  compact middle-pane panel with no Browser filter tree or pagination: a wide search box
  and 2 result rows by default (configurable 1–4), showing only the main/sort field and the
  back field. It searches as you type with the full Browser grammar. Click selects,
  Shift+click/Shift+Arrow selects a block, and Enter or right-click **Review** starts a
  filtered session over the selected cards; leaving it unfinished keeps it available in
  Session History, where it can be resumed. A semantic icon is enabled only when the retrieval
  status is available, searches semantic notes, and resolves their cards for Review; an
  incomplete index offers Index now. A result hovered for the configured delay (500 ms by
  default, 0 disables) shows a temporary front-card thumbnail over the result rows,
  right-aligned to the search box's right border and sized 300 px by default (200–400),
  disappearing when the hover leaves. These preferences live in the Settings
  panel's **Quick search tool** section and persist in the browser profile.
  Acceptance: Search opens/focuses the panel without the Browser tree; type-ahead results
  honor the row setting; select/block/Enter/right-click Review produce a filtered session;
  hover respects the delay/size/off setting; semantic availability and indexing are handled.
  Session History is the sessions list.
- Typed panel instances addressable by id; opening a panel whose type is already active
  focuses the existing instance rather than duplicating it. Panel config contains
  references, never note or card content.
- Layout survives reload and is versioned and validated.
- Desktop and web share the same React workbench; desktop-only APIs stay behind platform
  adapters.
- Visual language: dark-first, token-driven, VS Code-like density.

## 9. Storage and portability

- One library is a portable set: `library.sqlite` contains all content, scheduling,
  session, importance, group, weight, and planning data; `library.media.sqlite` contains
  image metadata, and `library.media/` contains the content-addressed image files. Copy
  all three together for a complete library; the main file alone still opens and shows
  image alt text.
- The main schema is a public interoperability contract: stable table/column names, a
  `library_meta` version row, UTC timestamps, and documented JSON payload versions. The
  companion media store has its own `media_meta.schema_version`.
- The same application code must be able to move to PostgreSQL for a hosted webapp
  without changing domain logic. On PostgreSQL the media store uses the main database (or
  a configured `MEDIA_DATABASE_URL`) and `pg_dump` covers it.
- WAL sidecar files must be checkpointed before copying a live library.
- The desktop app creates automatic and manual SQLite snapshots (including pre-migration,
  daily, and pre-restore) and restores them in-app with a rollback safety net. Each
  snapshot writes a paired media file with the same timestamp; retention and restore treat
  them as a pair. Hosted PostgreSQL deployments use operator `pg_dump`/`pg_restore`.
- **REQ-DATA-001 — External backup reminder.** The desktop app reminds the active profile
  to make a manual external copy of the library. The reminder is on by default at a weekly
  cadence; the cadence is Daily, Weekly, Monthly, or a custom interval of 1–30 days,
  1–4 weeks, or 1–12 months. An optional default parent folder, blank by default, lets a
  one-click backup create a new dated copy without overwriting an earlier one. Any
  successful portable export resets the reminder; internal snapshots, restores, and
  profile-deletion archives do not. “Later” snoozes by 20% of the interval, rounded to a
  whole day, minimum one day and capped at 30 days. The reminder never copies data by
  itself, only appears while the app is running, and is hidden on hosted PostgreSQL.

## 10. Success criteria for v1

A learner can author Basic, Basic+Reversed, Cloze, and Multiple Choice notes; set card
priorities and desired retention at the appropriate scopes; review with FSRS scheduling;
run normal, weighted, ahead, and filtered sessions over arbitrary scopes; import and export
Tab/Pipe-delimited text and JSON; forecast workload and compare retention choices without
changing the schedule; and open the same
library pair from another machine without the application.
