# FSRS Cards — Product Brief

- **Status:** Canonical requirements for v1. All v1 slices (0–9), desktop packaging (10),
  hosted identity (11), and library safety (12) are implemented, including PostgreSQL, a
  Windows installer, hosted email/password accounts, import-to-review polish, and desktop
  backups/restore.
- **Date:** 2026-10-31
- **Revision:** 2026-11-01 — the built-in study assistant is admitted to scope as the
  single AI feature (ADR 0037); standalone AI agents, knowledge graphs, and gap finders
  remain out of scope.
- **Revision:** 2026-11-02 — the assistant gains an opt-in, read-only view of the
  learner's notes and cards (REQ-ASSIST-002, ADR 0042). Assistant writes, assistant code
  changes, and AI-generated cards remain out of scope until an explicit later revision.

## 1. Product

FSRS Cards is a local-first, card-only spaced-repetition application for one learner per
library. Hosted mode supports multiple accounts over PostgreSQL. It keeps Anki's separation
between authored notes and scheduled cards, uses `fsrs-core` as the authoritative memory
scheduler, and uses `exam_revision` to plan reviews toward a fixed date such as an exam.

The desktop application is a VS Code-like workbench: activity bar, contextual sidebar,
a single-pane dock with splits and detached panes, and a command palette. The same React
workbench must be able to ship as a webapp later.

## 2. Scope

In scope:

- Notes and cards, multiple built-in note types, decks, tags, scheduling presets.
- Standard reviews with FSRS ratings, previews, and review history.
- Multiple-choice reviews with reshuffled option positions.
- Exam-date planning with replanning and capacity/forecast reporting.
- Import/export: CSV/TSV, Notes JSON, and Library JSON import; CSV/TSV and native JSON export.
- One portable SQLite library file per collection.
- **REQ-ASSIST-001 — Built-in study assistant** (ADR 0037). An optional chat in the
  secondary sidebar helps the learner reason about FSRS scheduling, study plans, and app
  use, and — only when the learner explicitly enables the library-read scope — look up
  the learner's own notes and cards. The user supplies their own provider key (Anthropic,
  OpenAI, or DeepSeek); the workbench calls the provider directly from the webview, and
  keys and conversations stay in that browser profile. The assistant never modifies the
  library. It may use the selected provider's server-side web search when the model
  decides a search is needed; the browser sends that request directly to the provider and
  the app stores no search index. Acceptance: chat, conversation history (create, pin, rename, delete), settings
  (per-provider key, default model, and a panel-only text size), and the app's own zoom
  remain independent; with the library-read scope off, nothing requires a backend call,
  no note, card, review, or plan data is transmitted, and the capability adds nothing to
  the API contract; with the scope on, read tools use the existing authenticated API under
  the learner's own identity, library content sent to the provider is disclosed and
  consented to, and no API, schema, or migration change is introduced.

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
  editing of notes and cards is a later, explicitly scoped slice.

Out of scope, permanently or until an explicit later decision:

- Incremental reading, articles, extracts, and reading schedules. This is a card-only
  product; the SuperMemo distinction that matters here is that an article is not a note.
- Knowledge graphs, gap finders, autonomous study agents, AI-generated cards or schedules,
  and any AI feature that modifies the library or the application code. The built-in study
  assistant in scope above is the only AI capability; it is a browser-local chat using a
  user-supplied key. Assistant library access is limited to the read tools of
  REQ-ASSIST-002; assistant writes, app-code edits, and filesystem access remain out of
  scope until a later revision.
- Mobile applications.
- Anki `.apkg`/`.colpkg` import/export in v1.
- Server sync. Hosted multi-user accounts were added after v1 (slice 11); the desktop
  remains a single local profile.

## 3. Core concepts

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
`fsrs-core`), plus priority, retention override, flags, burial, and suspension. It renders
its content from the note's current field values through the template; content is not
copied into the card.

**Deck** — a content taxonomy bucket. A deck selects a scheduling preset and may carry a
retention override. Decks are not user folders in the filesystem sense; the library is
one file.

**Tag** — a normalized, user-unique label; a note may have many. Tags use `::` for
hierarchy.

**REQ-CONTENT-001 — Hierarchical deck paths.** The new-deck input accepts
`Parent::Child::Leaf`; missing ancestors are created. Each deck row stores one segment in
`name` and links via `parent_id`, and the Decks tree renders the hierarchy. Drag-and-drop
moves are disabled by default and enabled only by the Decks ⋯ menu's “Organize deck”
toggle; dropping onto a deck nests it, dropping on an insertion line between sibling decks
reorders it, dropping on “Top level” moves it out, and self/descendant moves are rejected.
Deck labels are 120% size; top-level deck labels are bold. Acceptance:
`USMLE::Step1::Cardiology` creates three decks and a nested tree; a moved deck's derived
full path updates; a deck can be placed between two siblings.

