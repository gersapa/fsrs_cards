---
title: "Domain Model"
summary: "These five words are the vocabulary for the rest of the project. Use them exactly; do not use \"card type\" as a synonym for \"template\"."
status: "Active"
date: "2026-11-18"
---

# Domain Model

- **Status:** Architecture of record for terminology, entities, relationships, and
  invariants across content, sessions, scheduling, and presentation. Current
  slice state lives in `docs/tasks/slice-roadmap.md`. Group and session retention
  overrides are stored but not yet applied (initialization report G-002).
- **Date:** 2026-11-18

## Terminology

These five words are the vocabulary for the rest of the project. Use them exactly;
do not use "card type" as a synonym for "template".

- **Note** — the authored content: one value per field defined by its note type, plus
  its deck and tags. Notes are divided by note types.
- **Note type** — the content schema: field definitions and one or more templates,
  plus per-type options. A note type presents a note's content through its templates.
- **Template** — a presentation recipe inside a note type: which fields appear on the
  question and answer, in what order and style, and the condition under which a card is
  generated. Each template creates one **card type**.
- **Card type** — the presentation shape that a template creates (Forward, Reverse,
  Cloze, Multiple Choice…). A card type is a definition, not a reviewable instance.
- **Card** — one repetition unit produced from a note and a card type. It owns its
  repetition data — FSRS memory state, review history, importance override, retention
  override, flags, burial, suspension — and renders its content from the note's current
  field values through the template.

Consequences of these definitions:

- A note owns the field *values*; its note type owns the field *definitions*.
- Content is rendered on demand, not copied into the card: editing a note changes what
  every one of its cards displays and never touches repetition data.
- Several cards from one note share content sources but have independent repetition
  data.

**Document** — a standalone, user-scoped Markdown text kept in the library for the ad hoc
Documents panel (ADR 0259, ADR 0260, ADR 0261, ADR 0280). Its fields are `title`, Markdown
`body`, optional plain-text `context` and `source`, Markdown `summary` and `comments`,
an optional independent folder `folder_id`, and document-owned `tags` in `document_tags`
canonicalized with the
same rule as note tags but never stored in `tags` or `note_tags`. An empty title fills
once from the first visible body line and stays editable. A document is not a note and
not a card: it has no note type, templates, deck, card generation, or FSRS/review state,
and it never enters Review, Browse, search, retrieval, or import/export formats. Document
folders (`document_folders`) are a separate, manually built tree owned by the documents
module; they never share rows with `decks`. Its only lifecycle is create, edit/save,
move between folders, soft delete into the content Recycle Bin, restore, or permanent
purge. Scheduling, extracts, and reading sessions remain out of scope.
- A template decides whether a card exists (always, only while a field has text, or once
  per cloze ordinal); a note type's name never decides card generation.

## Entity ownership

| Area | Tables | Owner |
|---|---|---|
| Library | `library_meta` | app |
| Identity | `users` | app (local profile and hosted email/password accounts) |
| Content | `note_types`, `note_type_fields`, `card_templates` (templates, soft-deletable), `notes`, `note_options`, `card_definitions` (card bindings), `decks`, `tags`, `note_tags` | content module |
| Importance and retention | `card_importance`, `importance_labels`, `notes.importance`, `decks.branch_importance_tenths`, `groups`, `group_members`, `weight_profiles`, `weight_profile_decks` | content module |
| Scheduling | `presets`, `cards`, `review_logs`, `user_settings`, `user_day_counters` (optional; log counting is the primary claim path) | fsrs-full contract; app persists |
| Sessions | `review_sessions`, `review_session_items` | reviews/session module |
| Presentation | `card_presentations`, `card_presentation_options` | content/reviews |
| Media (companion) | `media_files`, `media_meta` in `library.media.sqlite`; image bytes under `library.media/` | media module |

Every user-owned row carries `user_id`. The local profile is a real `users` row so the
future hosted webapp does not need a schema fork.

## Content

