# FSRS Cards — Product Brief

- **Status:** Canonical requirements for v1. All v1 slices (0–9), desktop packaging (10),
  hosted identity (11), and library safety (12) are implemented, including PostgreSQL, a
  Windows installer, hosted email/password accounts, import-to-review polish, and desktop
  backups/restore.
- **Date:** 2026-10-31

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

Out of scope, permanently or until an explicit later decision:

- Incremental reading, articles, extracts, and reading schedules. This is a card-only
  product; the SuperMemo distinction that matters here is that an article is not a note.
- Knowledge graphs, AI assistants, and gap finders.
- Mobile applications.
- Anki `.apkg`/`.colpkg` import/export in v1.
- Server sync. Hosted multi-user accounts were added after v1 (slice 11); the desktop
  remains a single local profile.

## 3. Core concepts

**Note** — a unit of authored content. It has a note type and field values. A note can
generate one or more reviewable cards.

**Card** — the FSRS scheduling unit. Each card has independent `state`, `stability`,
`difficulty`, `due`, `reps`, and `lapses` owned by `fsrs-core`. A card links to exactly
one note and one card template.

**Deck** — a content taxonomy bucket. A deck selects a scheduling preset and may carry a
retention override. Decks are not user folders in the filesystem sense; the library is
one file.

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
| Basic + Reversed | front, back | 2 (forward, reverse) |
| Cloze | text with `{{c1::…}}` deletions | 1 per cloze ordinal |
| Multiple Choice | prompt, options[] | 1 |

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