**REQ-CONTENT-002 — Hierarchical tags.** Tag names use `::` for hierarchy, e.g.
`Medicine::Cardiology::Arrhythmias`. The full path is one normalized tag
(`lower(trim(name))`); there is no tag parent table. CSV import splits a tags cell on `;`
and preserves `::` inside a tag. Acceptance: `Medicine::Cardiology` round-trips as
`medicine::cardiology` and remains one tag.

**REQ-CONTENT-003 — Notes always have a deck, with Default fallback.** Notes cannot live
at the tree's Top level; that level is grouping only. When no specific deck is selected, a
new note goes to the seeded Default deck. Acceptance: with “All decks” selected, creating
a note stores it in Default.

**Preset** — the FSRS-6 parameters, desired retention, learning/relearning steps, maximum
interval, fuzz, and daily limits. Presets are owned by `fsrs-core`.

**Review log** — an append-only record of a real review. Logs are the replay source of
truth for rescheduling and statistics.

**Plan** — an append-only, versioned schedule produced by `exam_revision`. Plans never
modify cards or review logs.

**Priority** — an app-owned ordering value from 1 (very low) to 5 (very high), default 3.
It orders cards within a session; it never changes FSRS memory state. Percentiles are
computed per active scope and are a view only.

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
| Basic | front, back | 1 |
| Basic (and reversed card) | front, back | 2 (forward, reverse) |
| Basic (optional reversed card) | front, back, add_reverse | 1, plus the reverse card while `add_reverse` holds text |
| Basic (type in the answer) | front, back | 1; Review shows a typed-answer input (ADR 0049) |
| Cloze | text with `{{c1::…}}` deletions and optional `{{c1::…::hint}}` hints | 1 per cloze ordinal |
| Multiple Choice | front, choice_1…choice_8, correct | 1; choices 1 and 2 are required, 3–8 optional |

Note types are managed in-app (ADR 0030): a user can add one by cloning an existing
type, rename it, delete it when no note uses it, and set its LaTeX header/footer and
dvisvgm flag.

Fields are editable (ADR 0032): add, delete, rename, and reorder them, and set each
field's description, editing font and size, sort field, RTL, HTML-editor, collapse, and
search-exclusion flags. Renames migrate note values and template references; deletions
remove both. Editing a built-in type copies it into the profile and moves the profile's
notes to the copy, so one user's changes never touch another's. Image occlusion is out
of scope.

The editor carries a basic editing toolbar above the fields (ADR 0035) and previews the
card as stacked “Front of the Card” / “Back of the Card” panels with no front/back toggle.
Plain-text insertions work; rich-text, media, math, and HTML actions are present but
disabled until a rich-text decision.

Changing a note's type is supported (ADR 0047): fields map **positionally** (target field
*i* takes source field *i*), the editor keeps a per-type draft so switching away and back
restores typed values, and the conversion is applied on Save. A new note may switch between
every type. A saved note may change from any default type to Multiple Choice (with a warning
about the positional map), but not from Multiple Choice to a non-Multiple-Choice type; a
single-answer MC note may change to a multi-answer clone, but not the reverse. Refused
directions return 422 and are disabled in the type picker. A target that generates no card,
or leaves a required/MC field invalid, is refused without changing the note. Note types are
also reachable from the activity bar's **Note types** item.

Card templates are editable (ADR 0033): add a card type by copying the selected template,
rename, remove (with confirmation; its cards are soft-deleted), reposition, edit the
front/back template text with field tokens, choose the field that must have text for the
card to exist, and mark a basic card type as typed-answer. Each template stores its own
CSS (ADR 0040), so one card type can be styled without changing the others; the workbench
theme tokens remain the default.

Multiple Choice rules (ADRs 0046 and 0050):

- Choices are note fields: `front`, `choice_1` … `choice_8`, and `correct`.
  `choice_1` and `choice_2` are required; 3–8 are optional and empty slots are ignored.
  Choice text is unique case-insensitively; an `a.`/`a)`/`b)` prefix is stripped and must match
  the slot.
- The built-in type accepts exactly one correct answer. A clone whose **Accepts multiple
  correct answers (Multiple Choice only)** setting is enabled accepts several; the setting is
  saved through the note-type options endpoint.
- `note_options` is a synchronized mirror with one row per choice slot, so the presentation
  foreign keys and historical audit remain intact.