**NoteType** — stable ID, name (`basic`, `basic_reversed`, `basic_optional_reversed`,
`basic_type_in_answer`, `cloze`, `multiple_choice`, `image_occlusion`, `uworld_qbank`), a
field schema, one or more templates, and per-type options (LaTeX header/footer, dvisvgm, the Multiple Choice
`allows_multiple_correct` flag, and `quick_add` for the Fast Add selector). Built-in
types are shared code-seeded rows; per-user renames, options, hidden flag, multi-answer
and quick-add overrides live in `note_type_user_prefs`, and custom types are owned by
one profile (ADR 0030, ADR 0082). The shared Basic and Cloze types are marked for Fast
Add by default. Editing a
built-in's fields copies it into the profile and moves that profile's notes to the copy
(ADR 0032). Restoring a built-in clears that profile's `note_type_user_prefs` row (name,
LaTeX, multi-answer, quick-add, and hidden), bringing the shared default back visible; a
materialized copy and its notes stay in place, and a name conflict is avoided with
`<Name> (restored)`. Multiple Choice uses `front`, `choice_1`…`choice_12`
(named choices; at least two non-empty, the built-in defaults to six), and `correct`
(ADR 0046, ADR 0128). The built-in ships `choice_1`…`choice_6`, `correct`, and `explanation`;
a clone may add `choice_7`…`choice_12`. Choices are discovered from the field names and
`correct` letters map by number (`choice_5` = e). The four basic types require `front` but
treat
`back` as optional, so a question can be captured before its answer exists (ADR 0074);
validation follows the field flags on every create, edit, import, conversion, and
proposal path. The `uworld_qbank` built-in is a 21-field Multiple Choice type for UWorld
question banks; its back reads Subject, System, and Topic from the `uworld::subject`,
`uworld::system`, and `uworld::topic` tags through the `{{tag:…}}` filter.

**Portable note type definition** — a note type can be exported as an ID-free definition
carrying its name, every field and its metadata, every template and render document
(including CSS, gating, typed-answer, Cloze/Image Occlusion bindings, and Multiple Choice
markers), the sort field, LaTeX options, `allows_multiple_correct`, and `quick_add`.
Import validates that every template reference names a field in the definition and always
creates a profile-owned custom type; it never binds to a built-in or reuses the source key.
A legacy option-row Multiple Choice type travels without its per-note option rows.

**NoteTypeField** — ordinal, name, type (`text`, `options`), required flag, and the
editable metadata: description, editing font name and size, the legacy HTML-editor flag,
RTL, collapse, and exclude from search. Field values are raw Markdown text rendered with a
sanitized safe-HTML subset (ADR 0058); the safe subset includes the closed five-highlight
vocabulary (`hl-red`, `hl-orange`, `hl-yellow`, `hl-green`, `hl-blue`), and right-clicking
selected rendered text in Review or a document preview can wrap or unwrap inline formatting
in place (ADR 0265), including `<sup>`/`<sub>` (ADR 0271) and replacing the selection with
a study symbol. The HTML-editor flag is retained for compatibility
and does not change rendering. One field per note type is the browser sort field
(`note_types.sort_field_ordinal`). Fields are edited through the Fields window; renaming
or deleting one migrates note field values and template render strings (ADR 0032).

