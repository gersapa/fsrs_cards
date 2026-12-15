---
title: "Testing and Verification"
summary: "Test layers, local gates, per-area expectations, E2E operations, and reporting."
status: "Operational"
date: "2026-11-12"
---

# Testing and Verification

- **Status:** Operational test map: layers, local gates, per-area expectations, and E2E
  notes. Governance remains the process authority; the canonical release sequence lives in
  `docs/tasks/slice-roadmap.md`.
- **Date:** 2026-11-12

## Layers and locations

- **Backend:** pytest under `apps/api/tests/`. `tests/` holds health, snapshot, and
  architecture checks; `tests/integration/` covers database and HTTP flows;
  `tests/unit/` covers pure logic. Database-backed tests build a temporary SQLite library by
  running Alembic; the gated PostgreSQL suite runs only when `TEST_POSTGRES_URL` points at a
  dedicated database.
- **Contract gate:** the `fsrs_core.testing.contracts.run_store_contract()` suite from
  `fsrs-full` is the gate for the persistence adapter, alongside SQLite-specific concurrency
  and round-trip tests.
- **Architecture gates:** import boundaries (`test_import_boundaries.py`), documentation
  integrity and generated-output currency (`test_documentation.py`, `pnpm docs:check`), a
  single migration head (`test_migration_heads.py`), the workstream ownership register
  (`test_ownership.py`), the workbench panel-import boundary
  (`apps/workbench/tests/panelImports.test.ts`), and panel registry completeness/layout
  parity (`apps/workbench/tests/registry.test.ts`).
- **Frontend:** Vitest for layout, registry, events, commands, backend config, auth
  precedence, session storage, CSV headers, statistics visibility, scoped export helpers,
  shared selection/intent modules, client token/backup plumbing, theme choice/storage,
  WCAG AA contrast for every theme token pair (`tests/themeTokens.test.ts`), and Browse
  filter-pane width normalization/storage (`tests/filterPane.test.ts`).
- **End-to-end:** Playwright local-mode flows (`pnpm workbench:e2e`) with one API process
  and temporary library per worker, plus hosted register/login (`pnpm workbench:e2e:auth`).
- **Desktop:** `cargo check` / `cargo test`, `pnpm desktop:smoke`, and manual WebView2
  checks; `pnpm desktop:bundle` builds the unsigned installer.

## Local gates