- Field-based templates are template-driven: `{{choices}}` renders the choice list and
  `{{correct_answers}}` the correct display letters (`a)`, `b), d)`). They are virtual,
  computed at render time, and never stored. The label before the letters is ordinary
  template text, so it can be translated or removed; the built-in back reads
  `Correct answer(s): {{correct_answers}}` and then renders the optional `explanation`
  field below. The built-in template shows `{{front}}` and `{{choices}}` on the front and
  `{{front}}`, `{{choices}}`, the labelled answer, and `{{explanation}}` on the back. The
  built-in type has one optional `text` field named `explanation` after the eight choice
  slots.
- Review labels positions `a)`, `b)`, `c)`, … in display order. Correct options are assigned
  random display positions first and the distractors fill the rest; no option carried from
  the previous presentation keeps its old position.
- Selecting a choice is a visual reminder only; **Show answer** submits the selected option
  IDs and reveals the back. A single-answer card uses one radio group; a multi-answer clone
  uses checkboxes. The back marks correct rows green and selected-wrong rows red and shows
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
  question and the text on the answer (ADR 0049).
- A session is built by the app’s session queue from an arbitrary scope, not by
  `QueueService` alone. The actual review still flows through `ReviewService`.
- Ordering defaults to learning/relearning → review → new, with priority inside review and
  new; the category order and priority-first/due-first choice are configurable.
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
    calendar-day horizon, earliest due first, priority within the day.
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
- Priority and randomization are session settings. Randomization modes are off,
  within-band shuffle, priority-weighted random, and an exploration quota; the default is
  within-band shuffle plus 10% exploration.
- Ahead and filtered reviews are real reviews and real logs. They are excluded from the
  normal daily allowances at the claim level, included in statistics and capacity with a
  kind breakdown, and mark an active exam plan stale.
- The ahead prompt is off by default; a warning is visible by default because early
  reviews can change future intervals.
- Standard flow: show prompt → reveal answer → choose a rating → persist card + log
  atomically.
- Keyboard-first controls; accessible focus management.
- Review history and scheduling previews are visible.
- Editing content never mutates FSRS memory state.
- Deleting a card removes only that card; deleting a note removes all its cards. Review
  history stays append-only; v1 uses soft deletion for content.

## 6. Exam-date planning

Deadline-driven review is the primary reason for this application. Given an exam instant,
card states, available days, rest days, and a time budget or target retention,
`exam_revision` answers which cards to review on which day and reports the realistically
achievable recall.

Requirements:

- Create a plan with a target date/time and timezone, target retention, daily time or
  review cap, scope (decks/cards/tags), and rest days.
- **REQ-PLAN-001 — Two-way window input.** The Planner accepts either a start date or a
  count of days available before the exam; choosing one fills the other from the exam
  study day. "Days available" is the window length from the start date through the day
  before the exam and includes blackout days. Acceptance: a start-date change fills days
  available; a days change fills the start date; the resolved exam study day is shown.
- **REQ-PLAN-002 — Rest-day input.** Blackout days are an integer count of trailing
  no-study days before the exam, strictly fewer than days available. Acceptance: the API
  returns 422 when the count is not fewer than the window; no date entry is required.
- Preview expected mean recall, gap to target, warnings, and options
  (more time, more days, narrower scope, lower retention).
- Replan after missed days or new capacity evidence; create a new append-only version
  with a diff and reason.
- The daily queue can follow the plan. A plan never fabricates review logs or changes
  `due`/memory state.
- Report infeasibility honestly; never promise an unachievable target.
- Ahead and filtered reviews can invalidate an active plan. The app marks the plan stale,
  notifies the user, and lets them choose “replan now” or “continue with the old plan”;
  the plan stays stale until replanned. No automatic replan.
- Exam planning priority is separate from card priority. The default recommendation is
  plan-first; the final exam-vs-user-priority rule is a later decision.

## 7. Import and export

- CSV/TSV import with **positional** field mapping to a chosen note type and deck, a separator
  guess and preview, optional GUID/tags/priority/retention columns, and Existing notes
  Update/Ignore/Duplicate with a match scope. Multiple Choice maps one column per choice; the
  cells begin `a)`/`b)` and the correct column uses `(c)` or `(b)(c)`; import also accepts the
  legacy `a.` prefix (ADRs 0048 and 0050). CSV/TSV **export** writes one row per note with
  `note_guid`, `revision`, `content_hash`, note type, deck path, tags, priority, retention, and the
  selected note type's fields, so a typed export re-imports under Update (choose the destination
  deck in Import) (ADR 0054). A **Simple** CSV variant writes only field columns with raw
  values, for another SRS system.
- Export is scoped (ADR 0055): a single note (GUID or note ID), a filtered set from a Browser
  search, the current Browser selection, a saved search, or an explicit GUID list, an exact deck,
  a deck plus its subdecks, or the whole collection. JSON carries the selected notes with cards
  and review history; CSV is a flat note-record set and does not offer deck levels. A scoped
  Library JSON still restores into an empty library or merges content.