**Template** (table `card_templates`) — template ID, name, an ordinal, and a render
specification. Cloze templates name their rendered field in `render.field`. Templates are
editable (ADR 0033): adding one creates its card type's cards for eligible notes, removing
one soft-deletes those cards and the template row, and renaming or reordering moves no
cards. Tokens must name real fields; field-based Multiple Choice templates may also use the
generated `{{choices}}`/`{{correct_answers}}` tokens described below, and the front template
must not be empty. Templates also accept Anki's special fields (`{{FrontSide}}`,
`{{Tags}}`, `{{Type}}`, `{{Deck}}`, `{{Subdeck}}`, `{{Card}}`, `{{CardFlag}}`,
`{{CardID}}`), conditional sections (`{{#Field}}`/`{{^Field}}`, nested), and the
`text:`, `hint:`, `type:` (`nc`/`ci`), `furigana:`, `kana:`, `kanji:`, and `tag:` filters
(ADR 0135); `{{FrontSide}}` is back-only and renders the evaluated front. Unknown tokens
render empty and are rejected when a template is saved. Each template creates one card
type. The render spec is keyed by `kind`
(`basic`, `cloze`, `multiple_choice`, `image_occlusion`); an optional `requires_field` makes the card type
conditional (the reverse card type of Basic (optional reversed card) requires
`add_reverse`), front conditionals gate generation the same way, `answer_mode: "typed"`
marks a typed-answer card type unless the template uses `{{type:…}}`, and a cloze
template's `extra_field` names the field appended below the revealed cloze on the answer
(the built-in Cloze's `back_extra`, ADR 0106). The stock built-ins append the note's
`source` after a blank line following the answer; the cloze and image-occlusion
renderers append it after the generated back (ADR 0213). An Image Occlusion template names its mask
document (`field`), image (`image_field`), header (`header_field`), and answer extra
(`extra_field`) and emits one card per mask group; text and arrow shapes are annotations
that never generate cards (ADR 0108). A field-based
Multiple Choice template names its correct field in `render.correct_field`; its choices are
the `choice_1`…`choice_12` fields, sorted numerically (ADR 0046, ADR 0128). The legacy
`render.choice_fields` list is informational. A template without a `correct_field` keeps the
legacy `note_options` authoring path. Field-based Multiple Choice templates may
also use two virtual tokens (ADR 0050): `{{choices}}` renders the choice list and
`{{correct_answers}}` renders the correct display letters (`a)`, `b), d)`). They are
computed at render time from the note's fields, never stored, and rejected on other types.
The label that introduces the letters is ordinary template text (the built-in back reads
`Correct answer(s): {{correct_answers}}`), so authors may translate or remove it. The
built-in type also carries an optional `explanation` field after `correct`, rendered below
the answer line. A front without `{{choices}}` renders the card in self-graded free-recall
mode; the template's label stays, and the generated key rows (`a) text`) follow on the next
line. Card generation reads the templates, not the
note-type key, so cloned and custom types behave identically (ADR 0030). During review,
`SessionCardContentOut.multiple_correct_answers` tells the client whether the served card
has one correct answer (radio group) or several (checkboxes); it is computed per card,
while `allows_multiple_correct` remains the type-level authoring permission.

**Note** — `note_type_id`, a stable `guid` (unique per user, UUID v7 for new notes; the identity
imports match before falling back to the first field), a canonical SHA-256 `content_hash` and
master `revision` (incremented only when the hash changes), `fields` JSON validated against the
note type (carrying a `schema_version`), `deck_id`, soft-delete timestamp, a
`deleted_reason` (`user`/`template`/`system`/`undo`), a `deletion_batch_id` shared with the
cards deleted in the same operation, timestamps. Only `user` deletions appear in the Recycle
Bin. Notes never store FSRS state. Deck moves, importance, retention, and scheduling do not
change the revision. See ADR 0053 and `synchronization.md`.

**NoteOption** — a multiple-choice option: `option_id`, `user_id`, `note_id`, immutable
authoring `position`, `text`, `is_correct`, soft-delete timestamp. Options are normalized
so presentations can reference stable IDs. For field-based Multiple Choice (ADR 0046) this
table is a synchronized mirror with one row per choice slot (`position = slot - 1`); a
refilled slot revives its row and unchanged rows are not rewritten, so historical
presentations stay valid. Legacy custom Multiple Choice types still author 2–8 options
directly.

**Card** — one repetition unit, stored as two linked rows:

- `card_definitions` (this section's entity in the schema) binds `note_id`,
  `template_id`, `ordinal`, and `fsrs_card_id`, with a soft-delete timestamp,
  `deleted_reason`, and `deletion_batch_id`. This is the content binding that makes the
  card an instance of a card type.
- `cards` (see Scheduling) owns the repetition data: FSRS state, stability, difficulty,
  due, reps, lapses, retention override, and version.
- Importance overrides, flags, burial, and suspension live in their own app-owned tables
  keyed by the card ID; an absent importance row inherits the note tier, else `c`.

The card renders its content from the note's current fields through the template; the
content is not stored on the card.

**Deck** — hierarchical content taxonomy. A deck selects a preset and may carry a
retention override and a branch importance in integer tenths 10–99 (1.0–9.9, default 50,
neutral)
used for single-deck ordering. Decks are not scheduling buckets. `parent_id` links the hierarchy and
`name` stores one segment; `position` orders siblings. Decks are the only note containers;
the tree's Top level is grouping only and cannot hold cards. The app seeds a Default deck
and uses it for a new note when no specific deck is selected. The new-deck input resolves
`Parent::Child` paths into rows and creates missing ancestors. Do not store `::` in
`decks.name`. Moving or reordering a deck updates `parent_id`/`position` only; its segment
name and descendants are unchanged, the derived full path changes, and self/descendant
moves are rejected.

**Tag** — normalized (`lower(trim(name))`), unique per user; `note_tags` is the join. Tags
use `::` for hierarchy (e.g. `medicine::cardiology::arrhythmias`); the full path is stored
as one tag and there is no tag parent table. A tag may be up to 512 characters; a note may
carry at most 1,000 tags totaling 64 KiB. Anki also stores one space-separated tag string
with `::` hierarchy and has no fixed length or count limit, but spaces separate tags there;
prefer `::` and avoid spaces in a tag.

In delimited text and in every workbench tag input, tags are a comma-separated list
(ADR 0160). A tag that contains a comma, double quote, or line break is written in double
quotes with internal quotes doubled (`cardio, "high yield, boards"`). Commas are therefore
valid inside a stored tag; `::` nesting is literal and never interpreted by the list codec.

**Media** — an image (PNG/JPEG/WebP/SVG), an MP4 video, or an audio file (MP3/WAV/M4A/AAC/
OGG/FLAC) with metadata in the companion `library.media.sqlite` and bytes in the
content-addressed `library.media/` folder: `media_id`, owner, SHA-256, canonical MIME type,
original name, storage name, byte size, dimensions (images and video; NULL for audio),
duration (video and audio; best-effort and nullable), and creation time. Notes reference it
from field text as `media:<uuid>`; the reference is content and participates in the note's
canonical hash, while the bytes do not. An embed (`![alt](media:<uuid>)`) renders according
to the stored kind; a link (`[text](media:<uuid>)`) opens the floating viewer. SVG is an
opaque image rendered only through `<img>`, never as inline field HTML (ADR 0240).
Identical bytes are stored once per user. Media is library-local and user-scoped, and a row is
hard-deleted only when no live note references it (ADR 0105, ADR 0129). The Media Library
browser filters and sorts by a derived `kind` (`image`/`audio`/`video`/`other`) and by
usage, and lists the notes that reference an item; `kind` is computed from the MIME type and
is never stored (ADR 0110).

## Importance and retention

**ImportanceTier** — the app-owned ordering value, expressed as tier `a` (storage 1),
`b` (2), or `c` (3, the default fallback). The tier names the learner's judgment; the
numeric value and label come from the global `importance_labels` rows. Importance orders
and allocates cards only; it never changes FSRS state, due dates, retention, intervals,
daily limits, or review logs.

**ImportanceLabel** — one row per `(user_id, tier)` with a label (up to 40 characters) and
a value in integer tenths 1–99. The three rows are global for the collection and editable;
defaults are Vital 9.0, High-Yield 5.0, and Testable 2.0, and values must stay ordered
a > b > c. Changing a value reorders queues but needs no browser reindex because the
projection stores tiers, not values.

**Card importance resolution** — explicit card tier > explicit note tier > `c`.
`card_importance` stores only explicit overrides and `notes.importance` is nullable; an
absent row inherits, and a card override survives a note-tier change. The browser records
the source (`card`/`note`/`default`).

**Branch importance** — `decks.branch_importance_tenths` (integer tenths 10–99, i.e.
1.0–9.9, default 50,
renamed from `priority_weight`). In a single-deck scope the effective weight is
`resolved value × branch / 50`; in a multi-deck or filtered scope it is the resolved card
value alone. Percentile is computed per active scope and is not stored.

## Card actions

**CardFlag** — `(user_id, card_id)` key with an integer 1–7. Flags are presentation and
search metadata; they never affect scheduling. Clearing a flag deletes the row.

**CardBurial** — `(user_id, card_id)` key with `buried_at` and `until_day` (ISO study day).
A buried card is excluded from normal, weighted, and ahead queues while the user's current
study day is earlier than `until_day`; the row expires by comparison and needs no sweep.
Burying a note buries every active card of that note.

**Card reset / reschedule** — these write the FSRS card (NEW state or a new `due`) through
the card repository with its version as a compare-and-set guard. Review logs are never
rewritten. Reschedule applies only to cards that have entered learning and sets an absolute
study day from today; it classifies each card against its own due day as postponed (later),
advanced (earlier), or unchanged. Postponed and advanced moves append a
`card_schedule_changes` row; only postponed increments the Browser's Pos counter. The FSRS
memory state is never touched. The per-card relative delay ("mercy") is deferred.

**Note suspension / mark** — note suspension applies `card_suspensions` to every active card
of the note; marking toggles the reserved `marked` tag.

**Note editor card options** — the note editor's importance and Retention controls apply to
every active card generated by the note: the note tier is the default for all sibling
cards, a card override can differ, and retention is each card's `retention_override`
(80–97% or inherit). There is no note-level retention row in the precedence chain;
`NoteOut.retention_mixed` reports when saved cards disagree.

**Deck retention override** — `decks.retention_override` (nullable). Resolution is card >
temporary session > persistent group > nearest subdeck > deck > preset. A card-level
value always wins.

**Group** — a dynamic saved filter or a snapshot selection. It carries a retention
override and scope membership; it has no importance in v1. Snapshot membership lives in
`group_members` and is immutable until refreshed. Dynamic membership is computed from the
versioned filter grammar.

**WeightProfile** — a named, reusable set of deck/subdeck allocation weights for weighted
review. Weights are integer tenths (0–1000), corresponding to the 0–100 one-decimal UI.

## Sessions

**ReviewSession** — `mode` (`normal`/`weighted`/`filtered`/`optimizer`), `allow_ahead`,
versioned scope and settings JSON, seed, target count, coverage, `queue_as_of`, status
(`active`/`paused`/`ended`/`abandoned`), `ended_reason`, timestamps. One active session per
user.

**ReviewSessionItem** — one card in a session: `source_kind`
(`normal`/`weighted`/`ahead`/`filtered`/`optimizer`), `status`
(`planned`/`reviewed`/`skipped`), nullable `log_id` (unique when present), `card_id`,
`ordinal`, `original_due`, `study_day`. This is the join point for daily-limit exclusion,
resumability, and statistics breakdowns.

Starting a filtered session pauses the current session; already-reviewed items remain
saved. Restore after an app restart recomputes the remaining queue from the stored scope,
seed, and `queue_as_of`.

## Scheduling

**Preset** — 21 FSRS-6 weights, desired retention, learning/relearning steps, maximum
interval, fuzz, daily new/review limits, version. Owned by `fsrs-full` semantics.

**Card** — `fsrs_core.domain.Card`: state, step, stability, difficulty, due, last_review,
reps, lapses, retention override, version, preset. The only place memory state is stored.
The internal `review_undo_snapshots` row keeps a pre-review `due`/`last_review` copy for
undo only; it is never read by scheduling and is removed with the review.

**ReviewLog** — append-only, exactly the `fsrs_core.domain.ReviewLog` fields: rating,
review time, stored study day, timezone/day-start snapshot, elapsed days, retention
source, before/after state, intervals, duration, sequence. `sequence` is the app-allocated
per-card append order and stays unique across a reset; it is not the FSRS `reps` counter,
which the reset zeroes (ADR 0180). The user-triggered one-step
undo (ADR 0164) is the only non-administrative removal.

**UserSettings** — IANA timezone, day-start hour, default preset, version.

**UserDayCounter** — atomic new/review slot claims keyed by the stored `study_day`.

## Presentation (multiple choice and future modes)

**CardPresentation** — one serving of a card: `presentation_id`, `user_id`, `card_id`,
optional `review_log_id` (pre-generated for idempotency), `created_at`, `served_at`,
`answered_at`, legacy `selected_option_id`, `is_correct`. The chosen set is stored on the
snapshot rows and exposed as `selected_option_ids`.

**CardPresentationOption** — `presentation_id`, `option_id`, `display_position`, `text`,
`is_correct`, `selected`; unique `(presentation_id, option_id)` and
`(presentation_id, display_position)`; check `display_position BETWEEN 0 AND 7`.

The presentation model is review metadata, not scheduling state. It lets the server
guarantee the reshuffle rule against the previous completed presentation. Correct options
are assigned random display positions first; the client labels positions `a)`, `b)`, `c)`, …
in display order. A single-answer presentation stores one selected option; a multi-answer
clone stores the exact set and is correct only on an exact match (ADR 0046). The served card
content also carries rendered template segments (`text`, `choices`, `correct_answers`,
`hint`, `type`, `user_note`, `ai_note`) so the client places the virtual token blocks in the
template order (ADR 0050). `user_note` and `ai_note` mark runs from fields named like a user
note or an AI note; the role is inferred from the field name at render time and is never
stored, so renaming the field removes the treatment.

## Relationships and lifecycles

```text
NoteType ─► Note ─────────────► Card (card_definitions) ─► FSRS Card ─► ReviewLog
    │                              ▲
    └──────► Template ─► Card type ┘
```

- Creating a note creates all cards its templates generate in one transaction.
- Editing note fields never touches FSRS state. Changing the note type maps fields
  positionally, rebinds each matched card to the target template while keeping its FSRS
  state and review history, and creates fresh cards only for target templates with no
  match (ADR 0218); unmatched old bindings are soft-deleted. A binding that was dropped
  earlier and matches again — a converted-back note type, or a template whose conditional
  starts generating its card again — is reactivated with the same card state. Bindings the
  learner deleted (`user`/`undo`) are never reactivated; they wait in the Recycle Bin. The editor
  stages the change locally and applies it on Save (ADR 0047); saved MC notes may only
  move within the MC family and never from multi- to single-answer.
- A review writes exactly one card update and one log in one UnitOfWork.
- An advisory exam plan is an immutable snapshot that references cards by ID and study day
  only; it never references a review log row or mutates scheduling state.

## Invariants

1. A card belongs to exactly one note and one card type (created by one template);
   `fsrs_card_id` is unique per user.
2. No module stores stability, difficulty, due, reps, lapses, or FSRS version outside
   `cards`. The one exception is the internal pre-review `due`/`last_review` copy in
   `review_undo_snapshots`, which only restores an undone review and is never read by
   scheduling (ADR 0164).
3. Review logs are append-only; corrections are new rows. There are two exceptions: the
   user-confirmed **Delete permanently** action in the content Recycle Bin, which erases the
   selected content's history in one transaction (ADR 0152), and the reviewer's one-step
   undo, which removes only the card's latest review — the highest per-card `sequence`,
   never a clock-order guess — after restoring its pre-review state (ADR 0164).
4. Notes and cards are separate; deleting a card never deletes the note's content. When it
   is the note's last active card, the empty note moves to the same Recycle Bin batch.
5. Deleting a note removes every card generated from it.
6. Normal v1 deletion is soft deletion for notes and card bindings; the card leaves queues,
   reviews, search, and statistics. Permanent purge is available only through the content
   Recycle Bin, never automatically, and removes content, FSRS cards, and review history.
7. Every user-owned query filters by `user_id`.
8. Flexible JSON carries a `schema_version` when it can evolve.
9. Presentation rows never influence FSRS state.
10. Plans never write cards or review logs.
11. Field-based Multiple Choice authors choices as note fields; the `note_options` mirror
    keeps one row per slot, and only presentation order changes. `{{choices}}` and
    `{{correct_answers}}` are virtual render-time tokens, never stored fields; the answer
    label is template text, and the optional `explanation` field is ordinary note content.
    A front without `{{choices}}` is a self-graded free-recall card (ADR 0050).
12. Multiple Choice choices are the `choice_1`…`choice_12` fields, sorted numerically; at
    least two must be non-empty and the absolute cap is 12. `correct` uses numeric-slot
    letters (`a`–`l`); the built-in ships six choice fields. The default type accepts one
    correct answer; a clone may accept several and then requires an exact set match in
    review.
13. Card importance never changes FSRS state, due dates, intervals, retention, or daily
    limits. Tier values stay ordered a > b > c and branch importance stays on the same
    10–99 tenths scale.
14. Desired retention is the only retention field; no forgetting-index column exists.
15. Card-level desired retention always wins; the app resolves the full chain to one
    scalar before calling `ReviewService`. Only the card and nearest subdeck/deck
    overrides are applied today; session and group overrides are stored but pending
    (initialization report G-002).
16. One active review session per user. Session items carry item-level source kind and
    status; a pending item without a log is harmless.
17. Ahead/filtered logs are excluded from normal daily allowances at the claim level, but
    remain real logs for replay, statistics, and capacity.
18. Randomization changes order only; it never changes the selected set.
19. Exam planning is read-only. The Revision Simulator reads the profile's cards, decks,
    presets, and retention chain (or a synthetic collection) and never writes cards, `due`,
    review logs, presets, sessions, or plans (ADR 0225). The Revision Scheduler is a
    placeholder with no backend (ADR 0223).
20. Weighted-review weights are integer tenths; allocation never exceeds per-preset due
    allowances and redistributes only after deck/preset caps.
21. Shared built-in note types never change per profile: the first field edit copies the
    type into the profile, moves that profile's notes and card bindings to the copy, and
    hides the shared row. Field renames and deletions always migrate note values and
    template references in the same transaction.
22. Media are per-user, SHA-256-deduplicated rows in the companion store, referenced from
    field text only as `media:<uuid>`. A media row is hard-deleted only when no live note
    references it; media and the content Recycle Bin are the v1 hard-delete exceptions, and
    soft-deleted notes do not protect media. Media bytes never participate in
    `content_hash`; the `media:` reference text does. A bulk delete removes only the unused
    selection or the unused rows matching a type/name scope; it never cascades from a
    reference edit or a note deletion.
