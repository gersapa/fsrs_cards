---
title: "Documentation Index"
summary: "CLAUDE.md is the always-on entry point. This page is the complete map of the repository documentation: read the owning document before changing a subject, and…"
status: "Active"
date: "2026-11-26"
---

# Documentation Index

- **Status:** Complete inventory of `docs/`; kept current by
  `apps/api/tests/architecture/test_documentation.py`.
- **Date:** 2026-11-26

[`CLAUDE.md`](../CLAUDE.md) is the always-on entry point. This page is the complete map of
the repository documentation: read the owning document before changing a subject, and do
not restate it elsewhere. The index is navigation only; each document keeps its own
authority.

## Start here

| If you are… | Read |
|---|---|
| New to the repository | [`README.md`](../README.md), [`CLAUDE.md`](../CLAUDE.md), [Architecture overview](architecture/overview.md) |
| Changing product behavior | [Product brief](product/PROJECT_BRIEF.md), the owning architecture document, and the ADRs |
| Planning or closing a slice | [Slice roadmap](tasks/slice-roadmap.md), [Workstream ownership](tasks/ownership.md), [SDLC governance](SDLC-GOVERNANCE.md) |
| Changing an API, schema, or invariant | [Database](architecture/database.md), [Synchronization](architecture/synchronization.md), [Scheduling](architecture/scheduling.md), ADRs |
| Simulating workload or retention | [Simulation](architecture/simulation.md), [Scheduling](architecture/scheduling.md) |
| Working on the frontend | [Frontend workbench](architecture/workbench.md), [Help topics](help/) |
| Verifying work | [Testing](testing.md), [Workstream ownership](tasks/ownership.md), [Slice roadmap §How to resume](tasks/slice-roadmap.md#how-to-resume-a-workstream) |
| Hosting or deploying | [`deploy/README.md`](../deploy/README.md) |

<!-- docs-index:begin -->

## Product and process

- [FSRS Cards — Product Brief](product/PROJECT_BRIEF.md) — FSRS Cards is a local-first, card-only spaced-repetition application for one learner per library. Hosted mode supports multiple accounts over PostgreSQL. It…
- [Software Development Lifecycle Governance](SDLC-GOVERNANCE.md) — Process authority: roles, slices, quality gates, evidence, change control, releases, and risk.
- [Project Initialization Report](PROJECT-INITIALIZATION-REPORT.md) — FSRS Cards is a feature-complete v1, not a prototype. Slices 0–12 delivered content authoring, FSRS scheduling, every session mode with daily accounting,…
- [Testing and Verification](testing.md) — Test layers, local gates, per-area expectations, E2E operations, and reporting.
- [Slice Roadmap and Handoff](tasks/slice-roadmap.md) — Current work, resume instructions, planned slices, guardrails, and the link to the delivered-history archive.
- [Workstream Ownership](tasks/ownership.md) — Active ownership register, concurrency rules, and scoped verification matrix; closed records are archived.
- [Delivered Slice Log](tasks/delivered-log.md) — Append-only delivery records for work delivered under the workstream policy.
- [AI Assistant Capability Plan and Roadmap](tasks/ai-assistant-roadmap.md) — The assistant is a browser-local chat with a bounded tool loop. It is not a backend service, and it has no write path.
- [Audit Decided Work Plan](tasks/2026-11-26-audit-decided-work-plan.md) — Ordered delivery plan for the 29 recorded audit decisions: documentation, data-loss security, review and session correctness, performance, tooling, and exam accuracy.
- [Audit Decision Register](tasks/2026-11-26-audit-decision-register.md) — One decision per audit follow-up: plain-language question, options, recommendation, and the user's recorded choice. Implementation starts only after the register is complete or paused.
- [Hosted Deployment Review](tasks/2026-11-26-hosted-deployment-review.md) — Two-account hosted review: app-level data isolation, token revocation, backup unavailability, scoped provider keys, and residuals.
- [Post-Audit Follow-Up Plan](tasks/2026-11-26-post-audit-followup-plan.md) — Plan for the remaining non-PostgreSQL decisions: statistics lifecycle, collision-proof dev tooling, and the hosted multi-account review.
- [Post-Audit Performance Plan](tasks/2026-11-26-post-audit-performance-plan.md) — Plan for the two remaining decisions: a next-card delta after grading and exact precomputed statistics projections with a reversible migration.
- [Whole-Repository Audit Ledger](tasks/2026-11-26-whole-repo-audit-ledger.md) — Documentation, code review, and performance audit of fsrs_cards: verified drift fixed, findings with suggested fixes, sibling handouts, and a done/pending/future-attention ledger.
- [Deck Options Pending Slice Map](tasks/deck-options-slice-map.md) — Ordered slice map for every behavior on the deck Options page that is still disabled, placeholder, or only partially implemented.
- [Image Occlusion Automation Study](tasks/image-occlusion-automation-study.md) — Future guide for automatic OCR and AI-assisted image occlusion: verified repo findings, proposed architecture, default-off gating plan, and open decisions.

## Architecture

- [AI Assistant Architecture](architecture/assistant.md) — Assistant architecture: reasoning surface, capability broker, read-only tools, consent, proposals, and retrieval.
- [Database and Persistence](architecture/database.md) — A library is a main .sqlite file plus, once media is used, a companion library.media.sqlite metadata database and a library.media/ media folder in the same…
- [Domain Model](architecture/domain-model.md) — These five words are the vocabulary for the rest of the project. Use them exactly; do not use "card type" as a synonym for "template".
- [Image Occlusion](architecture/image-occlusion.md) — Anki's stock note types are Basic, Basic (and reversed card), Basic (optional reversed card), Basic (type in the answer), Cloze, and Image Occlusion.…
- [Architecture Overview](architecture/overview.md) — The desktop shell is thin. It loads the same workbench the browser uses and adds no feature logic. The backend is one process; background workers are added…
- [Scheduling](architecture/scheduling.md) — Memory scheduling and parameter optimization — fsrs-full (import package fsrscore). Decides when a card is due and owns stability, difficulty, state, reps,…
- [Simulation and Forecasting](architecture/simulation.md) — fsrs-full commit a1c10c45d81c8fffd0272a6063997fea25e3800b adds simulation, workload forecasting, retention experiments, and synthetic histories. The…
- [Note identity and future synchronization](architecture/synchronization.md) — This document describes the identity/versioning foundation implemented in schema 21 and the master → student synchronization model the application is prepared…
- [Workbench Panel Contracts](architecture/workbench-panels.md) — Panel registration, config, lifecycle, and per-panel contracts in the workbench.
- [Workbench Platform](architecture/workbench-platform.md) — Platform adapters, import and export UI, and the API client boundary.
- [Workbench Sessions](architecture/workbench-session.md) — Session start, study flow, review UI, return to the Overview, and pronunciation behavior.
- [Workbench Shell](architecture/workbench-shell.md) — Desktop profiles, events, layout persistence, activity bar, sidebar, command palette, and Fast Add.
- [Frontend Workbench](architecture/workbench.md) — Hub for the workbench architecture: regions, panel catalog, design tokens, and testing, with links to panel, session, shell, and platform details.

## Decisions

- [ADR index](decisions/README.md) — 275 accepted records, numbered 0001–0275.

## Online help

- [Assistant](help/assistant.md) — The assistant is an optional chat in the right-hand secondary sidebar. It helps you reason about a card, explain an answer, and think through study plans. It…
- [Backups and external copies](help/backups.md) — The reminder nudges the active profile to make an external copy. It is on by default and weekly. It never copies anything by itself and only appears while the…
- [Browse](help/browse.md) — Browse is the card browser: every card in the library in one sortable table, with Anki-style search and filters. Select Browse on the activity bar, then choose…
- [Capture shortcuts](help/capture-shortcuts.md) — Type ==answer|hint== for a cloze and question::answer for two fields in Fast Add and the note editor.
- [Templates and card types](help/card-types.md) — A note type presents a note's content through one or more templates. Each template creates one card type — the presentation shape you review, such as Forward,…
- [Decks](help/decks.md) — The Decks sidebar is the study home: All decks, Browser, Search, Study Mode, New/Learn/Due counts, pinned decks, Today buckets, and the deck actions menu.
- [Documents](help/documents.md) — Ad hoc Markdown documents live in standalone panel tabs, carry metadata and tags, save explicitly, and delete into the Recycle Bin.
- [Fast Add](help/fast-add.md) — Fast Add is the quick-note window: type the fields, pick a deck, add tags, and save with Ctrl/Cmd+Enter, with capture shortcuts and image paste/drop.
- [FSRS Stats](help/fsrs-stats.md) — FSRS Stats reports short-term Today and true-retention tables, the FSRS summary, and the Steps Stats recommendation for one preset or the whole collection.
- [Graphics Statistics](help/graphics-statistics.md) — The Graphics Statistics window shows the same review history as Anki's graphs. Select Graphics statistics on the fixed activity bar, then choose Open Graphics…
- [Session history](help/history.md) — Session history lists past and paused review sets, with Resume, Pause, End, Delete, and a Recycle Bin for deleted sets.
- [Keyboard shortcuts](help/keyboard-shortcuts.md) — Keys that work during review and on the Overview pane, grouped with the card, note, deck, media, and assistant actions that have no binding yet.
- [Media](help/media.md) — Images, video, and audio can be uploaded into card fields and shown in the editor preview, Review, Browse hover previews, Quick Search, and the Preview window.
- [The note editor](help/note-editor.md) — The Notes panel is a create/edit window, not a library list.
- [Note types](help/note-types.md) — A note is the content you author: one value per field. Its note type is the schema — the fields and one or more templates. Each template creates one card type…
- [Profiles](help/profiles.md) — A profile is a separate learner's library on this computer. Each profile has its own cards, notes, decks, review history, statistics, settings, media, and…
- [Pronunciation](help/pronunciation.md) — Install a local voice once, enable the helper per profile, add custom word pronunciations, and speak words or selections in Review without a network request.
- [Recycle Bin](help/recycle-bin.md) — Deleted notes and cards wait in a separate Recycle Bin panel, where they can be restored or permanently erased with their review history.
- [Review](help/review.md) — Review is the study screen: show the answer, rate 1–4, undo, speak words locally, and use flags and card actions for bury, suspend, and reschedule. Importance and retention sit in Card properties.
- [Exam](help/revision-simulator.md) — The Exam activity holds the read-only Revision Simulator and the placeholder Revision Scheduler. The Simulator plans against your profile or a synthetic collection.
- [Settings](help/settings.md) — Settings is the program's configuration index: theme, study calendar, presets, review shortcuts, pronunciation, search, automation, backups, and the desktop profile.
- [Simulation](help/simulation.md) — The Simulation panel forecasts how much reviewing your current cards will cost and compares retention choices. It is read-only: it never schedules a card,…
- [Statistics](help/statistics.md) — Statistics is the library summary: retention, again and lapse rates, reviews logged, the next seven days, recent workload, and the interval distribution.
- [Import and export](help/transfer.md) — One file-first Import surface for Tab/Pipe-delimited text, archives, split sets, and UWorld containers, plus a five-format Export surface with shared scope, live summary, and unified reports.

## Contracts and operations

- [OpenAPI snapshot](contracts/openapi.v1.json) — the committed API contract and source of the generated TypeScript client. Never hand-edit.
- [`deploy/README.md`](../deploy/README.md) — hosted deployment, environment variables, and PostgreSQL operations.

## Slice records

- [Overview summary keeps Review's Focus and Theater mode](tasks/slices/2026-12-20-summary-keeps-presentation.md) — Escape from Review in Focus or Theater shows the full Overview summary in the same surface; Study Now and Open review resume Review in that mode, and Escape on the summary exits the mode.
- [Caret simple text edits, word deletion, and inline undo/redo](tasks/slices/2026-12-19-caret-text-edits-and-undo.md) — Typing printable characters and spaces, deleting adjacent words, and in-memory multi-step undo/redo for all inline edits in Review and Documents preview.
- [Caret Backspace/Delete and Escape in rendered text](tasks/slices/2026-12-19-caret-delete-and-escape.md) — Backspace and Delete remove the adjacent rendered character and save in place while the caret is active; Escape deactivates the caret.
- [Selection menu superscript, subscript, and study symbols](tasks/slices/2026-12-18-selection-symbols-and-sup-sub.md) — The right-click selection toolbar gains superscript/subscript toggles and a study-symbol grid in Review and Documents preview; clicking a symbol replaces the selected text and saves in place.
- [Click caret and symbol insertion in rendered text](tasks/slices/2026-12-18-caret-symbol-insertion.md) — A plain click in rendered Review or Documents preview text places only a caret; right-clicking the bare caret opens a symbols-only palette that inserts and saves in place.
- [Document editor parity with the note field editor](tasks/slices/2026-12-17-document-editor-parity.md) — Documents gain standard CodeMirror undo/redo/select-all, note-editor clipboard and media features including SVG diagram paste, and a formatting toolbar mirroring the note editor's generic controls.
- [Inline selection formatting during Review and Documents reading](tasks/slices/2026-12-16-inline-text-formatting.md) — Right-click selected text in Review or the Documents preview for a format menu (bold, italic, underline, strike, five highlights) that saves inline Markdown in place; Review state stays untouched.
- [Same-day Skip card](tasks/slices/2026-12-15-card-skip.md) — Card actions gains Skip… (access key K) with a 1–1000 count that defers a card in today's review queue until that many other reviews are graded today, without changing FSRS state or due dates.
- [Selection capture for Quick Note](tasks/slices/2026-12-14-selection-capture-quick-note.md) — Quick Note starts with the text selected in Review or an assistant reply, from the chord or the right-click Selection menu.
- [Document metadata fields](tasks/slices/2026-12-14-document-metadata.md) — Documents gain title derivation, context, collapsible Markdown summary, source, and document-owned tags with note suggestions and picker filtering.
- [Ad hoc Documents panel](tasks/slices/2026-12-14-ad-hoc-documents-panel.md) — A standalone user-scoped Markdown document entity with one-document panel tabs, explicit Save, and Recycle Bin deletion.
- [Review history as a movable floating window](tasks/slices/2026-12-11-review-history-floating-window.md) — Makes the shared Review history dialog a non-modal draggable window anchored 20px above the Review pane, with source-aware placement and Escape closing it before Review's card hierarchy.
- [Quick Note paste formatting and full-editor handoff](tasks/slices/2026-12-11-quick-note-paste-and-editor-handoff.md) — Quick Note keeps basic rich-text formatting on paste and can carry the current draft into the full Notes editor.
- [Global Quick Add with a Review-safe freeze](tasks/slices/2026-12-11-global-quick-add.md) — Ctrl/Cmd+Alt+N opens Fast Add from any surface; Review freezes its clock, saves defer refresh, and the same card, answer, selection, scroll, and focus return.
- [Review zoom for pictures rendered from links](tasks/slices/2026-12-10-review-remote-link-image-zoom.md) — Remote pictures that card links render as images now open the shared floating zoom viewer from Review and its history peek, with the same gestures and sizing as library images.
- [Review history forgetting curve](tasks/slices/2026-12-10-review-history-forgetting-curve.md) — Adds a collapsed forgetting curve below the Review history table, sampled by fsrs_core, with first/last range modes and a difficulty hover readout.
- [Guest review batches and an app-session trail](tasks/slices/2026-12-10-guest-review-batches.md) — Quick Find becomes search-and-select, Review runs bounded guest batches over the frozen live queue, and one app-session trail records every grade and its mode.
- [Card actions access keys](tasks/slices/2026-12-10-card-actions-access-keys.md) — With the Review Card actions menu open, U, B, and R run Undo grade, Bury card, and Reschedule; each letter is underlined only while its action is available.
- [Review stats sidebar](tasks/slices/2026-12-09-review-stats-sidebar.md) — Replaces the Review Preview/Card history aside with Memory, Next, and Repetitions plus remembered Performance and Card collapsibles, fed by per-card aggregates in the review context.
- [Card frame dates in Review history](tasks/slices/2026-12-09-review-history-card-frame.md) — The review-history header shows when the card was added, when its note was last edited, and its first and last review study days.
- [Quieter Review counts and faster flag picking](tasks/slices/2026-12-09-review-count-dots-flag-glyph-and-palette-cycle.md) — The Review header counts use neutral text with state-colored dots, the kicker flags with a glyph, and F advances through the flag palette while Space or Enter applies the choice.
- [Remote images from clipboard HTML](tasks/slices/2026-12-09-remote-images-from-clipboard.md) — Pasting a copied answer that contains remote pictures keeps them as Markdown image links, so Review renders them instead of losing them on the plain-text fallback.
- [Quick Find during Review](tasks/slices/2026-12-09-quick-find.md) — Ctrl/Cmd+F opens a shell-owned window that searches and previews cards, grades one as a real sessionless review or Cram, and appends it to the Review trail.
- [Auto-render links that point at a picture](tasks/slices/2026-12-09-auto-render-image-links.md) — Card text now shows the picture behind an https image link, including the image-CDN links a copied chat answer produces, and restores the link if the picture cannot load.
- [App default card stylesheet](tasks/slices/2026-12-09-app-default-card-stylesheet.md) — Every card surface injects an app default stylesheet before the template's scoped CSS; the Styling tab shows it read-only with Customize and Reset, and Image Occlusion adds an occlusion layer.
- [SVG diagrams from clipboard HTML](tasks/slices/2026-12-08-svg-clipboard-diagrams.md) — Pasted SVG diagrams become image/svg+xml media and render as Markdown image references, without putting raw SVG into card fields.
- [Auto sibling burying behavior](tasks/slices/2026-12-08-sibling-burying-behavior.md) — The three preset switches now hide same-note siblings after the first grade of a study day, stamp automatic burials with their review, and let undo restore exactly those cards.
- [Review returns to the Overview](tasks/slices/2026-12-08-review-overview-return.md) — Review drops the pre-flight summary; Escape returns to the Overview with one-step Back; the Overview gains a session block and Review ahead; Review ends with a completion screen.
- [Review inline image zoom](tasks/slices/2026-12-08-review-inline-image-zoom.md) — Double-clicking an inline library image in Review or history peek opens the shared zoom viewer at natural size, capped to 90% of the app window; raw occlusion images stay masked.
- [Review back-image sizing and surface-sized viewer](tasks/slices/2026-12-08-review-image-sizing-surface-viewer.md) — Back-side library SVGs fill the answer column and visible card body, show a hover zoom cue and single-click target, and open the floating viewer at the current Standard/Focus/Theater Review size.
- [Preset reschedule on change](tasks/slices/2026-12-08-preset-reschedule.md) — A per-preset switch offers a cancellable bulk replay of every active review card after a desired-retention or parameter change, writing no review logs, audit rows, or session rows.
- [New cards ignore review limit](tasks/slices/2026-12-08-new-cards-review-limit.md) — A preset switch now lets a deck cap its new cards at the remaining review slots for the study day, while the default keeps the two allowances independent.
- [Limits start from top](tasks/slices/2026-12-08-limits-start-from-top.md) — A preset switch makes a subdeck obey every higher-level deck's daily limits, while a selected deck's limits always cap the total gathered from its subdecks.
- [LaTeX math in card fields](tasks/slices/2026-12-08-latex-math-in-card-fields.md) — Card fields render ChatGPT-style LaTeX with KaTeX; single dollars stay text and the sanitizer still runs before rendering.
- [Ctrl/Cmd+L starts or resumes repetitions](tasks/slices/2026-12-08-ctrl-l-start-resume.md) — A global Ctrl/Cmd+L focuses a live card, resumes an active session, or starts the last Overview scope; paused sets stay in Session History. Frontend-only.
- [Auto sibling burying storage](tasks/slices/2026-12-08-burying-storage.md) — The preset stores the three sibling-burying switches and card_burials records manual vs automatic provenance; nothing hides yet.
- [Auto Advance reminder polish](tasks/slices/2026-12-08-auto-advance-reminder.md) — Show Reminder displays a reminder and waits; it never reveals the answer or rates the card, and a multiple-choice card never reveals itself on a timer.
- [Common time zones in Settings](tasks/slices/2026-12-07-timezone-selector.md) — Settings' study calendar now offers common IANA time zones in a grouped select, and a new profile adopts the device time zone at boot while keeping an unrecognized saved zone selectable.
- [Review presentation survives child panes](tasks/slices/2026-12-07-review-presentation-round-trip.md) — Focus and Theater are remembered per Review pane for the session, so the Notes editor, Browse, or another child pane returns to the same mode.
- [Review history uses each log's preset decay](tasks/slices/2026-12-07-review-history-preset-decay.md) — Historical retrievability resolves the FSRS decay from the preset version recorded on each review; the stale handoff test path and the Next interval wording are fixed too.
- [Review history shows desired retention](tasks/slices/2026-12-07-review-history-desired-retention.md) — Every reviewed row shows the desired retention stored on its log, the Next row shows the card's current setting, and Browse's RI heading becomes DR.
- [Display Order drives the queue](tasks/slices/2026-12-07-display-order-queue.md) — The five deck-preset Display Order values now order a single-deck review queue: gather, sort, placement, interday learning, and review sort.
- [Deck options accuracy cleanup](tasks/slices/2026-12-07-deck-options-accuracy.md) — The deck Options page now labels optimizer waiting separately, blocks partial preset saves, and states the branch-importance and timer scopes precisely.
- [Review history shows the interval behind each repetition](tasks/slices/2026-12-06-review-history-previous-interval.md) — Reviewed history rows show the interval the previous review scheduled (sub-day steps in minutes or hours); Next keeps the pending interval and the Review panel lists agree.
- [Shared staged progress for simulation and transfer](tasks/slices/2026-12-05-shared-staged-progress.md) — The Revision Simulator and import/export use one segmented overall bar plus a detailed stage bar, with structured progress fields, ETA, stall text, completion summaries, and simulator cancel.
- [Note-field presentation](tasks/slices/2026-12-05-note-field-presentation.md) — User-note and AI-note fields render as labelled, role-tinted blocks on cards, previews, the editor, and Browse; blank fields render nothing.
- [Revision Simulator follow-up scoring depth](tasks/slices/2026-12-04-revision-simulator-follow-up-depth.md) — A 0–2 option lets adaptive Revision Simulator scoring branch follow-up attempts for a more accurate gain estimate; depth 0 stays the default and nothing changes in the schema or API.
- [Copy the whole Review card](tasks/slices/2026-12-03-review-copy-card.md) — Alt+C (or Ctrl+Alt+C) copies the whole Review card as plain text, drops a repeated front, and reports Card copied; Alt+C avoids the Windows AltGr conflict.
- [Pronunciation custom words](tasks/slices/2026-12-03-pronunciation-custom-words.md) — A plain word/IPA file and a Settings form let the learner override the local voice for terms it mispronounces, with automatic spacing before stressed syllables.
- [FSRS Stats Steps report](tasks/slices/2026-12-03-fsrs-stats.md) — A read-only FSRS Stats window reproduces fsrs4anki-helper's Today, true-retention, FSRS summary, and Steps Stats sections for one preset or the whole collection.
- [Local pronunciation helper in Review](tasks/slices/2026-12-02-pronunciation-helper.md) — Review speaks a word or selection through a pinned Piper voice on the existing ONNX Runtime, with profile-local settings and a disposable audio cache.
- [Assistant reads the note open in the Notes editor](tasks/slices/2026-11-30-assistant-editor-note.md) — Consent-gated get_editing_note reads the saved note open in Notes, including its field names and dirty flag, and drafts an AI Inbox update confined to that note.
- [Assistant reads the on-screen review card on demand](tasks/slices/2026-11-30-assistant-current-card.md) — The built-in assistant gains a consent-gated get_current_card read tool; Review publishes the visible card subject and the chat reads it when asked, with a lookup receipt and no stored turn context.
- [Source field on every built-in and after the back](tasks/slices/2026-11-29-source-field-after-back.md) — Every built-in note type gains an optional source field and ends its back with the source after a blank line; the answer-only render strips it for typed answers and exports.
- [Whole-repository audit follow-up](tasks/slices/2026-11-26-whole-repo-audit.md) — Documentation truth, confirmed correctness/security fixes, scale and performance work, statistics projections and rule version, collision-proof dev tooling, and the hosted two-account review.
- [Review grading-button styles](tasks/slices/2026-11-26-review-grading-styles.md) — Settings → Appearance offers Tinted fill, Soft wash (default), and Tinted outline for the Review grading buttons; the choice is profile-local and independent of the theme.
- [Promote the current note types to built-in formats](tasks/slices/2026-11-26-promote-builtin-note-types.md) — The active library's Basic family, Uworld family, custom helper Basic, and modified Multiple Choice become the shared built-in defaults; user copies are left intact.
- [Escape after a grade returns to the Review summary](tasks/slices/2026-11-26-escape-after-grade-summary.md) — Escape during the graded pause applies the held queue and opens the summary, including after the last card, and the summary's Next card advances.
- [Ad-hoc Standard, Forced, and Cram review](tasks/slices/2026-11-26-ad-hoc-review.md) — Replace browsing-triggered filtered sessions with a read-only Standard/Forced/Cram queue; Cram schedules only the first grade of a card per study day and keeps repeats practice-only.
- [Review action bar and card-copy shortcut](tasks/slices/2026-11-25-review-action-bar.md) — One fixed Review action slot holds Next card, Show answer, or the four ratings; summary Enter/Space starts, and Ctrl+Alt+C copies the clicked card side.
- [Default card face alignment](tasks/slices/2026-11-25-card-face-alignment.md) — No-CSS card faces start left aligned with a shared front/back first-line origin across the template editor, Review, and the editor previews; template CSS still overrides.
- [Added study-day columns](tasks/slices/2026-11-25-added-study-day-columns.md) — Show created_day/updated_day in the Added and Edited Browse columns and card facts so the displayed date matches the date filter.
- [Template-driven back face](tasks/slices/2026-11-24-template-driven-back-face.md) — Review and both editor previews now show only the note type's answer template on the back; the front repeats only through {{FrontSide}}, with no typed-answer exception.
- [Review Focus and Theater modes](tasks/slices/2026-11-24-review-presentation-modes.md) — Add session-only Focus and Theater modes to Review: a fixed full-window surface or a centered, movable, resizable borderless window over a configurable scrim, with F/T and palette activation.
- [Live optimizer queue refresh](tasks/slices/2026-11-24-live-optimizer-replan.md) — Refresh an active Exam optimized queue in place from a plan built off the session's budget anchor, with opt-in attempt and age triggers and no budget reset.
- [Review bury shortcut and the keyboard shortcuts pane](tasks/slices/2026-11-24-keyboard-shortcuts-pane.md) — Bind Alt+B to bury the current review card and add a Settings → Keyboard shortcuts pane grouping active keys and the unassigned menu actions.
- [Importance tiers](tasks/slices/2026-11-24-importance-tiers.md) — Replace card priority 1–5 with global importance tiers a/b/c, note defaults and per-card overrides, a renamed branch importance, and format v3, without changing scheduling.
- [Greedy v2 grade model and last_rating snapshot](tasks/slices/2026-11-24-greedy-v2-last-rating-repin.md) — Pass the selected grade model to both engines, populate learning cards' latest rating, remove the greedy-ignores-personalization warning, and pin the optimizer at the greedy_v2 release.
- [Exam planner revision calendar](tasks/slices/2026-11-24-exam-planner-calendar.md) — Define the planner window with a revision start date and exam date, paint off days on a heatmap, expand weekday and day caps into a complete map, and cap the horizon at twelve months.
- [Escape on the question side returns to the Review summary](tasks/slices/2026-11-24-escape-front-to-summary.md) — Review Escape now follows the summary/card hierarchy: the question side returns to the pre-flight summary, the answer side cancels to the question side, and the summary/graded pause ignore it.
- [Escape cancels an unrated repetition](tasks/slices/2026-11-24-escape-cancels-repetition.md) — Escape on the card cancels the current repetition from the question or answer side, resets the question side without writing a review, and does nothing after a rating or on the summary.
- [Insert media from the library in the Note Editor](tasks/slices/2026-11-24-editor-insert-media-from-library.md) — The editor's Insert media button now offers a library picker and an upload choice, inserting an existing image, video, or audio item inline.
- [Edit note shortcut during review](tasks/slices/2026-11-24-edit-note-shortcut.md) — Bind E during review to open the current note in the Notes editor, with a rating key set to E taking precedence on the answer side.
- [Per-deck daily limits](tasks/slices/2026-11-24-deck-daily-limits.md) — Activate the Deck Options This deck and Today only daily-limit tabs, resolve limits per immediate deck with today/deck/preset precedence, split the save actions, and enforce the deck limit at submit.
- [Card text size preference](tasks/slices/2026-11-24-card-text-size-preference.md) — Front and back faces start at 1em, left aligned; a profile-local 25%–400% scale is adjustable in Appearance and with Ctrl/Cmd +/- or Ctrl/Cmd+wheel.
- [Calibration export loading and stored grade models](tasks/slices/2026-11-24-calibration-export-model-store.md) — Load a local calibration observations export, fit the personalized grade model, store only aggregate model data with migration 0054, and let plans and comparisons reuse it by id.
- [Added date filter row](tasks/slices/2026-11-24-added-date-filter-row.md) — Add an absolute Added study-day range to the Browse filter rows and the search grammar as prop:added_day.
- [Strategy to active exam plan](tasks/slices/2026-11-23-strategy-active-plan.md) — Let a compared strategy become the active exam plan by re-evaluating it, superseding the previous plan, and keeping the policy through replans.
- [Sibling pin reconciliation to optimizer SLICE-14 and fsrs-full 0.4.1](tasks/slices/2026-11-23-sibling-pin-0-4-1.md) — Move the app's audited sibling pins to optimizer 4dfc53c and fsrs-full 5e3910e (0.4.1), raise the dependency floor, and refresh the lock and CI variables.
- [Manual rolling replan from real reviews](tasks/slices/2026-11-23-rolling-replan.md) — Build a ProgressLedger from review logs and expose an explicit rolling-replan endpoint and pane action; completed reviews are never replayed, and the plan stays advisory.
- [Reset-safe review sequences](tasks/slices/2026-11-23-reset-safe-review-sequences.md) — Allocate review-log sequence past the stored maximum so Reset can be reviewed again, make undo reset-aware, and replay only the current episode when rescheduling.
- [Planner scenario controls](tasks/slices/2026-11-23-planner-scenario-controls.md) — Expose per-date and total attempt caps, allowed and blackout dates, and new-card alignment; keep review-time caps hidden per optimizer ADR-0034.
- [Advisory plan staleness](tasks/slices/2026-11-23-plan-staleness.md) — Store a stable content fingerprint with each plan and report stale plans when the current cards, presets, settings, or scope differ; the user replans explicitly.
- [App-side personalized grade-model opt-in](tasks/slices/2026-11-23-personalized-grade-model-optin.md) — Wire the optimizer's explicit grade-model opt-in through the plan and comparison requests, return the selection disclosure, and show the generic/experimental notice in the Exam planner.
- [Per-date attempt caps](tasks/slices/2026-11-23-per-date-caps.md) — Expose YYYY-MM-DD=count per-date caps in the planner, validate and forward them, and return 422 for a sparse map instead of 500.
- [Explicit optimizer session](tasks/slices/2026-11-23-optimizer-session.md) — Add the optimizer session mode: today's plan queue, typed fallback, and an all-attempt daily cap enforced alongside preset claims through ReviewService.
- [Optimizer cadence, day rollover, and session budget](tasks/slices/2026-11-23-optimizer-cadence.md) — Refresh a stale or empty plan once on start, roll an expired optimizer session into today's plan, and show the attempt budget and next planned cards.
- [Opt-in automatic mid-review rollover](tasks/slices/2026-11-23-opt-in-auto-rollover.md) — Add a default-off profile setting and a shell controller that ends an expired exam session, refreshes once, and starts today's session during review.
- [Graded-card pause](tasks/slices/2026-11-23-graded-card-pause.md) — Turn the optional Next card gate into a pause on the graded card: its back and statistics stay on screen until Next card, the hidden-front screen is retired, and Undo grade becomes menu-only.
- [Read-only four-policy comparison](tasks/slices/2026-11-23-four-policy-comparison.md) — Add a read-only compare endpoint and planner section showing the four policies, the primary E_D − E_B, uncertainty, and allowed-versus-used budgets.
- [Read-only four-policy shadow comparison](tasks/slices/2026-11-23-exam-optimizer-shadow-comparison.md) — Expose compare_for_user over the app snapshot so the four-policy comparison can run without a route, pane, persistence, or review-path change.
- [Read-only fsrs-exam-optimizer adapter](tasks/slices/2026-11-23-exam-optimizer-adapter.md) — Add the optimizer as an editable dependency behind one app-owned adapter that builds read-only snapshots and scenarios; Gate 2 proves a valid snapshot and a feasible greedy plan with zero writes.
- [Calibration readiness report](tasks/slices/2026-11-23-calibration-readiness.md) — Build reset-safe observations from review logs and write a read-only readiness report; real fitting stays gated on the optimizer's SLICE-07B decision.
- [Calibration observations export](tasks/slices/2026-11-23-calibration-export.md) — Write a local-only, read-only calibration observations artifact (schema 1), expose it through the readiness CLI, and defer the grade_model seam.
- [App consumption: persisted grade-model provenance](tasks/slices/2026-11-23-app-consumption-provenance.md) — Stamp model provenance on activated exam plans with migration 0053, add the comparison opt-in checkbox, replace the stale real-fitting refusal copy, and move the optimizer pin to c6ada86.
- [Advisory exam-plan mode](tasks/slices/2026-11-23-advisory-mode.md) — Show a re-validated next card and budget in the plan read; normal queue, submission path, one-active-card rule, and preset limits stay unchanged.
- [Advisory exam plan store, API, and pane](tasks/slices/2026-11-23-advisory-exam-plan-store.md) — Persist immutable optimizer results in exam_plans, expose /v1/exam-plans, and add an Exam planner pane; plans stay advisory and never change queues or scheduling state.
- [Retire exam_revision and the old exam planner](tasks/slices/2026-11-22-retire-exam-revision.md) — Remove the exam_revision dependency, planning tables, /v1/plans API, Planner pane, and plan-driven Study Mode state; keep RSD and a dormant Exam option; bump the schema to 48.
- [Profiles panel](tasks/slices/2026-11-22-profiles-panel.md) — Open profile management as a dockable middle-pane panel from Home and the command palette; retire the floating profile window.
- [Shared search fields](tasks/slices/2026-11-21-shared-search-fields.md) — Use one shared grammar + meaning search field component in Browse and Quick Search; Quick Search stays an always-live launcher, and the fields stretch to the available width.
- [RSD: retention at a specific date](tasks/slices/2026-11-21-rsd-retention-at-specific-date.md) — Add the RSD Browser column and date-first RSD filter row, carried as a derived scope filter through counts, facets, exports, sessions, and saved searches, with a per-card cache.
- [Exact tag filter](tasks/slices/2026-11-21-exact-tag-filter.md) — Make tag: match only the tag or child tags, add tagexact: for one tag, and add a Tag filter row with Include child tags.
- [Browse filter row builder](tasks/slices/2026-11-21-browse-element-filter.md) — Replace the element-filter modal with a docked, collapsible row builder: rows AND, categorical values are visible chips, Include/Exclude is one toggle, and saved filters reuse saved searches.
- [Semantic index auto-maintenance](tasks/slices/2026-11-20-semantic-index-maintenance.md) — Maintain the semantic index from the workbench while idle, with write-through saves, explicit large builds, a Browser dialog, and a hash-only status read.
- [Profile list sort order](tasks/slices/2026-11-20-profile-sort-order.md) — The Profiles window and picker keep the current profile first and sort the rest case-insensitively A–Z, ignoring last-used time.
- [Profile action modal dialogs](tasks/slices/2026-11-20-profile-modal-dialogs.md) — Switch, create, rename, password, delete, erase, and remove profile actions now use one shared floating modal frame across every surface.
- [One-step review undo](tasks/slices/2026-11-20-one-step-review-undo.md) — Let the reviewer undo its latest grade: restore the card exactly, remove the review everywhere, return the session item, reset the presentation, and reverse an automatic leech side effect (schema 46).
- [Expanded theme gallery](tasks/slices/2026-11-20-expanded-theme-gallery.md) — Add ten dark and ten light palettes adapted from popular editor and Obsidian themes, grouped into More dark and More light, each solved to WCAG AA.
- [Tab/Pipe delimited transfer grammar](tasks/slices/2026-11-20-delimited-transfer-grammar.md) — Restrict delimited fields to Tab or Pipe, make comma the tag separator with quoting, share the tag codec across the UI, and remove the tag-separator option.
- [Capture shortcuts](tasks/slices/2026-11-20-capture-shortcuts.md) — Add ==answer|hint== cloze sugar and question::answer splitting to Fast Add and the note editor, with guarded type switching, undo, and profile-local toggles.
- [Browse filter sidebar stack and full tree](tasks/slices/2026-11-20-browse-sidebar-stack.md) — Remove the tag-tree cap, make the Browse sidebar a single-scroll accordion with sticky headers, and add collapse-all to both sidebars.
- [Browse whole-match selection](tasks/slices/2026-11-20-browse-match-selection.md) — Add Select all matching across pages within the 50/100/200-row table, with a 2,000-row fetch cap, whole-set actions, and corrected page-size help.
- [Import/export redesign](tasks/slices/2026-11-19-transfer-redesign.md) — Deliver the unified Import/Export surface, shared positional CSV engine, import reports, notes/cards table exports, UWorld .fszc v2 with app export, and partNN atomic split sets.
- [Import/export redesign foundation](tasks/slices/2026-11-19-transfer-redesign-foundation.md) — Verify the ADR 0153–0155 transfer baseline and record ADRs 0156–0157 for the unified transfer surface, mixed CSV, reports, table exports, UWorld v2, split sets, and atomic set import.
- [Retire Notes JSON and full-metadata CSV](tasks/slices/2026-11-18-retire-notes-json-and-full-metadata-csv.md) — Remove the legacy Notes JSON import and full-metadata CSV export, including the legacy CSV GET, and update the client, workbench menus, tests, and docs.
- [Q&A delimited import/export](tasks/slices/2026-11-18-qa-delimited-import-export.md) — Q&A CSV/TSV with advisory file headers, a drag/drop mapping preview, deck scopes, deck-path creation, and UI retirement of Notes JSON and full-metadata CSV.
- [Deck archive (.fszd) and split sets](tasks/slices/2026-11-18-deck-archive.md) — A scoped section archive for a deck subtree or note set, with full/fresh modes, media, auto/restore/merge import, and independent split parts.
- [Cards and notes Recycle Bin](tasks/slices/2026-11-18-content-recycle-bin.md) — Add a separate Recycle Bin panel for deleted notes and cards, batch restore, and user-confirmed permanent delete that erases review history (schema 45).
- [Last-profile lifecycle and never-empty registry](tasks/slices/2026-11-17-last-profile-lifecycle.md) — Deleting, erasing, or forgetting the last desktop profile now creates and opens a new empty Default, and the registry remains profiles.json.
- [Full collection export/import (.fsz)](tasks/slices/2026-11-17-full-collection-export.md) — Add a media-inclusive section-based .fsz collection archive with full and fresh modes, restore/merge import, and media descriptions.
- [FSZC record and entry caps](tasks/slices/2026-11-14-fszc-record-cap.md) — Raise the per-container FSZC limits to 20,000 entries and 10,000 records, with mirrored splitter and exporter checks.
- [Adaptive embedding provider policy](tasks/slices/2026-11-14-adaptive-embedding-policy.md) — Measure CPU vs GPU once per hardware fingerprint, use CPU for queries and GPU for indexing when faster, and cache the result.
- [Workstream policy and guard tests](tasks/slices/2026-11-13-workstream-policy.md) — Workstream delivery policy, ownership register, scoped verification, and migration, panel-import, and ownership guards.
- [Review-log identifier BLOBs](tasks/slices/2026-11-13-review-log-id-blob.md) — Store review-log identifiers as 16-byte SQLite BLOBs across the three connected tables, with exact migration, downgrade, and ordering checks.
- [Review-log compact storage](tasks/slices/2026-11-13-review-log-compact.md) — Epoch-microsecond timestamps, integer study days and retention codes, and a merged daily-statistics index for review logs, with a lossless migration and downgrade.
- [Review-log benchmark harness](tasks/slices/2026-11-13-review-log-benchmark.md) — Deterministic review-log fixture, dbstat storage measurement, query-plan and p95 benchmark, compare gates, and UUID-closure report.
- [Release environment verification](tasks/slices/2026-11-13-release-environment-verification.md) — Installer and WebView2 restore drill results, the first real GitHub Actions runs, and the two platform defects they exposed and fixed.
- [Panel self-registration](tasks/slices/2026-11-13-panel-self-registration.md) — One definition per panel, a glob-built registry, derived panel types, and layout-schema and import-boundary guards.
- [Integration and release gate](tasks/slices/2026-11-13-integration-release.md) — Final gates for the workstream, E2E, documentation, panel, and god-file program, including the serial-run outcome and the stale auth spec fix.
- [GPU embedding execution provider](tasks/slices/2026-11-13-gpu-embedding.md) — Semantic retrieval prefers a GPU ONNX provider and falls back to CPU; the Windows desktop backend ships the Windows ML runtime.
- [God-file pilots](tasks/slices/2026-11-13-god-file-pilots.md) — Behavior-preserving extraction of the browser read model, Browse cell/tree helpers, and Note Editor draft helpers.
- [Generated documentation](tasks/slices/2026-11-13-generated-documentation.md) — YAML front matter across docs, generated indexes and delivered log, append-only slice records, and a docs:check gate.
- [E2E worker isolation](tasks/slices/2026-11-13-e2e-worker-isolation.md) — One API and temporary library per Playwright worker, a DEV-only browser base override, fresh request contexts, split specs, and a 281-test parallel suite.

## Archive

- [Documentation Archive](archive/README.md) — Historical plans, handoffs, and closed work records; read only when tracing an earlier decision.

<!-- docs-index:end -->

## Maintenance

- Adding, moving, or deleting a Markdown document under `docs/` requires front matter and
  then `pnpm docs:generate`; the documentation test fails on an unindexed file.
- The region between the two `docs-index` markers and the generated indexes
  (`docs/decisions/README.md`, `docs/archive/README.md`, and `docs/tasks/delivered-log.md`)
  are not edited by hand. `pnpm docs:check` fails when they are stale.
- Adding an ADR requires a file in `decisions/` with front matter; the generator adds the
  index row.
- A delivered slice adds a record under `tasks/slices/YYYY-MM-DD-<slug>.md`; never edit a
  delivered record.
- Adding or renaming a help topic requires the `docs/help/<topic>.md` file and the matching
  `HelpTopic` value in `apps/workbench/src/shell/help.ts`.
- `CLAUDE.md` is capped at 200 lines (target 180). Task-specific behavior belongs in the
  owning architecture document plus a routing-table row, not in `CLAUDE.md`.