- Notes JSON (`fsrs-cards-notes` v1) with the same note-level content as CSV, and Library JSON
  (`fsrs-cards` v2) with full fidelity: note types and prefs, decks by path, notes with stable
  GUIDs, card definitions, scheduling state, priorities, groups, weight profiles, and retention
  overrides. Library JSON supports restoring an empty library (preserving scheduling and review
  history) or merging content into a non-empty library, and the library export writes the same v2
  document. The old JSON v1 format is discarded (ADRs 0052 and 0053).
- Every note has a permanent GUID (UUID v7 for new notes), a master revision, and a canonical
  SHA-256 content hash over its fields, note type, and tags. Import matches a supplied GUID first
  and otherwise the normalized first field, so re-importing changed content updates the note
  instead of duplicating it; a stale base revision with different content is refused. This is the
  foundation for future master/student synchronization (ADR 0053).
- Session tags and session metadata are carried by a Library JSON restore so imported logs
  preserve daily-limit and statistics semantics.
- The SQLite schema is documented and directly readable by other applications.

## 8. Workbench

- Activity bar, contextual sidebar, a single-pane dock with explicit splits and detached
  panes, status bar, and `Ctrl/Cmd+K` command palette.
- **REQ-SHELL-001 — Activity bar toggles the primary sidebar.** Clicking an activity icon
  opens the contextual sidebar for that area or switches to it; clicking the already-active
  icon while the sidebar is open closes it. The active icon is highlighted only while the
  sidebar is open. Acceptance: closed → open; open A → click A closes; open A → click B
  switches; selecting an activity still focuses or opens its dockview panel.
- **REQ-SHELL-002 — Resizable primary sidebar.** The sidebar can be resized by dragging its
  separator or with Arrow/Home/End keys, clamped to 220–600px (default 350px). At the
  220px minimum only the deck-name column fits; the table's count columns hide as the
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
  deck changes refresh the tree; opening Decks does not open a dockview panel.
- **REQ-SHELL-004 — Header workspace controls and secondary sidebar.** Commands sits on
  the left of the header; the right side has four icon slots: two disabled placeholders,
  a primary-sidebar toggle, and a secondary-sidebar toggle. The secondary sidebar is a
  right-side auxiliary region, resizable from 200–600px (default 280px), with its open
  state and width persisted in the layout. Acceptance: both toggles work and reflect state;
  the secondary sidebar drags and restores after reload; v2 layouts migrate to v3.
- **REQ-SHELL-005 — Pinned decks.** The Decks sidebar shows a PINNED DECKS section above
  the deck table. Decks are pinned and unpinned explicitly from a deck row's ⋯ menu and
  are listed in pin order; the section is collapsed by default, and clicking its title
  cycles collapsed → a compact list of three pins plus a `more…` row → the fully expanded
  list → collapsed. The state and pins persist in the browser profile, and pins for
  deleted decks are removed. Pinned rows show the deck name with its full path as a
  tooltip and keep the table's counts and Overview scoping.
  Acceptance: pinning a deck shows it in the section; `more…` expands lists longer than
  three; reload restores the pins and section state; unpinning or deleting a deck removes
  its row.
- Typed panel instances addressable by id; opening a panel whose type is already active
  focuses the existing instance rather than duplicating it. Panel config contains
  references, never note or card content.
- Layout survives reload and is versioned and validated.
- Desktop and web share the same React workbench; desktop-only APIs stay behind platform
  adapters.
- Visual language: dark-first, token-driven, VS Code-like density.

## 9. Storage and portability

- One library is one portable `.sqlite` file containing all content, scheduling, session,
  priority, group, weight, and planning data.
- The schema is a public interoperability contract: stable table/column names, a
  `library_meta` version row, UTC timestamps, and documented JSON payload versions.
- The same application code must be able to move to PostgreSQL for a hosted webapp
  without changing domain logic.
- WAL sidecar files must be checkpointed before copying a live library.
- The desktop app creates automatic and manual SQLite snapshots (including pre-migration,
  daily, and pre-restore) and restores them in-app with a rollback safety net. Hosted
  PostgreSQL deployments use operator `pg_dump`/`pg_restore`.

## 10. Success criteria for v1

A learner can author Basic, Basic+Reversed, Cloze, and Multiple Choice notes; set card
priorities and desired retention at the appropriate scopes; review with FSRS scheduling;
run normal, weighted, ahead, and filtered sessions over arbitrary scopes; import and export
CSV/TSV and JSON; create an exam plan, follow it, and replan after reviews; and open the
same library file from another machine without the application.