The everyday gate commands are in [CLAUDE.md §Commands](../CLAUDE.md#commands); the full
list is [below](#command-reference). This page describes what the gates cover. The retrieval
benchmark stays here because it is a testing tool, not a gate:

```powershell
cd apps/api; uv run python scripts/benchmark_retrieval.py --notes 10000 --queries 20
```

The full release sequence (migrations round-trip, desktop build/smoke/bundle, both E2E
suites, Rust tests) is in `docs/tasks/slice-roadmap.md`. Run it before declaring a slice
complete.

Desktop startup can be profiled without changing behavior: set `FSRS_BOOT_TRACE=1` on the
sidecar to log `boot_phase` JSON lines to its stderr (the Rust shell appends them to
`api.log`). `python scripts/measure_real_profile_startup.py --profile <profile-dir>
--exe <frozen backend> --model-dir <model-dir> --repeats 5 --out <result.json>` measures
launch-to-`ready` on a copy of a real profile, per phase, and nulls the copied backup
destinations so it can never write to a real backup folder.

## Command reference

`CLAUDE.md` repeats the everyday subset for convenience; this section is the canonical full
list.

Backend, from `apps/api` (Python 3.11 pinned in `.python-version`, managed with `uv`):

```powershell
uv sync                                       # backend + both editable siblings
uv sync --group build                         # add PyInstaller for the desktop backend
uv run alembic upgrade head                   # create/upgrade data/library.sqlite
uv run alembic downgrade base                 # migration round-trip (then upgrade again)
uv run pytest                                 # full backend suite
uv run pytest tests/test_health.py            # one file
uv run ruff check .
uv run mypy src
uv run uvicorn fsrs_cards_api.main:app --reload --port 8000
# hosted/PostgreSQL work, also from apps/api
uv sync --extra postgres
$env:TEST_POSTGRES_URL = "postgresql+psycopg://user:pass@127.0.0.1:5432/fsrs_cards_test"
uv run pytest tests/integration/postgres
python ../../scripts/prepare_deploy_context.py      # stage Docker build context
docker compose -f ../../deploy/docker-compose.yml up --build -d
```

Root orchestration (`pnpm`; pnpm 10 is required because Node 26 does not bundle Corepack):

```powershell
pnpm install
pnpm ci:backend         # local PR gate: ruff + mypy + pytest
pnpm ci:frontend        # local PR gate: client/workbench typecheck + tests + build
pnpm ci:postgres        # gated PostgreSQL suite; needs TEST_POSTGRES_URL
pnpm api:dev            # alembic upgrade head, then uvicorn on an allocated port
pnpm openapi:export     # write docs/contracts/openapi.v1.json
pnpm client:generate    # openapi-typescript -> generated schema.d.ts
pnpm client:typecheck
pnpm client:test
pnpm workbench:dev      # Vite on an allocated port, /api proxied to the dev API
pnpm workbench:test     # Vitest
pnpm workbench:typecheck
pnpm workbench:build
pnpm workbench:e2e      # Playwright local-mode flows; install Chromium once
pnpm workbench:e2e:auth # Playwright hosted register/login
pnpm desktop:dev        # Tauri window (starts the workbench dev server; API first)
pnpm desktop:check      # cargo check
pnpm desktop:build      # tauri build --no-bundle (compile check only)
pnpm desktop:backend:build  # PyInstaller one-dir backend
pnpm desktop:smoke      # frozen backend: readiness, token, schema, revision simulator job, shutdown
pnpm desktop:bundle     # workbench + backend + unsigned per-user NSIS installer
```

The dev launcher prints the URLs it chose. API, workbench, and stack modes allocate
ports by binding to 0, but desktop dev derives its web port from the worktree path:
WebView2 scopes `localStorage` by origin, so a fresh port on every launch would wipe
browser-local state, including assistant API keys, layout, and saved searches. A
worktree therefore keeps one desktop origin across restarts; a second concurrent
launch falls back to a free port.

## Contract changes

Edit the API → `pnpm openapi:export` → `pnpm client:generate` → `pnpm client:typecheck` →
`pnpm client:test`. A backend test fails when the committed snapshot is stale. Never
hand-edit `packages/api-client/src/generated/schema.d.ts`.

## Per-area expectations

- **Identity:** password hashing and strength, fixed-window rate limiting, email
  normalization, register/login/me/logout, duplicate/weak/inactive/expired/revoked cases,
  rate-limit rollover, reset-password revocation, local-mode rejection, migration `0008`,
  and the gated PostgreSQL identity suite.
- **Desktop profiles (ADR 0118):** `tests/integration/profiles/` covers status while
  locked, `423 profile_locked` on business endpoints, unlock wrong/right, rate limiting,
  set/change/remove password (8-character local minimum), rename gating, delete
  preparation (archive outside the profile, inside-profile refusal, wrong password,
  unprotected prepare, authorization contents), launch-token enforcement, and hosted-mode
  route absence. `profiles.rs` covers the registry round-trip, duplicate/unknown-version
  rejection, `.bak` recovery, orphan-folder rebuild, legacy migration and snapshot
  failure, interrupted-migration recovery, delete-authorization token/expiry/path
  checks, and the never-empty removal plan (last-profile replacement, active/inactive
  transitions, unknown profile, empty-registry startup). `backend.rs` covers the removal
  orchestration: archive failure, folder-removal failure, replacement-folder creation
  failure, save retry, and the replacement Default for delete/forget. `window_state.rs`
  covers per-profile placement round-trips and deletion, corrupt or unknown state files,
  and fitting saved bounds to connected monitor work areas. Workbench Vitest
  covers profile name validation, active/last-used sorting, avatar initials/colour,
  switch/delete/erase/remove warning text (including last-profile replacement), exact
  typed-name matching, password minimum and current-password validation, profile-scoped
  storage prefix/isolation/clear, the one-time legacy migration, Fast Add key folding,
  floating-window remembered-size parsing, and a source-usage guard that allows raw
  `localStorage` only in device-level modules and the storage seam. Admin `rename` is
  covered for an unprotected inactive library and for refusing a protected one. The
  floating Profiles window and the shared profile action dialogs are typechecked/built but
  have no jsdom component test. Profile switching, sidecar restart, migration, and folder
  deletion are Tauri-only; the browser E2E suite hides profile controls, so those paths
  require the packaged manual drill (Home → Profiles, upgrade with legacy data,
  create/switch, set password, restart/lock, wrong password, unlock, rename active and
  inactive, delete with archive, remove a missing folder, erase, delete/erase/forget the
  last profile and verify a new Default opens). The drill also checks each action dialog:
  Cancel, Escape, and backdrop click dismiss; busy disables dismissal; validation errors
  stay inside the dialog; focus returns to the trigger. A Playwright Tauri IPC shim remains
  future work.
- **Activity bar and sidebar:** every icon selects/switches or collapses/expands only the
  contextual sidebar; the middle pane and scopes are unchanged by icon clicks; the active
  icon stays current while collapsed; a collapsed state and activity survive reload; the
  Notes shortcut uses `aria-pressed`; each activity sidebar's explicit **Open <panel>
  panel** action opens/focuses exactly one panel without duplicates; Decks' **Open
  Overview panel** preserves scope while **All decks** resets it; the deck menu's **Open
  deck summary** reaches `deck-summary`. Playwright coverage lives in `shell.spec.ts`,
  `browse.spec.ts`, and the shared `e2e/support/activity.ts` helpers.
- **Decks sidebar and query scopes:** stack defaults, persistence, caps/redistribution,
  mandatory sections, and the one-open invariant; the SRS-only Study Mode label; Browse
  search intent take-once; tag tree counts; Overview query counts,
  log/heatmap scoping, no-match and invalid-query cases; descendant-tag ad-hoc queues
  versus exact `scope.tag`; the virtual **All decks** row's placement, totals, active
  state, real-deck deselection, tag/Today non-highlight, reload default, and exclusion
  from `[data-deck-row]`; and Playwright coverage for the action list/focus, section
  collapse and splitter drag/reload, portaled deck menus, tag filtered summary plus
  sessionless Standard/Forced/Cram Study Now, Today's filtered summary/ad-hoc path, the All due / Due today /
  Overdue partition (counts match the three queries; `all_due = due_today + overdue`;
  new, suspended, and buried cards excluded), the All due tooltip, and
  deck/pinned/tag/Today right-click **Open in Browser** actions, pin undo/redo from the
  row and section menus, and the retired deck cog.
- **Quick Search:** the new `quick-search` panel type and layout acceptance, preference
  defaults/clamps/subscription (rows 1–20, default 10), card and semantic row normalization
  including the plain-text primary/secondary projection,
  range selection and card-id de-dupe, retrieval adapter capability/error handling,
  type-ahead Browser search, exact match totals with **Show more** expansion and the Browser
  handoff, sessionless Standard/Forced/Cram Review from selected cards, hover delay/size/0-off behavior, the
  preview's right-edge alignment with the search box, semantic availability and Index-now
  progress, and the deck typography/no-duplicate-header checks.
- **Browse drag updates:** drag planning and no-op pruning, confirmation defaults,
  clamping, and threshold rules, the 50-entry undo/redo history transitions, forward and
  inverse request bodies, atomic flag/deck restore with mixed prior state, tag removal
  with hash/revision monotonicity, deleted-deck 404, and Playwright coverage for
  confirmation Cancel/Continue, toolbar and inline undo/redo, keyboard history, and the
  reload reset. The meaning layer is covered by the `note_ids` browser-filter contract test,
  the profile preference normalization test, and Playwright coverage that gates the icon on
  retrieval availability, checks the four toolbar tooltips, indexes on demand, projects a
  semantic note hit onto its card rows, and confirms the sidebar is inert until semantic
  mode is turned off. Search settings cover the `fsrs-cards.search.v1` defaults/clamps/
  subscription, the retrieval limit 100 and `min_score` contract, relevance ordering over
  ordered `note_ids` (SQL and Python paths), the Match column, semantic scope and minimum
  similarity in Playwright, the browser-search Settings fields, and the Quick Search full
  list handoff. The pinned filter covers its profile preference normalization/subscription,
  `combineFilters` grouping with OR/negation, the menu Pin/Unpin state, and Playwright flows
  for pin → clear → rows stay, text typed inside the pin, unpin back to the box, reload
  persistence, a sidebar click changing the pin, and semantic search carrying the pin as the
  retrieval filter. The section-title split covers chevron-only collapse and a title click
  that clears the query and pin (a no-op when already unfiltered). The sidebar's
  multi-select parser (`sidebarSelection.test.ts`) covers same-facet OR, cross-facet AND,
  exclusion polarity and Untagged, Today buckets, quoting and `is:`/`notetype:` aliases,
  opaque clauses, canonical serialization and round-trip, toggle/replace/range operations,
  and case collisions. Playwright covers Ctrl/Alt toggles and moves, a plain reset, typed
  queries re-deriving the checks, opaque text surviving a click, Shift ranges inside one
  section plus the cross-section fallback, the pinned layer's checks, and Untagged exclusion
  including `aria-pressed="mixed"`, the struck-through label, and semantic-mode disabling.
- **Browse menu:** pure menu-model tests for category order, selection/count-driven
  enabled states, checked search/view/editor states, planned `soon` items, submenu
  contents (flags, priority, retention, columns, sort, saved searches, layout, export), and
  focus navigation; shortcut-resolver tests for the Alt-safe chords, browser-reserved
  keys, editable targets, AltGr, and repeats; filter-sidebar preference normalization.
  Playwright `e2e/browse-menu.spec.ts` covers opening and keyboard traversal, select/invert,
  sidebar and column toggles, sort and editor layout, tag and deck dialogs with API checks,
  mark, card info, disabled planned items, Go navigation, shortcuts, and a detached popout
  that keeps its menu and row menu in the popup window.
- **Browser Change Note Type:** the shared `noteTypeChangeBlocked` rules are unit-tested
  for ordinary, Multiple Choice, multi-answer, and Image Occlusion sources; the row and
  Notes menus enable the action for the whole selection. Playwright
  `e2e/browse-note-type.spec.ts` converts two selected notes from a duplicate type to the
  target type, checks the API rows and the Note Types sidebar count, verifies a blocked
  Image Occlusion target disables the confirm, and converts a 51-note whole-match selection
  from the row menu while checking its context heading and bulk enabled states.
- **Browse filter row builder:** pure tests for row normalization (an empty draft stays
  empty, duplicate or missing row ids regenerate), validation, and fragment composition;
  Playwright `e2e/browse-element-filter.spec.ts` covers removing the first row with four
  rows present, deleting every row to the zero-row empty state, Apply clearing only the
  row-generated group, the empty draft surviving a reload, and Clear emptying the rows.
- **Browse columns, thumbnail, and reschedule:** pure tests for the ordered column model,
  short/long labels, formatting of retention/interval/first-last/reviews/postponed/
  retrievability/difficulty/ED/time, the Due cell's `—` for new cards and its state tones
  (learning, relearning, due today, overdue), the mixed Due.date rule (clock time only for
  learning/relearning due today, calendar date otherwise) and its exact-instant tooltip,
  the Due.date/Due.days display mode and its
  storage default, the Priority.labels/Priority.numbers display mode and nearest-label
  mapping, note-average priority and its tooltip, width
  clamping/persistence (Sort Field fill and 12ch/3ch/4ch floors, Tags and note-field
  columns at 20ch, old-default migration), every column being removable (including zero),
  field-column insertion and lookup, pinned-column fallback/storage, and the Note GUID
  and Card ID columns being available but hidden by default. The browser row payload
  carries the note `guid` (joined from `notes`). Playwright
  `browse-identifiers.spec.ts` enables both columns from the header chooser, checks the
  row values, and reads the row menu and Card info copies from the clipboard. The plain-text
  cell projection (`fieldDisplayText`: media-link labels, image alt text, HTML/entity
  removal, whitespace collapse, literal `_`/`*` preserved) has its own tests.
  Reschedule math
  tests cover the `d/w/m/y` parser, relative-due formatting, study-day label arithmetic,
  per-card postponed/advanced/unchanged classification, and priority-sorted spread.
  Backend integration covers the projection metric columns, the retention chain, review-log
  aggregates, priority averages, every new sort key including `none`, `field:<name>`, and
  the `due` sort's new-cards-last partition,
  and the reschedule endpoint (absolute target, per-card classification, new-card refusal,
  past-target refusal, counter growth for postponed only, unchanged FSRS state). Playwright
  covers the default column order, the Due.date/Due.days switch with the Due cell's
  exact-time tooltip and its width-preserving
  reload persistence, the Priority.labels/Priority.numbers switch with the same width
  guarantee, right-click header
  chooser, Fields submenu and sortable field columns, header toggles, drag/keyboard width
  changes and reset, the measured full-content minimums (deck breadcrumb, Tags and field
  columns at 20ch) and the empty table and restore, pin/scroll/unpin, the 3ch/4ch
  minimums, and the configurable-delay (200–2000 ms, default 800) cursor-anchored
  answer-side thumbnail — 20 px right of the pointer,
  content-fit height under a 4:3 cap, right-edge right → below → left fallback that never
  opens above the pointer — with dismissal, plus postponed counts from the Browser
  Reschedule dialog. `tests/searchPreferences.test.ts` covers the delay default, clamps,
  rounding, round-trip, and loading preferences saved before the field existed. The placement rules have pure unit tests (`previewPosition.ts`), and
  `tests/hoverPreviewOwner.test.ts` covers the single-preview registry (claim, stale
  release, re-claim, unsubscribe, current-owner check); Playwright covers the render-time
  ownership gate indirectly through the single-thumbnail checks. Playwright also checks
  that opening the editor with Enter, clicking a row, hovering across rows (never more
  than one preview), deleting the hovered card (immediate dismissal before the refetch),
  cancelling a pending reveal with Escape or a keyboard activity switch, and closing the
  pane all dismiss the thumbnail; Quick Search checks click and Review dismissal.
  The Review card menu exposes Reschedule and keeps it disabled for new cards.
- **Browse table virtualization (ADR 0220):** `tests/rowWindow.test.ts` covers the pure
  window math — zero/NaN/negative input, empty pages, pages shorter than the viewport,
  fractional row heights, overscan clamping, the top/bottom spacer invariant, reveal
  above/below/inside, short-content clamping, and the roving fallback when the logical
  row leaves the window. Playwright `e2e/browse-virtualization.spec.ts` mocks a 1,000-row
  page and asserts a bounded rendered `tbody tr[data-card-id]` count with
  `aria-rowcount=1,001`, scrolling changing the first rendered id, Home/End/PageDown
  revealing and focusing the expected `aria-rowindex`, right-click, hover preview, a drag
  from a scrolled row, `Select all` over the whole page, and the toolbar count. Pager,
  drag, note-type, quick-search, and search specs use the windowed DOM
  (`tbody tr[data-card-id]`, `aria-rowcount`, pager text) instead of counting rows.
- **Review card actions and floating Deck Options:** `tests/cardActionsMenu.test.ts`
  covers the Card/Note/Deck/Media tab order and keyboard wrap, and
  `tests/floatingWindowGeometry.test.ts` covers initial placement, minimum sizes, and
  move/resize clamping. Playwright `e2e/card-actions.spec.ts` drives the four tabs and
  their actions; `e2e/review-deck-options-window.spec.ts` checks the Deck → Options
  floating window, drag/resize, ×/Escape close, the timer restart, the answer-side reset,
  and re-serving an answered multiple-choice presentation.
- **Pronunciation helper (ADR 0234):** `tests/pronunciation.test.ts` covers voice
  selection by language and fallback, and the pre-playback pause;
  `tests/pronunciationPreferences.test.ts` covers default, normalization, and rate/pause
  clamping; `tests/pronunciationPlayback.test.ts` covers one shared audio owner, per-pane
  cancellation, and stale-request invalidation. Backend `tests/unit/pronunciation` covers
  text normalization including the 500-code-point cap, the catalog (including the speaker
  in the version), the cache, custom-word parsing/matching, and the stress-boundary
  syllabifier; `tests/integration/pronunciation` covers status, synthesis, custom-word
  save/list/delete/spacing, errors, and user scoping.
- **Auto Advance (DO-9):** `tests/autoAdvance.test.ts` covers reveal versus reminder on
  the question side, the recognition-card no-reveal rule (including free-recall multiple
  choice), and each answer action's rating; Show Reminder never rates.
- **Optional Next card pause (ADR 0189):** `tests/reviewPreferences.test.ts` covers the off
  default, the versioned key round-trip, boolean-only normalization, malformed storage,
  subscribe/unsubscribe, and a throwing storage that keeps the choice for the mount.
  `tests/reviewNavigation.test.ts` covers the Escape hierarchy (question side →
  Overview, answer side → question side, peek/overlay/pause handling). Playwright
  `e2e/review-next-card.spec.ts` checks that the default-off flow is
  unchanged, a Settings change applies to an already-open Review pane without hiding the
  card on screen, a rating leaves the graded card's back on screen until Next card and Next
  shows the following front directly (no hidden-front state, no `review-next-gate`), the
  Stats pane keeps showing the graded card's refreshed history during the pause and
  switches to the next card on Next, Undo grade is menu-only (no header control) and
  reachable during the pause, the last card of a set pauses too, Space/Enter reveal, rate,
  and advance, the pause wait is excluded from `duration_ms`, a presentation is served when
  the card is shown, and closing the floating Deck Options window returns to the
  card. `e2e/review-return-overview.spec.ts` covers Review opening on the card, front
  Escape returning to the Overview for the deck without a log, the previous-scope **Back**,
  the answer-side cancel, a grade plus Escape returning to the Overview and the end screen,
  the Overview current-session block and **Open review**, an answered multiple-choice
  presentation being re-served, and overlays consuming Escape first.
- **Keyboard shortcuts:** `tests/keyboardShortcuts.test.ts` covers the grouped active
  bindings (including Alt+B for Bury card), the configured rating keys, and the
  placeholder classification of the card, note, deck/media, and assistant menu actions.
  `tests/reviewShortcuts.test.ts` covers the bury, copy, history, and scroll resolvers:
  key and physical-code matching, modifier/AltGraph/IME rejection, and text, media,
  dialog, and menu targets keeping the key. Playwright `e2e/review-shortcuts.spec.ts` checks the rating-key bindings and
  Space/Enter, **Alt+B** burying on the front, after **Show answer**, and during the
  paused **Next card** step (verified through the card's burial endpoint, with reveal
  restoring focus to the review surface), **E** opening the current note in the Notes
  editor with a rating key set to E winning on the answer side, Settings →
  Keyboard shortcuts listing the active keys and the "Not assigned" placeholders in
  titled sections, and Space starting study from the active Overview pane
  (`e2e/overview.spec.ts`).
- **Browse editor setting:** the editor-pane tests cover the closed default, the legacy
  stored open flag being ignored, and geometry-only persistence. Backend integration
  covers the `browser_settings` default, the nested `browser` PATCH, omitted fields keeping
  the stored value, and the stale-version 409; migration `0037` round-trips the table and
  schema 36. Playwright `e2e/browse-editor-setting.spec.ts` checks the hidden default, the
  Settings checkbox, a fresh Browser opening with the pane, and the pane toggle recording
  the account setting.
- **Fast Add:** pure model tests for eligible-type resolution (basic types with optional
  extra fields and cloze types whose non-cloze fields are optional; skips Multiple Choice
  and types with required extra fields), the marked-type selector
  and its all-compatible fallback, ordinal and template-field mapping, question-only and
  cloze-deletion validation, cloze ordinal/insertion helpers, tag parsing/merge/removal,
  deck precedence and stale ids, the exact create payload, keyboard action mapping
  (Ctrl/Cmd+Enter, Shift, Escape, composition, repeat, AltGr), per-profile draft isolation,
  the user-scoped last-deck and last-type keys, the 100-neighbour suggestion request,
  suggestion gating, and the shared captured-selection insertion and media-reference
  stripping helpers. The capture-shortcut suite adds `captureSyntax.test.ts` (cloze sugar,
  hints, ordinals, protected ranges, split and escape rules), `fastAddCapture.test.ts`
  (auto-switch guards, manual-type fallback, split triggers, answers already present), and
  `capturePreferences.test.ts` (defaults and normalization). Playwright
  `e2e/fast-add.spec.ts` covers icon entry, keyboard-only capture, question-only saves,
  clear-and-refocus, Escape focus restoration and draft retention, auto-grow, empty
  question errors, double-submit protection, the Basic/Cloze selector and remembered type,
  braces-button cloze insertion, missing-deletion errors, `==answer|hint==` conversion with
  the auto-switch and Undo, a visible capture tip and help button, a pasted
  `question::answer`, a multiline standalone `::` line,
  auto-included semantic tags, opt-in chips after typing a tag, the restored included state
  after clearing the tags field, the muted diagnostics for a thin index or unavailable
  search, pasting an image into the question, dropping one into the answer, several images
  in one batch, an unsupported GIF, and Save (including Ctrl+Enter) waiting for an
  in-flight upload. `notes-authoring.spec.ts` covers the editor's new-note Cloze switch and
  a pasted `::` split into the first two fields; `capture-settings.spec.ts` unchecks the
  cloze toggle and verifies the literal `==` text and Basic type.
  `zz-note-types-panel.spec.ts` covers the options
  checkbox, a marked custom type appearing in Fast Add, and an ineligible Multiple Choice
  type staying hidden; `notes-editor.spec.ts` checks the Manage Options checkbox;
  `shell.spec.ts` covers the activity-bar entry and context decks. `fastAddShortcut.test.ts`
  covers Ctrl/Cmd+Alt+N, the rejected browser/app chords (Ctrl+A, Ctrl+Shift+A, Ctrl+N,
  Ctrl+Shift+N), and the repeat, composition, AltGr, and handled-press guards;
  `fastAddEventHold.test.ts` covers the buffered `note.saved` / `cards.changed` /
  `media.changed` release and its capture marker.
  `e2e/fast-add-overlay.spec.ts` opens Quick Add over Review (same card, answer side, and
  focus), Browse (same selection and scroll after the held refresh), Import (same step),
  another modal (Escape closes only Quick Add), and a detached Review window. Backend coverage
  includes Basic create/update with a blank `back`, delimited import of a question-only row, the
  quick-add defaults and per-user overrides, materialization/clone behavior, migration
  0029, import/export, and the `POST /v1/retrieval/suggest` contract, aggregation,
  short-draft, thin-index, unavailable-model, tag/deck cap, per-type minimum-similarity,
  and 100-neighbour-window cases; the settings API and migration 0033 cover the nested
  suggestion settings, defaults, validation, and version compare-and-set. Cloze Back Extra
  is covered by migration `0038`, the content-service answer assertion, the Browser Answer
  column, the preview/quick-add unit tests, and the `notes-editor.spec.ts` Back Extra
  preview flow.
- **Image Occlusion:** backend tests cover one-card-per-group generation, ordinal
  reconciliation across geometry and group edits, the three modes, text/arrow annotations,
  mask color/opacity, per-shape fill, rotation, and text font size in the payload, invalid
  mask documents (including bad fill/font size) and non-media images, and migration
  `0039`. Workbench tests cover mask-document parsing, group ordering, target selection,
  annotations, fill/font-size/rotation round-trip, and preview views;
  `e2e/image-occlusion.spec.ts` uploads a portrait 1170 × 2532 image, checks the six-tool
  Anki rail and mask-toolbar order, the absence of the old grid/snap/options controls,
  Anki's pale-yellow `#212121`-bordered masks, and that the standard note toolbar carries
  the dashboard/table-refresh IO buttons (and Basic does not). It draws and resizes a
  rectangle, rotates it, deletes and undoes, saves, and checks the preview image/mask; the
  rotated mask's screen corners are checked for equal opposite sides and right angles
  (aspect-compensated rotation, not a parallelogram);
  separately pastes and drops an image; verifies grouped selection, select-all, alignment,
  the eye's 1↔0.4 opacity, the three-mode dropdown, tool/zoom keys, Ctrl+wheel zoom,
  Space-drag pan, and the `vector-effect` hairline regression. It also exercises the Fill
  popover (48 basic swatches, native input, custom-palette persistence, hex entry,
  group fill, undo), Anki-style multiline text creation/editing/resize/preview styles, the
  mask-editor toggle (button and `Ctrl+Alt+Shift+M`), Reset restoring the picker on a new
  note, and the note-toolbar icon/active assertions. It also verifies that a saved note
  remounts with its cached image instead of the loading overlay, that the preview card
  image/mask have non-zero size, and that the Review card and the Browser embedded editor
  render the image and masks.
- **Editor tag suggestions:** `tests/tagSuggestions.test.ts` covers case-insensitive
  filtering against typed and saved tags plus the append/dedupe rule;
  `tests/tagSuggestionPreferences.test.ts` covers the profile-local default, normalization,
  subscriptions, and unavailable storage. Playwright `e2e/editor-tag-suggestions.spec.ts`
  stubs `POST /v1/retrieval/suggest` to cover the conditional chip row, click-to-add,
  filtering, saving the appended tags, and the Settings toggle hiding the row.
- **AI assistant and retrieval:** proposal creation/approval/undo for note drafts, tags,
  field rewrites, deck trees, and note moves; selection confinement; `content_hash`
  compare-and-set conflicts; the hourly proposal cap; prompt-injection fixtures proving
  injected note text stays data and the bridge has no approval route; malformed-payload
  fuzzing across every proposal endpoint; the retrieval golden set (recall@1/@3 and MRR on
  the deterministic hashing embedder); retrieval index/status/rebuild and filter plumbing;
  exclude-from-search fields omitted from the embedded text and marking the index stale
  when the flag changes (ADR 0083); the search response's exact `matched` count before the
  limit (ADR 0084);
  bulk-job cursor, sizing, persistence, and cancellation boundaries; the on-demand
  `get_current_card` read (tool schema and bounds, consent-off absence, the no-card error,
  and owner isolation in `reviewCardScope.ts`); the on-demand `get_editing_note` read
  (field names, the save-first warning, the no-note error, owner isolation in
  `editingNoteScope.ts`, and a Playwright flow that edits a `basic_user_ai_note` note and
  verifies the drafted `AI Note` proposal); and Playwright flows for Explain, Ask assistant,
  the on-screen card read in plain chat, Related, rewrite → approve, deck proposal →
  approve, and a multi-batch bulk job. `scripts/benchmark_retrieval.py` records ranking latency at 10k and
  50k notes; it is not part of the gate. The adaptive policy is covered by
  `tests/unit/retrieval/test_policy.py`: provider margins, hardware-fingerprint changes,
  cache round-trip/corruption/version refusal, calibration budgets and GPU failure,
  once-only calibration, per-role routing, fallback, and env overrides. The ONNX-gated
  quality tests pin `FSRS_EMBEDDING_PROVIDER=cpu`; `scripts/benchmark_embedding.py` reports
  the active provider and per-text latency, and `scripts/simulate_semantic_searches.py`
  runs the 10,000-search workload; neither is part of the gate. Automatic index maintenance
  is covered by `tests/semanticIndexPolicy.test.ts` (idle, budget, chip, write-through and
  model-change decisions) and `tests/semanticIndexer.test.ts` (fake timers for idle start,
  activity and session pauses, the manual budget, write-through debounce, model change,
  the setting, and the cross-tab lease), with `tests/semanticIndexIntent.test.ts` for the
  dialog handoff; Playwright `e2e/semantic-index.spec.ts` exercises the status chip, an
  idle pass, and the Browser dialog with a manual build. The E2E harness sets
  `__FSRS_SEMANTIC_INDEX_DISABLED__` so existing flows do not race background indexing.
- **Browser search:** the shared corpus in
  `tests/integration/content/search_corpus.py` runs the SQL and Python paths side by
  side (every query, sort, direction, and paging offset) and compares totals, ordered
  card ids, note ids, scoped card ids, and counts on SQLite; the gated PostgreSQL suite
  reuses the same corpus. The mixed corpus also covers case-variant and
  absent-versus-blank fields, multi-tag rows, a cross-note-type `field:text` sort,
  sub-millisecond time averages, and pagination windows around the missing boundary.
  Projection tests check note-level derivation, the migration
  backfill, and a maintenance matrix that mutates notes, tags, decks, and note-type
  fields, then compares the stored `note_search_fields` and `browser_cards` rows with a
  full rebuild. Deterministic guards avoid wall-clock assertions;
  `scripts/benchmark_browser_search.py` records p50/p95 at 30k/100k for Browse and
  counts and is not part of the gate. Match case covers raw/folded text, wildcards, and
  the client query parameter.
- **Review-log storage:** `scripts/benchmark_review_logs.py` builds a deterministic
  146,000-log fixture at an explicit Alembic revision, reports `dbstat` bytes for the
  table and every index, captures query plans and p50/p95 for the daily, retention,
  history, 30-day user-window, and 500-card browser paths, and compares baseline and
  candidate reports. Schema 42 measures 848.12 B/log and 123.83 MB/year at 400
  reviews/day; schema 43 measures 676.06 B/log and 98.71 MB/year; schema 44 measures
  619.79 B/log and 90.49 MB/year. The harness is the gate for review-log compaction
  (ADRs 0142 and 0144); it opens the fixture read-only and never touches the repository
  library.
- **Backups and import:** WAL-inclusive online backups, integrity/schema, naming and
  listing, the 30-minute automatic interval, GFS recent/daily/weekly/monthly selection
  (date, ISO week/year, month, gaps, ties, legacy `daily`), the configured folder, foreign
  `library_id` filtering in shared folders, incremental media manifests/blobs, portable
  folder export/overwrite, read-only file/folder validation (junk, newer schema, another
  library, missing manifest/blob, path traversal, live-set rejection), pre-migration
  local-first snapshots and fallback, maintenance API/auth, Tab-imported cards entering and
  completing a review, malformed delimited rows whose parsed column count differs from the
  header being reported and skipped, Tab/Pipe and Library JSON import/merge, GUID and first-field
  matching, Update/Preserve/Duplicate, the import report registry and full-log download,
  JSON schema-version validation, client backup methods,
  the import-review and Settings-backup Playwright specs (including tier persistence and
  hidden desktop-only actions), and Rust absolute-path/manifest/blob/rollback helpers.
  Import is idempotent for unchanged content under Update.
- **External backup reminder:** pure month-end/leap-year arithmetic and the integer
  half-up snooze table with its 30-day cap; reminder defaults, partial PATCH merge,
  explicit-null clearing, cadence ranges, relative/non-folder default destinations, and
  the valid saved-but-offline parent; migration 0042 defaults/backfill/downgrade; export
  reset for exact and dated modes with failed exports, internal snapshots, restores, and
  the profile-deletion archive leaving the timer untouched; per-user isolation and the
  unsupported-hosted response; the base backup-settings PUT preserving reminder state;
  frontend preset/range helpers and controller notification dedupe across reloads; and
  Playwright coverage for reminder persistence, a mocked due banner, Later/Turn off, the
  no-default Settings hand-off, and the dated export request. The manual desktop drill
  backdates `external_reminder_started_at` and verifies one native notification per due
  occurrence.
- **Scoped export:** JSON by note GUID/ID, Browser search, exact deck, and deck plus
  subdecks (including an empty subdeck); scope metadata; dependency closure (note
  types/prefs, deck ancestors, presets/settings, cards/logs, groups/profiles/sessions);
  unknown or deleted notes (422); empty scopes; unchanged collection output; scoped JSON
  restore/merge; full and simple delimited export (search, note IDs, note type, Tab/Pipe
  delimiter, comma tag lists with quoted commas and quotes, raw Multiple Choice values,
  header-only no-match); and the client POST bodies.
- **Graphics statistics:** the report contract for every section and scope, deck/search
  filtering, all range parameters, Settings visibility storage, the six tab definitions and
  counts, every graph in its tab, range changes, Alt+Left/Right and drag-and-drop
  reordering, active-tab and per-tab order persistence, empty tabs, reload persistence,
  search narrowing, and Clear.
- **Sessions:** exact ordering keys, randomization seed replay, weighted apportionment with
  per-preset caps and redistribution, ahead horizon and DST boundaries, filtered selection,
  retention precedence and conflicts, allowances unchanged by ahead/filtered at the claim
  level, idempotent retry keeping the tag, the one-active-session race, and the migration
  round-trip with the partial unique index.
- **Ad-hoc review (ADR 0204):** Standard/Forced/Cram candidate sets, the Forced
  learning/new additions and limit bypass, the Cram all-card universe, suspended/buried/
  soft-deleted exclusion, the POST queue scope fields, no session creation, the Cram
  first-grade authority, later same-day practice-only grades, undo reopening authority,
  and `bypass_limits` validation; the workbench helper tests cover request/precedence/
  local-queue rules, and Playwright covers all three actions, the active session staying
  active, and Cram repeat behavior.
- **Time and timezone:** table tests are high risk. Cover IANA zones with DST, 30-minute
  DST, and non-hour offsets whenever scheduling code changes.
- **Media:** signature probing for PNG/JPEG/WebP (VP8/VP8L/VP8X, truncation, pixel cap),
  MP4/M4A (faststart, `moov` after `mdat`, 64-bit boxes, audio-only, `qt` rejection),
  MP3 (ID3, Xing counts, CBR estimate), WAV chunk padding, ADTS frame walking, Ogg
  Vorbis/Opus tail granules, and FLAC STREAMINFO, including malformed inputs and the
  24-hour duration cap; the
  `media:` reference grammar, the companion store's bootstrap/schema/library-identity
  checks, the schema-1→2 friendly blob migration (hash mismatch, free space, crash
  recovery, `.pre-v2`), the v2/v3/v4→5 rebuild (nullable dimensions, `duration_ms`, MIME
  check, indexes, recycled rows, failure rollback) and the PostgreSQL equivalent,
  friendly-name sanitization/collisions and the media index,
  per-user dedupe and isolation, upload/read/delete with 415/413/422/409/404, per-kind
  size caps (10/80/250 MB), missing-blob
  repair, reference-counted blob cleanup and startup sweep safety, ETag/304 serving, note
  usage counts and the unused-delete rule, incremental backup manifests/blobs and Rust
  manifest/blob restore with rollback,
  resolver URL validation and pinned LRU eviction, editor file filtering/alt/Markdown and
  video/audio acceptance, null-safe dimensions and duration formatting,
  the shared captured-selection insertion helper, Fast Add paste/drop and upload-gated
  saves, inline image/video/audio embed dispatch, and the Review keyboard guard that
  ignores players, and the Media Library browser: derived kind; list filters/sorts/paging/
  totals/kind counts; duration for video/audio; multi-tag AND filtering and tag counts;
  detail used-by titles/decks and truncation; bulk/delete-unused scoping; preference
  normalization; thumbnail sizing/concurrency, video poster generation, and per-edge cache
  keys; resizable-column normalization; canonical
  media tags and global rename/merge/delete; later-snapshot-wins media metadata merging
  (including duration); selection, grid navigation, and mixed-selection deletion; the media
  link grammar and policy, the picker's selection insertion, the floating link viewer, the
  pure fit/zoom/pan/pinch model, and the viewer toolbar/gestures;
  soft delete hiding active rows while keeping content readable; restore, purge, Empty
  Recycle Bin, in-use purge refusal, frozen tags, upload-dedupe restore, `deleted_at` in the
  backup index/merge; media tag mentions, the title/note/co-occurrence/semantic precedence
  tiers, the semantic-only cap, the availability fallback, the media suggestion options and
  query bounds, the single-image suggestion chips, and the profile-local settings
  normalization/disable/reset flow in `test_tag_evidence.py`,
  `test_media_tag_options.py`, `test_media_tag_suggestions.py`,
  `tagSuggestionPreferences.test.ts`, `suggestion-settings.spec.ts`, and
  `media-maintenance.spec.ts`; and the
  Playwright filter/search/sort/pager/grid/hover/details/keyboard/delete flows plus
  column/thumbnail resizing, F2 rename with the used-by impact list, tag selector/drag/
  global rename, confirmed delete cancel/confirm, the Delete key, video/audio upload and
  inline players, bin restore/purge/empty,
  and editor linking, review-link opening, viewer zoom/pan/reset, and the Media Library
  image-preview entry in `e2e/media.spec.ts`,
  `e2e/media-maintenance.spec.ts`, and `e2e/media-recycle-bin.spec.ts`. The companion
  schema-1→2 and v2–v4→5 upgrades are covered with hash, identity, and interrupted-recovery
  cases.
- **Transfer, reports, and FSZC containers:** `tests/unit/import_export/test_fszc.py` covers
  manifest format/version, record-count mismatch, missing media, mixed roots, duplicate/
  unsafe/encrypted/unsupported-compression entries, the optional top-level folder, unknown
  paths, unused media, record-level errors, identity limits, and the size cap.
  `tests/integration/transfer/test_fszc_import.py` covers inspect/import multipart, a
  Multiple Choice clone target, note and media creation, `asset:` rewriting, media dedupe
  across two containers, idempotent re-import, bad records, missing/checksum-mismatched
  assets, per-kind caps for image/video/audio assets, the non-Multiple-Choice refusal,
  malformed ZIPs, and newer versions. `tests/integration/transfer/test_fszc_source.py`
  covers the manifest/import source fill, per-record precedence, the replace toggle,
  omitted-source preservation, explicit-empty clearing, a target without a `source` field,
  and FSZC tag boundaries.
  `tests/integration/media/test_media_bulk_import.py` covers `import_many` dedupe, one index
  refresh, Recycle Bin restore, and invalid-media rejection. Split volumes are covered by
  `tests/unit/import_export/test_fszc_splitter.py` (source validation, partNN packing and
  caps, shared/unreferenced media, oversized records, deterministic output, store/deflate
  entries, verification, and a constants/asset-pattern drift check against `fszc.py`) and
  `tests/integration/transfer/test_fszc_set_import.py` (staged uploads, part validation,
  aggregate counts, shared-media dedupe, idempotent re-import, and atomic rollback).
  The single-container fixture is generated by `scripts/make_fszc_sample.py`; its 21-field
  Qbank record carries a long nested tag, deduplicated media, and an omitted `source` so
  the import fills it from the manifest. The set fixture is generated by
  `scripts/make_fszc_set_sample.py` with a 64 KiB part size and partNN names.
  `tests/integration/content/test_note_tag_limits.py` covers 512/513 characters,
  1,000/1,001 tags, 64 KiB, and the update path.
  Playwright `e2e/transfer-fszc.spec.ts` builds the 21-field “Uworld Qbank” type, imports the
  fixture through the file-first surface, and checks the note fields, deduplicated media,
  source fill, and re-import. `e2e/transfer-fszc-set.spec.ts` selects `part01`, resolves the
  folder parts, checks the set preflight, imports the set, and verifies that a missing part
  cancels without writing. Import progress is covered by
  `tests/unit/import_export/test_progress_registry.py` (stage tables, record-overall tracking,
  advance/finish/fail, cancel, user scoping, id validation, retention, eviction) and
  `tests/integration/transfer/test_fszc_progress.py` (done snapshot with stage metadata,
  unknown ids, phase and record callbacks, cancellation stopping the engine). Vitest
  `stageProgress.test.ts` covers segment sizing, monotonic totals, ETA, stall, completion,
  and live-message throttling; `transferProgress.test.ts` covers the import/export view,
  unit separation, split-set parts, and completion; `fszcProgress.test.ts` keeps the poller
  and multi-part aggregation. The Playwright FSZC specs assert the progress box reaches its
  completion summary.
  The unified report is covered by `tests/unit/import_export/test_reports.py` and the
  report routes in `tests/integration/transfer/test_transfer.py`, plus
  `e2e/transfer-report.spec.ts` (group counts, detail cap, full-log CSV, Show in Browser,
  first-200 notice). `test_transfer.py` also covers unknown note types as row failures
  (valid rows still import), note-type cells resolved by display name or an
  `(imported)` copy, old generated keys resolved by their base key or name, cross-type GUID
  updates under a definition-compatible type, and the
  notes-table export writing display names. `e2e/transfer.spec.ts` checks the same
  row-failure path, the import notice, first-row header detection for a headerless text
  file, clipboard paste into an empty Import tab, and paste being ignored while a file is
  selected. Vitest `importModel.test.ts` covers header detection (blank first line, Q&A
  first row, common column names, `#` hints, and single-column files). Vitest
  `exportModel.test.ts` covers formats, scopes, table requests, UWorld availability, blocking reasons, summary lines, filenames, and intents;
  `browseNotesIntent.test.ts` covers the pending note-ID handoff.
- **Full collection archives:** `tests/unit/import_export/test_archive.py` covers the
  manifest format/version/schema gate, unknown sections, chunked section writing,
  checksum mismatch, value codec, path traversal, and the private-table exclusion list.
  `tests/integration/transfer/test_fsz_round_trip.py` covers full export/inspect/restore
  with media UUIDs, tags and descriptions intact, fresh export/restore with new cards and
  default settings, merge with fresh cards, stored field-based Multiple Choice choices,
  soft-deleted deck preservation, media-excluded archives, and the HTTP stream/inspect
  routes. Media companion schema 7 is covered by
  `tests/integration/media/test_media_migration.py` (description preservation and the
  v6→v7 `image/svg+xml` MIME check, through both migration entry points), and media
  ingest by `tests/integration/media/test_media_bulk_import.py`.
  Workbench export helpers and `e2e/transfer-fsz.spec.ts` cover the collection format and
  preflight; `e2e/transfer.spec.ts` covers the notes/cards tables and deck-archive intent.
- **Deck archives:** `tests/integration/transfer/test_fszd_round_trip.py` covers a scoped
  deck/subtree export (parent and child notes, empty subdeck, referenced media, excluded
  other-deck notes), restore into an empty library with the tree and media intact, and
  fresh export dropping logs and resetting card state.
  `tests/integration/transfer/test_fszd_splitter.py` covers multi-part splitting, the
  in-archive set block, staged atomic import of every part, media reuse, and fresh archives
  without history sections. `e2e/transfer-fszd.spec.ts` exports through the File System
  Access picker and imports the bytes back through the file-first surface.

- **Note type files:** `tests/unit/import_export/test_note_type.py` covers the envelope,
  serializer, unknown-key warnings, ordinal defaults, name suffixing, and every definition
  validation rule (including legacy option-row Multiple Choice).
  `tests/integration/transfer/test_note_type_transfer.py` covers built-in snapshots with
  effective profile options, custom/MC/cloze/Image Occlusion round trips, repeated-import
  suffixing, inspect `can_import`/errors, unknown and hidden export IDs, and the API
  contract. Vitest `noteTypeTransfer.test.ts` covers the dated filename, folder, and
  preview-summary helpers; Playwright `e2e/note-type-transfer.spec.ts` exports a `.fsznt`
  through the download fallback, imports it, and imports it again for `(imported 2)`.
- **Note editor history and inline whitespace:** `FieldHistory` typing coalescing, pause
  and toolbar boundaries, `breakRun`, the 100-step cap, undo/redo at both ends, redo
  clearing, `commonPrefixLength`/`restorePointFor` caret placement, and
  `trimSelectionWhitespace` bounds. Playwright `notes-editor.spec.ts` covers the toolbar
  buttons, Ctrl+Z / Ctrl+Shift+Z, a discrete formatting step after typing, and a
  double-click trailing space; `media.spec.ts` covers linking and undoing/redoing a media
  link; `shell.spec.ts` covers the shortcut in a detached pane.
- **Live-preview field links:** `markdownLinks.test.ts` covers inline-link scanning,
  media targets, balanced brackets/parentheses, titles, escapes, code spans/fences, the
  exclusion of images/reference links/autolinks, and the boundary/selection deletion rules.
  `markdown-field-links.spec.ts` covers rendered labels without the URL, editing and
  emptying a label (which removes the whole link), the per-field `<>` source toggle, and
  Ctrl/Cmd+click on a rendered media link opening the viewer. Field value/selection
  assertions across the migrated editor specs use the `e2e/support/fields.ts` helpers
  (`data-field-value` and the CodeMirror view) instead of textarea APIs.
- **Note editor Preview window:** `tests/floatingWindowGeometry.test.ts` covers fractional
  80% maximums (initial, resize, off-screen restore, tiny viewports where the cap wins over
  the minimum) and remembered position/size round-trips; `tests/previewWindowPreferences.test.ts`
  covers the profile-scoped geometry key, profile A/B isolation, malformed values, and the
  unscoped fallback; `tests/floatingWindowStack.test.ts` keeps the topmost-only Escape rule
  (ADR 0127). Playwright `notes-editor.spec.ts` asserts the Preview opens at 80% of the
  viewport, has no scale stage, keeps the front and back at the same 1em base with left
  alignment, scrolls a long
  card while the card tabs/review bar/Close stay fixed, drags and resizes without exceeding
  80%, restores its position and size on reopen (profile-prefixed key), re-clamps after a
  viewport shrink, and closes with Escape while returning focus. Card text size:
  `tests/cardFontScale.test.ts` covers the 25%–400% clamp, profile round-trip,
  detached-root application, 5% steps, and Ctrl/Cmd +/-/0;
  `e2e/card-font-scale.spec.ts` covers the Appearance slider, live preview scaling,
  Ctrl/Cmd +/- and wheel, and reload persistence. `e2e/card-face-alignment.spec.ts`
  measures the first-line origin in the template editor, the inline Note preview, and
  Review for a no-CSS card, checks `text-align: left`, and proves a template
  `.card { text-align: center; }` still wins. `tests/defaultCardCss.test.ts` covers the
  app default layer order, the Image Occlusion addition, and the `scopedCss` constraints;
  `e2e/card-default-styling.spec.ts` covers the default on every card surface plus
  **Customize** and **Reset CSS**. `browse.spec.ts` checks
  the embedded-editor Preview uses the same 80% floating window and closes with Escape;
  `shell.spec.ts` checks the detached Notes pane opens the Preview inside the popup at 80%
  of the popup viewport and closes only it. `review-deck-options-window.spec.ts` and
  `media.spec.ts` guard the shared `FloatingWindow` changes (modal focus trap, media viewer
  size/close/zoom/pan).
- **Simulation:** the scoped read-only unit of work (active/suspended/buried/soft-deleted
  filtering, deck subtree and Browser query scope, pagination across base pages, nearest
  deck retention projection, card writes refused), request bounds, deterministic
  seeded forecasts, Schedule/Upstream labels and assumptions, truncation/backlog/pending
  new, retention grid feasibility and recommendation, and no card/review-log/settings
  version changes. Vitest covers the pure request/chart/summary/stale-signature model;
  `e2e/simulation.spec.ts` covers activity and command-palette entry, the auto-run
  new, retention grid feasibility and recommendation, and no card/review-log/settings
  version changes. Vitest covers the pure request/chart/summary/stale-signature model;
  `e2e/simulation.spec.ts` covers activity and command-palette entry, the auto-run
  forecast, the stale marker after a horizon change, the retention table and
  recommendation, and reload restoration.
- **Revision Simulator:** backend unit tests cover the shipped defaults document, request
  normalization (including profile future-only starts and planned future misses), the
  synthetic generator, the profile snapshot, the saved-default profile mask, the strategy
  stage plan and planned-work weights (`test_runner.py`), and structured stage/overall
  projection plus cancellation (`test_service_progress.py`); integration tests cover
  `/defaults`, saved-default save/clear, per-user isolation, malformed saved rows,
  create/poll (including stage/overall fields and terminal cancel), the empty-profile
  fallback, invalid requests, and the read-only profile snapshot. Vitest covers the
  form/request/import model, the saved payload/worker round-trip, and the
  `simulatorProgress.ts` view (segments, ETA, stall, completion, samples);
  `e2e/revision-simulator.spec.ts` runs a small synthetic scenario, checks the empty-profile
  notice and source switch, saves/clears a default across a reload, and checks the
  completion summary; `e2e/exam.spec.ts` still covers the Exam sidebar and the Scheduler
  placeholder (ADRs 0225 and 0226).

## E2E operations

- Install Chromium once:
  `pnpm --filter @fsrs-cards/workbench exec playwright install chromium`.
- Each Playwright worker starts its own API process and temporary
  `DATABASE_URL`/`LIBRARY_PATH` from `e2e/fixtures/workerApi.ts`. The app receives that
  worker's URL through a DEV-only runtime override in `src/platform/browser.ts`; the API
  enables CORS for the Vite origin. A running dev API is never reused, and parallel workers
  do not share a library.
- The Vite dev server is shared. Set `E2E_WEB_PORT` to move it. Workers default to `"50%"`
  locally and 4 in CI; set `E2E_WORKERS` to override. Targeted runs use
  `pnpm workbench:e2e e2e/<spec>.spec.ts` or `--grep`.
- A four-worker full run takes about 9 minutes; the one-worker serial gate takes about
  25–30 minutes. Use four workers for iteration and the serial gate before a release.
- The fixture resets the Browser editor setting and ends active sessions before every test,
  so specs must not depend on file order. Specs seed their own decks, notes, and settings
  through the worker API.
- Each worker API writes its stdout, stderr, and exit status to
  `test-results/worker-api-<worker>-<port>.log`; the run prints the URL and log path. Read
  that tail first when a test reports `ECONNREFUSED` against a worker.
- `pnpm workbench:e2e:smoke` runs the `@smoke` subset for fast feedback; the full suite
  remains the integration gate.
- The hosted auth suite uses its own temporary database and remains one worker.
- `e2e/theme.spec.ts` covers theme application, reload persistence, and the System
  preference. `e2e/theme-contrast.spec.ts` computes effective text/background contrast for
  the shell, every activity sidebar, the main panels, menus, card-info/reschedule/Fast Add
  dialogs, the assistant sidebar, and Settings. It defaults to the light theme; set
  `AUDIT_THEMES=dark,light,dracula,...` to audit more palettes. Failures are written to
  `test-results/contrast-<theme>.json` and also fail the test. Known current failure: the
  light-theme audit flags the Assistant Inbox `applied` badge at 4.22:1; it is tracked in
  the roadmap's 2026-11-09 known-issue entry.
  `e2e/browse-filter-resize.spec.ts` drags the Browse filter separator, checks the
  per-profile persistence and the keyboard arrows, and verifies the table keeps its room.
- The packaged restore drill uses WebView2 debugging.

### Packaged WebView2 restore drill

This is the release-only check for the installed app; the browser and Playwright suites
cannot install an NSIS package.

1. Close the desktop app. Back up `%LOCALAPPDATA%\app.fsrscards.workbench` because the
   installed app uses the active profile, and record the installer hash.
2. Build with `pnpm desktop:bundle` and install the per-user NSIS package (silent `/S` is
   supported). Launch twice to check the single-instance guard, then close and confirm the
   sidecar exits and the WAL is checkpointed. Relaunch, kill the process tree, and confirm
   no orphan `fsrs-cards-api.exe` remains.
3. Enable WebView2 remote debugging before launch:
   `$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9222"`. Confirm
   `http://127.0.0.1:9222/json` lists `http://tauri.localhost/`, then drive the UI with
   Playwright `chromium.connectOverCDP("http://127.0.0.1:9222")`.
4. In Settings → Data & backups: take a snapshot, create a note after it, restore the
   snapshot, and assert the later note is gone and a `Before restore` backup exists.
5. Click a snapshot's Restore while the file is valid, wait for the confirmation dialog,
   then corrupt the backup file on disk and confirm. The restore must fail, the app must
   offer `Reload app`, and the current library must remain searchable.
6. Restore the app-data backup byte for byte and verify the file count and hashes.

## Reporting

Report exactly what was tested and what remains unimplemented. The governance completion
report also records commands and outcomes, assumptions, decisions, documentation changes,
and the next task.
