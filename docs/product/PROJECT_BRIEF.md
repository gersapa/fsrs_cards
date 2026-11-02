# FSRS Cards — Product Brief

- **Status:** Canonical requirements for v1. All v1 slices (0–9), desktop packaging (10),
  hosted identity (11), and library safety (12) are implemented, including PostgreSQL, a
  Windows installer, hosted email/password accounts, import-to-review polish, and desktop
  backups/restore.
- **Date:** 2026-10-31
- **Revision:** 2026-11-01 — the built-in study assistant is admitted to scope as the
  single AI feature (ADR 0037); standalone AI agents, knowledge graphs, and gap finders
  remain out of scope.

## 1. Product

FSRS Cards is a local-first, card-only spaced-repetition application for one learner per
library. Hosted mode supports multiple accounts over PostgreSQL. It keeps Anki's separation
between authored notes and scheduled cards, uses `fsrs-core` as the authoritative memory
scheduler, and uses `exam_revision` to plan reviews toward a fixed date such as an exam.

The desktop application is a VS Code-like workbench: activity bar, contextual sidebar,
tabs, dockable panels, and a command palette. The same React workbench must be able to
ship as a webapp later.

## 2. Scope

In scope:

- Notes and cards, multiple built-in note types, decks, tags, scheduling presets.
- Standard reviews with FSRS ratings, previews, and review history.
- Multiple-choice reviews with reshuffled option positions.
- Exam-date planning with replanning and capacity/forecast reporting.
- Import/export: CSV/TSV and a native JSON format.
- One portable SQLite library file per collection.
- **REQ-ASSIST-001 — Built-in study assistant** (ADR 0037). An optional chat in the
  secondary sidebar helps the learner reason about FSRS scheduling, study plans, and app
  use. The user supplies their own provider key (Anthropic, OpenAI, or DeepSeek); the
  workbench calls the provider directly from the webview, keys and conversations stay in
  that browser profile, and the assistant cannot read or modify the library. Acceptance:
  chat, conversation history (create, pin, rename, delete), settings (per-provider key and
  a panel-only text size), and the app's own zoom remain independent; nothing requires a
  backend call; no note, card, review, or plan data is transmitted; and the capability
  adds nothing to the API contract.

Out of scope, permanently or until an explicit later decision:

- Incremental reading, articles, extracts, and reading schedules. This is a card-only
  product; the SuperMemo distinction that matters here is that an article is not a note.
- Knowledge graphs, gap finders, autonomous study agents, AI-generated cards or
  schedules, and any AI feature that reads or modifies the library. The built-in study
  assistant in scope above is the only AI capability; it is a browser-local chat using a
  user-supplied key.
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

**Session** — a scope (deck/subdeck, tag, saved filter, explicit selection) plus a mode
(`normal`, `weighted`, `filtered`), settings, an optional ahead mode, and a seed. Sessions
are persisted with item-level kinds and statuses so they survive restarts and can be
audited.

## 4. Note types (v1)

| Type | Fields | Cards generated |
|---|---|---|
| Basic | front, back | 1 |
| Basic (and reversed card) | front, back | 2 (forward, reverse) |
| Basic (optional reversed card) | front, back, add_reverse | 1, plus the reverse card while `add_reverse` holds text |
| Basic (type in the answer) | front, back | 1; the card carries a typed-answer flag (the Review input is a pending task) |
| Cloze | text with `{{c1::…}}` deletions | 1 per cloze ordinal |
| Multiple Choice | prompt, options[] | 1 |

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

Changing a saved note's type is supported (ADR 0034): the Type control stays enabled
while editing, fields map by name, and the note's cards are rebuilt from the target
templates. A different field count between the two types raises a confirmation warning
that lists the values at risk before anything changes. A target that would generate no
card is refused without changing the note.
Note types are also reachable from the activity bar's **Note types** item.

Card templates are editable (ADR 0033): add a card type by copying the selected template,
rename, remove (with confirmation; its cards are soft-deleted), reposition, edit the
front/back template text with field tokens, choose the field that must have text for the
card to exist, and mark a basic card type as typed-answer. Card styling stays theme-token
based; per-note-type CSS is not stored.

Multiple Choice rules:

- Each option has a stable ID, text, and correctness flag.
- A note may have 2–5 options in the normal editor; the absolute hard cap is 8.
- Option positions are reshuffled on every repetition. No option that appeared in the
  previous presentation may stay in the same position.
- The learner selects an option, sees correctness, then self-rates
  AGAIN/HARD/GOOD/EASY. Correctness never picks a rating automatically.
- Authoring order is metadata only and is never mutated by reviews.
- The `card_presentations` model records what was shown, so the reshuffle constraint
  survives restarts and can be audited.

## 5. Reviews and sessions

- A session is built by the app’s session queue from an arbitrary scope, not by
  `QueueService` alone. The actual review still flows through `ReviewService`.
- Ordering defaults to learning/relearning → review → new, with priority inside review and
  new; the category order and priority-first/due-first choice are configurable.
- Session modes:
  - **Normal** — due cards in the scope, ordered by the session policy.
  - **Weighted review** — the learner sets a target count and relative deck weights; the
    session allocates slots by weights, filling due cards then optional ahead cards.
  - **Filtered review** — a new session over a filter result, full coverage, optional new
    cards, bypassing daily limits.
  - **Review ahead** is a mode on a normal or weighted session: future-due REVIEW cards
    within a calendar-day horizon, earliest due first, priority within the day.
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

- CSV/TSV import with field mapping to a chosen note type; CSV/TSV export of selected
  notes and cards.
- Native JSON export/import with full fidelity: note types, notes, card definitions,
  deck/preset assignment, scheduling state, card priorities, groups, weight profiles, and
  retention overrides.
- Session tags and session metadata are exported so imported logs preserve daily-limit
  and statistics semantics.
- The SQLite schema is documented and directly readable by other applications.

## 8. Workbench

- Activity bar, contextual sidebar, tabbed dock, splittable and dockable panels,
  status bar, and `Ctrl/Cmd+K` command palette.
- **REQ-SHELL-001 — Activity bar toggles the primary sidebar.** Clicking an activity icon
  opens the contextual sidebar for that area or switches to it; clicking the already-active
  icon while the sidebar is open closes it. The active icon is highlighted only while the
  sidebar is open. Acceptance: closed → open; open A → click A closes; open A → click B
  switches; selecting an activity still focuses or opens its dockview panel.
- **REQ-SHELL-002 — Resizable primary sidebar.** The sidebar can be resized by dragging its
  separator or with Arrow/Home/End keys, clamped to 350–600px (default 350px). The 350px
  minimum keeps the Decks table's hierarchy readable without truncating deck names. The
  width persists in the versioned layout and is restored on reload; v1 layouts migrate to
  v2 with the default width, and v7 layouts migrate to v8 by raising a narrower stored
  width to the current minimum. Acceptance: drag changes the width; reload preserves it;
  out-of-range widths are rejected or clamped.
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
- Multiple instances of a panel type; panel config contains references, never note or
  card content.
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
