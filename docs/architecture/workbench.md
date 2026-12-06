---
title: "Frontend Workbench"
summary: "Workbench shell, self-registering panel contracts, layout, events, assistant, design tokens, and platform adapters."
status: "Active"
date: "2026-11-22"
---

# Frontend Workbench

- **Status:** Architecture of record for the implemented workbench: shell, panels, layout,
  events, assistant, import/backup UI, design tokens, and platform adapters. Current slice
  and refinement state lives in `docs/tasks/slice-roadmap.md`.
- **Date:** 2026-11-22

## Regions

```text
┌──────────────────────────────────────────────────────────────┐
│ header: brand · library · Commands (Ctrl/Cmd+K) · icons      │
├───┬───────────────┬──────────────────────────────────────────┤
│ A │ contextual    │  Dockview: one pane per group; split     │
│ c │ sidebar       │  and popout groups, no tab strip         │
│ t │ 310px         │                                          │
│ i │ (160px min)   │                                          │
│ i │               │                                          │
│ v │               │                                          │
│ i │               │                                          │
│ t │               │                                          │
│ y │               │                                          │
├───┴───────────────┴──────────────────────────────────────────┤
│ status: library · active panel · readiness                    │
└──────────────────────────────────────────────────────────────┘
```

The optional secondary sidebar sits to the right of the Dockview area. The header's
right-side icon group contains two disabled placeholders (notifications/help) followed by
the primary-sidebar and secondary-sidebar toggles; Commands sits on the left.

Users may move panels anywhere Dockview supports; the regions are defaults only.

## Desktop profiles

The workbench is shared by the browser, hosted, and Tauri builds. Profile management is
desktop-local: `platform.canManageProfiles` is true only for the Tauri adapter, and every
profile control is hidden otherwise. The hosted login path is unchanged.

- **Boot phases:** `profiles` (no active profile) renders the full-screen `ProfilePicker`;
  `locked` renders `ProfileLockScreen` before `/v1/auth/me`; `ready` mounts the Workbench.
  A missing active folder or a failed boot shows `BootScreen` with **Choose profile**.
  The desktop polls `backend_info` every 75 ms, starts the profile-registry probe alongside
  the local HTTP probes, and treats the identity registry sync as fire-and-forget; the lock
  check still resolves before `/v1/auth/me` (ADR 0120).
- **Entry points:** the Home sidebar has **Profiles…**, which opens the **Profiles** panel
  in the middle pane; the command palette has **Switch profile…**, **Create profile…**, and
  **Manage profiles…**, and the last also opens or focuses the Profiles panel; Settings has
  a **Profile** category. There is no new File menu (ADR 0173). These surfaces are gated by
  the runtime `profilesManaged` flag, which the shell reports true only when it owns and has
  initialized the profile registry. The external dev API mode reports false, so the Home
  action, command entries, and Settings category are hidden there.
  The Profiles panel lists active, password, default, and missing-folder badges; supports
  switch, rename, password set/change/remove for the active profile, typed-name delete with
  the final archive path, removing a missing folder from the list, and create-only. Active
  rename uses the profile API; an unprotected inactive profile is renamed through the
  desktop admin CLI, while a protected inactive profile must be opened first. Like every
  pane it participates in the saved layout, so opening it again focuses the existing pane
  instead of duplicating it. The panel keeps the floating window's reading width as a
  top-aligned column about 640px wide, centered horizontally when the pane is wider. The
  workbench header and status bar show the active profile name
  (`Local library · <name>`); a rename emits `profile.renamed` to update it.
- **Profile dialogs:** switch, create, rename, password set/change/remove, delete, erase,
  and remove-missing all use the shared `shell/profile/ProfileDialog` frame. It portals into
  the owning document body, sets `--z-profile-dialog` above floating windows and the
  full-screen picker/lock screen, and uses the capture-phase `useEscapeToClose` so Escape
  closes only the dialog, not the Profiles pane. Each action dialog owns its fields,
  validation, busy state, and error; Cancel, Escape, and backdrop click dismiss when idle,
  and focus returns to the trigger. The picker's inactive, unlocked-profile delete stays a
  simple confirmation; the Profiles panel and Settings keep the typed-name and password
  checks.
- **Switching:** the picker opens the switch dialog, checks for dirty editors and an active
  review, pauses the review, calls `profile_switch`, and reloads. The switch stops and
  restarts the backend against the selected library; the reload resets module-level
  preference caches, and the next boot re-establishes the storage scope.
- **Lock:** Flow A. A protected profile locks on every start/restart/switch. The lock
  screen unlocks, offers **Choose another profile**, and exposes the typed-name **Erase**
  escape for a forgotten password. Erasing is destructive and profile-local backups are
  removed with the folder; erasing the last profile creates and opens a new empty Default.
- **Deletion:** Settings → Profile prepares the backend's final portable archive outside
  the profile and then removes it; the picker can delete inactive unprotected profiles.
  Deleting the last profile creates and opens a new empty Default; the confirmation says
  so, and the picker reloads when that happens.
- **Browser storage:** `shell/profileStorage.ts` prefixes profile-level keys with the local
  `user_id`; device-level appearance/layout keys stay raw. The Preview window's remembered
  position and size use the profile-level key
  `fsrs-cards.note-editor.preview-window.geometry.v1`; other floating windows keep their
  device-level size-only keys. The first migrated `Default` profile receives the old
  unscoped values once; a new profile never inherits another person's assistant keys,
  conversations, or saved searches. A source-usage test allows raw `localStorage` only in
  device-level modules and the storage seam. Hosted/browser mode scopes keys by account
  and seals them on sign-out with a server-derived per-account key (ADR 0211); local
  desktop profiles remain unscoped.

## Panel catalog

| Panel | Responsibility | Status |
|---|---|---|
| Welcome | Product, API health, current slice | implemented |
| Notes / Card Editor | Type/Deck, live card preview, fields and MC authoring, capture shortcuts, retention/importance card options, Fields/Cards menus, resizable split or single-pane layout; shared `noteEditor/NoteEditor` also embedded by Browse | implemented |
| Browse | Anki-style card browser: search syntax, filter sidebar, sortable columns, semantic search, selection, card actions, and an embedded card editor docked bottom or right | implemented |
| Quick Search | Compact middle-pane launcher with the shared grammar + meaning fields, always-live results, row/block selection, Enter-to-review, and a delayed front-card preview; no filter tree, pin, or saved searches | implemented |
| Media Library | Companion media store browser: type/usage/name filters, sortable list and thumbnail grid, paging, hover previews, used-by details, confirmed soft delete, and a Recycle Bin with restore, purge, and empty | implemented |
| Recycle Bin | Separate activity for deleted notes and cards: All/Notes/Cards counts, search, paging, blocked-restore reasons, batch restore, confirmed permanent delete with review-history erasure, and empty | implemented |
| Start Session | scope selection, ordering/randomization settings, normal/filtered start, ahead options | implemented |
| Review | queue, reveal, ratings with interval previews, skip, pause/end, history, MC shuffle, ahead prompt, card-actions menu, card info | implemented |
| Session History | History / Recycle bin views with row selection and keyboard navigation, pause/resume/end, soft delete, restore, and confirmed permanent delete, status, kinds and planned/reviewed/skipped counts | implemented |
| Statistics | retention, workload, forecast, interval distribution, kind breakdown | implemented |
| Graphics Statistics | Six-tab Anki-style graph window (Calendar, Workload, Collection, Retention, Card Memory, Review Habits) with per-tab drag reordering: Today, Future Due, Calendar, Reviews, Card Counts, Review Intervals, Card Stability, Card Difficulty, Card Retrievability, Retention, Hourly Breakdown, Answer Buttons, Added | implemented |
| FSRS Stats | fsrs4anki-helper's report for one preset or the whole collection: Today and true-retention tables, studied cards/review time/knowledge rate, Steps Stats delay/retention quartiles by first rating, fitted stability, editable desired retention, recommended learning/relearning steps, warning, and interpretation | implemented |
| Simulation | Read-only workload forecast and retention comparison with scope/horizon/outcome/engine controls, a new/learning/review chart with static-due overlay, totals/mean/peak/time, overloaded and truncation/backlog warnings, and a budget recommendation; never writes scheduling state | implemented |
| Exam | Rail activity with two windows. **Revision Simulator** runs read-only forward and backward plans on either the real profile or the shipped synthetic collection, with a global source switch, one shared **Study before revision starts** choice, a 0–2 follow-up scoring depth for adaptive strategies, all five backward goals, Card Comparison, segmented progress and cancel, import/export, and one saved default per data source with Reset/Clear (ADRs 0225, 0226, 0232, 0233, and 0237). **Revision Scheduler** remains a shell-only placeholder | implemented (Scheduler shell only) |
| Settings | category navigation, color themes, study days, presets, daily limits, importance labels, randomization defaults, capture shortcuts, Fast Add suggestion caps and minimum similarity, the note-editor tag-suggestion toggle, the Media Library tag-suggestion controls, the Browser editor's default open state, and the desktop-local Profile section (name, password, delete) | implemented |
| Import / Export | One file-first Import surface for auto-detected Tab/Pipe-delimited text, collection `.fsz`, deck `.fszd`, split sets, and UWorld `.fszc` v2, with preflight, destination, options, shared positional mapping, comma tag lists with quoting, source fill, staged atomic set import, progress/cancel, and a unified New/Updated/Skipped/Failed report with full-log download and Show in Browser; one five-format Export surface (`.fsz`, `.fszd`, notes table, cards table, `.fszc`) with a shared scope, format-specific options, live summary, save/progress/cancel, and a result banner | implemented |
| Weighted Review Start | target count, deck weights/profile, ordering/randomization, allocation report | implemented |
| Deck Summary | per-deck counts, maturity, learned/unseen, done estimate, Study Now | implemented |
| Overview | Decks activity companion: header row aligned with the summary border, a 420px-content **All Decks** summary card spanning the calendar-width column, and study-speed and review-heatmap widgets in the same column | implemented |
| Deck Options | preset selection and management, Daily Limits with Preset / This deck / Today only tabs, separate **Save preset**, **Save deck settings**, and **Save today's limits** actions, steps, desired retention with Preset / This deck tabs, FSRS parameters, optimization, leeches/suspension, timers/auto advance, display-order defaults, branch importance | implemented (burying, audio, and easy days remain inactive) |

## Panel contracts

- `shell/panelTypes.ts` holds empty `PanelTypeMap` and `PanelConfigMap` interfaces;
  `PanelType`, `PanelInstance`, `PanelProps`, and `PanelDefinition` are derived from them.
- Every `src/panels/<dir>/definition.ts` augments those maps with its own config and exports
  one `definition` (`type`, `title`, `defaultConfig`, lazy `component`). The definition lives
  beside the panel it declares.
- `panelRegistry.ts` builds `PANEL_REGISTRY` from
  `import.meta.glob("../panels/*/definition.ts", { eager: true })`, rejects duplicate or
  missing definitions, and derives `PANEL_TYPES`. There is no central panel list. Definition
  modules are eager and small; panel components stay behind `lazyPanel`.
- The persisted layout schema (`shell/layout/schema.ts`) remains a separate contract.
  `tests/registry.test.ts` checks every panel directory has exactly one definition, every
  definition has a matching type, and the layout schema covers the same types.
  `tests/panelImports.test.ts` enforces the import boundary.
- Adding a panel touches its own directory and `layout/schema.ts`; it does not edit a
  central type union or registry list.
- `createPanelInstance` returns a typed instance with a stable ID; the workspace focuses an
  existing instance of the same type instead of opening a duplicate.
- `PanelHost` wraps every lazy panel in `PanelErrorBoundary`; a render error shows the panel
  title, the error message, and **Retry** inside that pane instead of blanking the whole
  workbench.
- Activities: Home, Browse, Decks, Note types, Review, Statistics, Graphics
  statistics, Simulation, Exam. Activity icons only select or collapse/expand the contextual
  sidebar; they never open or replace a middle pane, except Exam, which opens its
  Simulator window by default. Each activity sidebar has an
  explicit **Open <panel> panel** action (Decks puts **Open Overview panel** in its `⋯`
  menu). The Note types activity's action opens the `note-types` panel: a filterable
  note-type list with a
  ☰ menu holding Clone…/Rename…/Delete…, a divider, Export…/Import…, another divider,
  and Restore… beside Fields/Templates/Options tabs (the selected type's kind/note-count
  summary sits at the tab bar's right in the theme's blue), sharing `src/noteTypes/`
  editors with the Notes panel dialogs. Clone copies the selected type and prefills
  `<Name> (copy)`; the panel has no New action. Export suggests
  `<YYYYMMDD>_<note type>_<profile>.fsznt` and writes it through a native Save As prompt on
  the desktop (and the File System Access picker in Chromium browsers; other browsers
  download) (ADR 0134); the status line reports the folder when the platform exposes it,
  otherwise the saved file name. Import reads a
  `.fsznt`/`.json` file, shows a preview of
  its fields, card types, options, warnings, and errors, lets the user adjust the name, and
  creates a new custom type; a taken name gets an `(imported)` suffix. Delete warns first and is refused while any saved note still uses
  the type; a type that only soft-deleted notes reference is hidden for that profile
  instead, because the notes' review history keeps the row. Deleting a built-in also
  only hides it.
  Restore lists the shared defaults (including hidden ones) with Hidden/Modified/Default
  status, clears that profile's pref overrides and hidden flag, and uses
  `<Name> (restored)` when a customized copy holds the factory name; copies and their
  notes are untouched. The list divider is draggable between 200 and 520 px and the width
  persists per browser under `fsrs-cards.note-types.list-width.v1`. The Browse activity's
  action opens the `browse` panel.
- **Browse:** a card-level table over `GET /v1/browser/cards` (ADR 0036). The search box
  accepts the Anki-style subset parsed by `modules/content/search.py`: bare terms,
  `deck:`, `deckexact:`, `note:`, `noteexact:`, `tag:`, `tagexact:`, `field:`, `is:`, `flag:`,
  `added:`, `edited:`, `rated:`, `due:`, `prop:` comparisons (including
  `retention`, `interval`, `last_review`, `postpones`, `last_day`, `due_day`, and
  `added_day`),
  `-` negation, `or`, parentheses, and `*`/`_` wildcards. N-day windows count today as
  day one, so `added:1` is today and `added:7` is today plus the previous six days. The
  Added and Edited columns render `created_day`/`updated_day`, so the cell matches the
  date filters even when the viewer's local timezone differs from the study calendar.
  The search form has a **Live** toggle (off by default, persisted under
  `fsrs-cards.browse.live-search.v1`) that commits the draft query after 200 ms of typing
  inactivity; Enter and **Search** still commit immediately, and turning Live off returns
  to Enter-only. Automatic commits use the same `applySearchState` path, so pagination,
  selection, and message state reset exactly like a typed search. Responses carry a
  generation number, and superseded requests are aborted, so only the newest request may
  update the table or loading state. The previous table stays visible while loading and the
  grid carries `aria-busy`; the table is dimmed and the card count reads **Searching…**.
  With Live off, a changed query shows **Press Enter to search** until it is committed.
  `AbortError` is silent.
  Live is an icon button; the submit button reads **Go** and Clear stays a text button.
  The toolbar has a **Search cards** grammar field and a **Search by meaning** semantic
  field in one wrapping form; the sparkle is a static prefix inside the meaning field, not
  a toggle. The two fields share a draggable split persisted under
  `fsrs-cards.browse.search-split.v1` (30–70%, default 50%); its line is visible only on
  hover/focus, and Left/Right, Home/End, and double-click adjust or reset it. **Match case**
  (off by default, persisted under `fsrs-cards.browse.match-case.v1`) sends
  `case_sensitive=true` and applies to the grammar layer only; sorting stays
  case-insensitive, and Quick Search shares the preference.
  A search is grammar **AND** meaning (ADR 0099). The grammar narrows the candidate notes;
  retrieval (`POST /v1/retrieval/search`) receives `filter = effective grammar` and
  `query = effective meaning`, ranks within the candidates, and applies the top-N limit
  last. `GET /v1/browser/cards` always receives `query = effective grammar` plus the
  resolved `note_ids`, so card-level conditions still apply to the table. Entry order is
  free because both orders normalize to this request; the reverse (global semantic top-N
  first) is intentionally not offered because it truncates before the boolean filters.
  Semantic search runs only when the effective meaning is non-empty and
  `GET /v1/retrieval/status` reports available. There is no semantic mode or toggle; an
  empty meaning makes no retrieval request. The model being unavailable disables the field
  with a tooltip, and a pinned meaning falls back to grammar results with a banner. The
  embedded document uses note fields not marked **exclude from search** (ADR 0083); a
  field-metadata change alters the derived index hash and marks the affected vectors
  stale. The request uses the **Semantic results** setting (1–100 notes, default 40) and
  may carry the **Minimum similarity** threshold. The note hits are projected onto the
  card table through `note_ids`, so columns, paging, selection, drag/drop, and the editor
  stay unchanged. A meaning defaults to `sort=relevance` (valid only with ordered note
  ids) and renders a **Match** column with each note's rank and similarity percentage; the
  ranking is cached by meaning, effective grammar, settings, and library refresh. The
  retrieval `matched` count drives the “closest N of M” cap hint. An incomplete index shows
  `Semantic index: indexed/total` with **Manage index…** below the toolbar. The same dialog
  opens from View → **Semantic Index…**, and the status-bar chip opens it from anywhere.
  The dialog reports coverage, the model, the estimate, pending/running/paused state, and
  offers Build/Continue, Stop, Refresh, and Rebuild (ADR 0161). The workbench maintains the
  index while idle in bounded automatic batches, pauses for active reviews, and requires an
  explicit build for a 1,000-note backlog or a changed model; there is no server worker.
  Search preferences (semantic result count, minimum similarity, cards per page
  50/100/200/400/1000 with a 400 default, the row-thumbnail delay 200–2000 ms with
  an 800 default, automatic maintenance) persist under `fsrs-cards.search.v1` and
  are edited in Settings → **Browser search**.
  The **pin** (chip; persisted under `fsrs-cards.browse.pinned-search.v2`) commits the
  whole search as `{ grammar, meaning }`; a pre-v2 `pinned-filter.v1` string migrates to
  `{ grammar: old, meaning: "" }`. Pinning snapshots the effective search and clears both
  fields; re-pinning replaces the pin with the new effective combination; unpinning folds
  both layers back into the fields. While pinned, sidebar clicks edit the pin's grammar
  only, saved-search clicks replace the pin, the tree checks reflect the pinned grammar,
  and Clear clears only the working fields. The chip shows both layers. There is one
  meaning per effective search: while the pin carries one, the working meaning field is
  disabled and shows it. The left tree is always live; **Scope is removed**. A
  section-title reset clears the pin and both working fields. An external Browse search
  intent clears the pin and replaces both working fields.
  Saved searches store `{ query: grammar, semantic?: meaning, rsd? }`; an optional `rsd`
  condition joins the record (ADR 0170). Applying one replaces the
  whole effective search. Transfer lists grammar-only saved searches as export scopes and
  explains that semantic saved searches are Browse-only. The pin snapshots
  `{ grammar, meaning, rsd }` together, so a pinned view keeps its target date; unpinning
  folds the grammar and meaning back and clears the RSD condition with the rest.
  Keyword search reads the derived `browser_cards` projection (schema 28, ADRs 0076 and
  0077) and compiles the parsed grammar to portable SQL; only the returned page is
  materialised. RSD, predicted recall on a chosen study day, is the
  one deliberate exception: a derived scope filter carried beside the grammar
  (`{ query, rsd }`), never a search term, because the FSRS engine evaluates it rather than
  SQL. It is authored as a date-first filter row (target date, `%`/`0.x` bounds,
  Include/Exclude), applies to the card page and its `total`, the filter strip's preview
  count, and the scope-aware facet counts, and is cached per card per study day. The
  **RSD (Recall at date)** column is hidden by default; it shows two-decimal percentages
  (or `—` with no estimate), an exact-value tooltip with the target date and the
  no-reviews caveat, and sorts only while a date is applied. The Python evaluator remains the semantic oracle and fallback, selectable
  per process with `FSRS_BROWSER_SEARCH_BACKEND=python`. A full-text index (SQLite FTS5
  trigram plus PostgreSQL `pg_trgm`) remains the documented escalation when collections
  exceed 250k cards or p95 stays above 250 ms; it was not needed for this slice and keeps
  the exact `LIKE` predicate as a filter.
  The left filter sidebar mirrors the grammar with Today, Flags, Card State, Decks, Note
  Types, and Tags sections plus browser-local saved searches, separated by hairlines.
  Saved Searches and Today stay pinned at the top; the other five section titles are
  drag-reorderable (dropping on a title bar's top or bottom half inserts before or after
  it, and Alt+↑/↓ moves the focused section), and the order persists in this browser
  profile under `fsrs-cards.browse.section-order.v1`. Reordering never changes the rows
  inside a section. The sidebar is a single-scroll accordion (ADR 0159): section bodies
  keep their natural height, the only scrollbar is the filter stack below the fixed
  search row, and sticky opaque section headers stay visible while their content scrolls
  under them. The Browser has no section fractions or splitters; the primary Decks
  sidebar keeps its own resizable stack. The search row and a Collapse All / Expand All
  control stay fixed above the stack. Expanded state persists under
  `fsrs-cards.browse.section-stack.v1`; every section may be collapsed. Clicking the chevron or the title toggles a section; the title remains the
  drag handle. A small `↺` header button clears the typed query and pinned filter
  (`applySearch("")` plus `updatePinnedFilter("")`) and is disabled when both are empty.
  The View menu carries the same collapse/expand-all commands. A committed sidebar search
  opens matching sections temporarily without rewriting the saved collapse state. Drop
  position is measured against the whole title row, not the chevron. The Tags section
  begins with a fixed **Untagged** row (`-tag:*`, no count).
  Decks and Tags render as collapsible trees: paths and tags split on `::` indent one
  level per segment (12px), each parent row toggles its children with the disclosure
  arrow immediately left of its label, deck rows use segment names, and tag rows show
  subtree note counts. Clicking a parent `deck:`/`tag:` filter includes
  its descendants. The tree is never capped: the full collection is built and every
  nested value is reachable. `buildTagTree` indexes each level and sorts it once, and the
  Browser flattens expanded tag rows into memoized rows with stable callbacks so a facet
  click does not re-render the whole tree. The Browser tag tree is not virtualized: the
  first expansion of a very large tree still renders every visible row, while selection
  and filtering no longer re-render the whole tree and collapsed branches are removed from
  the render list. Virtualization remains the next escalation if a 10k-tag library still
  feels slow.
  The sidebar is a multi-select facet builder
  (`panels/browse/sidebarSelection.ts`). A plain click replaces the filter with that row;
  Ctrl/Cmd-click toggles inclusion and Alt-click toggles exclusion. Included values in one
  facet are ORed and facets are ANDed (`(deck:A or deck:B) (is:Review or is:Learn)
  -is:Suspended`); excluded rows show the selected background with a struck-through label
  and a leading `−`. Shift-click replaces that facet with the visible range from the
  previous anchor (rendered rows only, so collapsed branches are skipped) and keeps the
  anchor across consecutive Shift-clicks; an anchor in another facet falls back to adding
  the target only. Saved-search rows are whole-query macros: they replace the filter and
  ignore modifiers.
  Sidebar facet counts follow the active scope: `GET /v1/browser/counts` takes the same
  query, case sensitivity, and RSD condition as the card list and aggregates only the
  passing cards, so the counts agree with the table. With no query and no RSD they are the
  unchanged library-wide totals and collect no candidate ids.
  The **Filter** button beside the search form shows or hides a docked row builder
  (`panels/browse/elementFilter.ts`, `BrowseFilterStrip.tsx`, and
  `BrowseFilterManagerDialog.tsx`). The strip's chevron only collapses its row body; the
  top button hides the whole bar. Rows are ANDed and each row is Include or Exclude, with
  one toggle showing the current mode. Deck, Tag, State, and Note type are one row each with
  every selected value visible as a chip; rows with values are ORed. Deck orders the
  current context's branch first (latest `deck.selected`, then the review scope, then the
  review card's deck) and toggles `deck:`/`deckexact:` for subdecks. A tag row toggles
  `tag:`/`tagexact:` for child tags; choosing Tag opens its picker, which lists existing
  tags from the sidebar's tag tree with rolled-up note counts and hides synthesized `::`
  parents when child tags are off. At most one value picker is open: a click outside its
  row or keyboard focus leaving the row collapses it to chips. Suspended and Buried
  are separate boolean rows. Ranges cover importance, retention, stability, difficulty,
  interval, reps, lapses, and postpones; importance accepts a tier (`a`/`b`/`c`) filter or a
  numeric value range compared against the global label values. Dates cover relative or
  absolute last review and
  due date, plus a relative last-N-days or absolute added study-day range. Any row can be removed with its
  ×, including the last one: an empty builder is
  valid, keeps the **＋ Add row** action and a zero-row hint, and **Apply** then removes only
  the row-generated group while leaving typed text alone. The stored draft may be an empty
  list, and loading regenerates a row id when a stored id is missing or duplicated.
  Applying replaces only the canonical nested group in the layer that owns it (the working
  grammar or the pin), so typed text, saved searches, export scopes, and the AND with the
  pin keep working. The term picker allows one Include row per term and marks a used term
  as already added, so the user edits the existing row instead of adding an intersecting
  duplicate. Categorical values live in one row; a range or date term is one whole
  interval. Include + Exclude on the same term remains available for a donut; Suspended and
  Buried are one row each, and older saved filters with duplicates are flagged. Nullable
  range exclusions include cards with no value.
  The draft lives under `fsrs-cards.browse.filter-draft.v1`; the row cap lives under
  `fsrs-cards.browse.filter-row-limit.v1` (default 10, 5–20). Saved filters reuse the
  browser-local saved-search store: Save filter stores only the fragment, Save search keeps
  text and meaning with it, and the manager loads, renames, and deletes entries.
  The 1px separator between the filter sidebar and the card table is draggable without
  changing its layout size or the default appearance: the pane stays 230px wide by default,
  can be set between 150px and 480px, and always leaves at least 240px for the table. The
  choice persists per browser profile under `fsrs-cards.browse.filter-width.v1`; with the
  separator focused, Left/Right adjust by 10px (Shift 40px) and Home/End jump to the limits.
  The search box remains the source of truth for the SQL grammar. RSD is separate scope
  state beside that grammar, never a term in it. The frontend parser mirrors the tree-relevant
  backend grammar (implicit AND, `or`, parentheses, leading `-`, quotes) and the known
  facet values (deck, note type, tag, `is:`, `flag:`, the six Today buckets, and Untagged);
  terms it cannot represent stay as opaque text and are preserved, ANDed alongside the
  facet groups. A group containing nested groups is kept verbatim as one opaque clause,
  which is what makes the filter strip's canonical fragment survive facet edits; a flat
  all-facet group still maps to checks as before. A sidebar click serializes the selection
  canonically: facets in visual order, then opaque text, with multi-value facets
  parenthesized and multi-term Today buckets wrapped. `is:learning` maps to Learn, `notetype:` to `note:`, and
  case-insensitive matching follows Match case; unknown or wildcard values remain opaque.
  The sidebar's Filter tree box narrows the lists.
  Pressing Enter in that box opens only the branches that hide a match: sections with a
  hit and the collapsed tag/deck parents above it. Rows the user collapsed otherwise keep
  their state, including a matched parent's own children. Each matched row gets the
  selected-deck background (`--surface-3`), and the sidebar scrolls the first match into
  its vertical center. Every
  Today, Flags, Card State, Decks, Note Types, and Tags row shows its card total (the fixed
  Untagged row has no count); the
  totals come from `GET /v1/browser/counts` (deck rows roll up descendants so the number
  matches the `deck:` query) and refresh with the panel's other sidebar data. These filter
  counts count the query's matches, so they include suspended and buried cards; the Decks
  sidebar's workload counts below exclude them.
  Rows
  carry a flag, suspended, or marked accent in that precedence. The table uses
  Anki-style short headers with the full name and description in the tooltip and
  accessible name: Sort Field, Decks, p, RI, Due, Int, NR, 1R, Rep, Rev, Lap, Pos,
  Ret, Dif, ED, Sta, Back, Card, Type, Note, Note GUID, Card ID, State, Tags, Flag,
  Added, Edited, and Time. **Note GUID** is the note's stable identity, shared by every
  card generated from it; **Card ID** is the row's own `card_id`. Both are display-only
  (they do not sort), render in a monospace face, and start unchecked. The Browser row
  payload carries the note `guid`; the projection read joins `notes` for it, so no
  schema migration or stored column is involved. Card info and the row menu copy either
  value. The default visible set is Sort Field, Decks, Importance, Desired Retention,
  Next Repetition, Interval, Last Repetition, First Repetition, Repetitions,
  Reviews, Lapses, Postponed, Retrievability, Difficulty, and Stability; every other
  column is available but unchecked; every column, including Sort Field, can be
  unchecked, and zero columns shows a **Choose columns…** empty state. Widths drag from a
  header-edge handle, reset on double-click, resize with arrow keys, and persist under
  `fsrs-cards.browse.column-widths.v1`. The table keeps exact column widths, so
  narrowing one column never redistributes spare width into the others. **Sort Field**
  fills the remaining pane width and cannot go below 12ch plus the 8px side padding;
  dragging it fixes its width and double-click/Home returns to fill. Every other
  column's minimum is measured from the widest full cell on the current page — a hidden
  clone with the cell's computed font, plus 16px padding and a 2px buffer — with its
  character floor (3ch compact numeric, 4ch ED/Time) as a lower bound. Tags and
  Fields-submenu columns keep a 20ch base minimum and still grow when their content is
  wider. The measured minimum is the default width, the drag/keyboard floor, and the
  `aria-valuemin`; a narrower stored width renders at least that wide, and the table
  scrolls horizontally instead of ellipsizing values. Right-clicking any header opens
  the portaled column chooser. Its **Fields** submenu lists every note field in the
  collection; checked fields become columns immediately after Sort Field, sorted by the
  note-type field order, and a field column sorts by that note field through
  `note_search_fields`. The chooser's **Pin** section freezes the clicked column and
  every visible column to its left; the rest scroll under the sticky boundary, and the
  pin persists under `fsrs-cards.browse.pinned-column.v1` (a hidden pinned column falls
  back to the visible columns before it). The toolbar Columns button is gone, and the
  Browse menu's View → Columns remains the keyboard-accessible duplicate. A header click
  cycles ascending → descending → none; none is the API's collection order (note
  creation, then card ordinal), which is also the initial state. Rows with no value always
  sort last in both directions: the missing flag is ascending while only value keys and
  tie-breakers follow the requested direction. One shared `browser_sort.py` policy defines
  no value for the SQL compiler and the Python oracle — NULL metrics, blank text, zero
  Rep/Rev/Lap/Pos, Flag 0, and no Easyness ratio; real zeros (due today, importance, interval
  below 0.1 d, 0% retrievability) keep their place. The same rule fixes the
  SQLite/PostgreSQL and SQL/Python disagreement for mixed libraries and page windows.
  Retrievability is
  display-only because it changes with the clock; every other column sorts server-side
  and pages 50, 100, 200, 400, or 1000 rows at a time (default 400). The table is windowed
  (ADR 0220): only the rows inside the scroll viewport are mounted, and `aria-hidden`
  spacer rows above and below preserve the page's scroll height. Row height is measured
  from the first rendered row and the sticky header's height offsets the row area; four
  rows of overscan each side cover fast scrolling. The grid reports the whole page with
  `aria-rowcount` and page-global `aria-rowindex`, and exactly one rendered row is a tab
  stop. Changing the query, sort, page, or page size scrolls back to the top; a background
  refresh keeps the position. Selection, whole-match actions, and paging act on
  `page.items`, never on the rendered window. Column minima accumulate from rendered rows
  and may grow slightly as longer content scrolls in. Hovering a row for the configured
  delay (200–2000 ms, default 800; Settings → Browser search) shows a portaled scaled
  replica of the review answer face, anchored 20 px to the right of the pointer and
  top-aligned to it (vertically clamped). The frame is at most 450 px wide (capped to the
  viewport) and shrinks to the card content, never taller than 4:3 (height = width × 3/4
  at the cap); taller content is clipped at the bottom. The deck breadcrumb sits inside
  the frame, followed by the back only: the structured back face, the revealed
  image-occlusion face, or the plain `answer` text when the note type is unavailable.
  Because stock Basic-family backs repeat the question via `{{FrontSide}}`, that
  question can still appear as part of the answer. If the right side does not
  fit, placement falls back below the pointer, then left; it never opens above the
  pointer, and a viewport too small for any side uses the least-displaced clamped
  candidate. The pure rules live in `previewPosition.ts`. Leaving the row, scrolling,
  pointer-down or click, opening or retargeting the card editor (click, Enter, row menu,
  toolbar, or the floating window), a table or pane resize, window blur or hiding, Escape,
  a page reload or delete, and pane unmount all dismiss it and cancel a pending reveal.
  Dismissal first renders the layer hidden (`display: none`) for one painted frame and
  only then removes the portal, because detaching a fixed layer with a transform-scaled
  child in the frame it was last drawn can leave a stale composited tile on screen until
  a full repaint. Before revealing, the panel revalidates the card against the current
  page, the captured
  row's DOM identity, the panel's visibility, and the element under the pointer. A
  module-level owner registry (`shell/hoverPreviewOwner.ts`) is claimed before the preview
  state is set, and the preview component renders only while it is the current owner, so
  split panes and detached windows cannot leave two thumbnails on screen; the portal
  deliberately carries no paint containment so a replaced or unmounted fixed layer cannot
  leave stale composited tiles. Importance shows
  the configured label by default (the card's resolved tier and source, or the nearest
  label for a note average), with each card type's label and value in the tooltip. A note
  with sibling cards shows the note average and a per-card breakdown. The column chooser's
  **Importance display** section switches between **Importance.labels** (default) and
  **Importance.values**, persisted per profile under
  `fsrs-cards.browse.importance-display.v1`. Sorting still uses the numeric average, and the
  content measurement considers both forms, so switching modes never changes the width.
  Desired Retention resolves card → deck →
  preset, Interval is current `due − last_review`, First/Last Repetition use review-log
  study days, Reviews counts Review and Relearning (not learning), Postponed is the
  append-only count of reschedules that moved the card later (advances are logged but not
  counted), Time is mean review duration in seconds, Difficulty
  shows the stored FSRS value on its native 1–10 scale (up to one decimal), and ED is the
  experimental `(interval ÷ stability) × 10` relative score with one decimal and no sign.
  Sorting stays on the raw ratio because the scale is monotonic. The Due cell reads `—`
  for a card that has never been studied (a new card has no scheduled due). Otherwise it
  shows one representation at a time, chosen in the column chooser's **Due display**
  section: **Due.date** (the default) shows the calendar day, except a learning/relearning
  card due today, which shows its clock time; **Due.days** shows the relative offset
  only. The cell's `title` carries the exact local date and time (`dueCellTitle`), or
  “New card — no scheduled due yet”. The value is colored by state — learning yellow,
  relearning orange, due today light red/pink, overdue red — and suspended/buried cards
  stay uncolored. The choice persists per profile under
  `fsrs-cards.browse.due-display.v1`. The content measurement considers both formats for
  the Due column, so switching modes never changes its measured minimum or width; without
  the cross-day time, that minimum is the calendar-date width. Card info keeps the full
  date, time, and relative offset (`formatDueFact`).
  `sort=due` uses the internal due timestamp, but
  `MISSING_RULES` in `browser_sort.py` treats state 0 as missing, so new cards sort last
  in both directions. Card info uses the same rule.
  Back, Sort Field, and note-field cells render through
  `noteTypes/fieldText.ts` (`fieldDisplayText`) as one line of learner-facing text: links
  keep their label, embedded images their alt text, HTML tags and entities are removed, and
  whitespace collapses to one space; a replaced link or embed gains a space where it would
  otherwise touch a word. A field column whose name marks a user note or an AI note carries
  the role accent in its header and cells, and its hover preview renders the labelled note
  block. Sorting and search keep the stored value; every card face renders the field as
  Markdown. Reschedule… appears in
  the Review card menu, the Browser row menu, and the Cards menu (single or multiple
  selected cards): one shared dialog sets an absolute study day from a short duration or an
  inline calendar and classifies each card against its own due day as postponed, advanced,
  or unchanged. Only `due` changes; the FSRS memory state stays; the card is unburied; and
  only postponements increment the per-card counter. **Spread** distributes a multi-card
  selection evenly across an inclusive range, highest importance first. The Deck
  column and the Card info dialog render the canonical `Parent::Child` path as a
  breadcrumb (`›` separators, muted ancestors, bold leaf, with paths deeper than four
  levels collapsed to the first three plus `…` and the leaf); the full path stays in the
  hover title with the same `›` separators, and `::` remains the storage, search, import,
  and export form.
  Selection is click, Ctrl-click, and Shift-click, and the table is an ARIA grid
  (`role="grid"`, `aria-multiselectable`, `role="row"`/`gridcell`/`columnheader`) with a
  roving tab stop: one row is focusable, Arrow/Home/End/Page move focus and select, Shift
  extends from the anchor, Ctrl/Cmd moves focus only, Space toggles, Enter opens the editor,
  Escape clears, Ctrl/Cmd+A selects the page, Delete moves the selected notes to the Recycle Bin, and Shift+F10 or the Menu key
  opens the row menu. When the result spans pages, **Select all N matching** loads the
  whole match set page by page (up to 5,000 rows) into the action selection while the table
  keeps showing one page (ADR 0158). The pager and the right-click row menu preserve that
  selection, and view/search changes, a table refresh, or **Select none** drop it.
  Row-scoped actions (edit, card info, importance, retention) are disabled for a whole-match
  selection; flag, tags, deck, mark, suspend, bury, reset, reschedule, delete, review,
  export, and **Change Note Type…** use every selected row. Change Note
  Type converts each selected note to one target type through the shared positional
  mapping and the same Image Occlusion/Multiple Choice rules as the Notes editor; the
  dialog lists the selected source types and any dropped values, refuses the whole
  selection when a source is blocked, sends one `PATCH /v1/notes/{id}` per note with
  bounded concurrency, and bumps `noteTypes.changed` so the sidebar counts and Note Types
  panel refresh (ADR 0165). Keyboard selection delays the embedded editor swap by 250 ms so
  arrow browsing does not remount it per key, and a modifier-click never starts a drag.
  Right-click opens a portaled, viewport-clamped row menu whose roving focus supports
  arrows, Enter, Left/Right, and Escape, restoring focus to the row on Escape or an
  in-browser action (ADR 0066). Its first entry is a **Review** submenu with
  **Standard**, **Forced**, and **Cram (practice)**; it emits `review.adHocRequested` with
  the selected card ids (or the effective match query and RSD condition) and never calls
  `POST /v1/sessions` (ADR 0204). The Browser Cards menu and Quick Search use the same
  submenu. Every Browser filter-tree row — Saved Searches, Today, Flags, Card State,
  Decks, Note Types, Tags — also opens the shared `ContextMenu` Review submenu; it uses
  only that row's set (deck ids or the facet query, plus a saved search's stored RSD, never
  the current search/pin/RSD) and disables suspended/buried state rows. Suspended and
  buried cards are skipped by the backend.
  The action
  bar and row menu edit, suspend/
  unsuspend, bury, flag, set note importance (all sibling cards inherit) or set card
  importance (the selected cards override) with a/b/c, or clear the override, or delete
  the selected cards (note deletion is confirmed); card is the direct/default scope. A
  whole-match selection applies every
  bulk action to all matching cards and also travels as one drag (ADR 0214).
  Dragging a row that is part of the selection (or any unselected row on its own) onto a
  **Flags** row sets that flag on every dragged card (**No flag** clears), onto a **Decks**
  tree row moves the affected notes to that exact deck, and onto a **Tags** tree row adds
  that exact tag to every affected note (add-only; an existing tag is left alone). Only
  real tag rows are targets, never synthetic `::` parents; Today, Card State, Note Types,
  Saved Searches, and section headers ignore the drop (ADR 0063). Flag is per card while
  deck and tag are per note, so a deck or tag drop updates every card of those notes. A
  whole-match drag plans against the resolved match rows, not the visible page, and each
  drop issues one bulk request per 500 ids (undo and redo split the same way); it shows an
  inline message, emits `cards.changed`, and reloads the
  table and filter lists. Drops that would change nothing skip the request. By default a
  **deck** drop asks first when it affects 50 or more cards (`Move 60 cards (12 notes) to
  “Parent::Embriology”?`); tag and flag confirmations are off, and Settings → **Drag and
  drop** controls all three plus the shared card threshold (1–2,000) in this browser
  profile (ADR 0065). The toolbar's Undo/Redo buttons (after the search spacer, before the
  card count) and an inline Undo/Redo link keep a bounded in-memory history of drag
  updates: undo issues inverse commands in 500-id parts, redo reissues the forward command
  over the items that changed, and Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, and Ctrl/Cmd+Y work while
  the table has focus. The history covers drag drops only and resets with the panel or the window.
  Double-click or Enter loads the row into the embedded **card editor** pane (ADR 0039):
  the shared `noteEditor/NoteEditor`, mounted through `panels/browse/BrowserEditCard.tsx`,
  starts open at 60% docked at the bottom and can be docked right (fields above a stacked
  Front/Back preview with a horizontal divider) or resized by its border. There is no
  separate "Card editor" header row: the editor's own top bar carries the single-line
  `Note | Card | Deck | New` controls (labels shortened only in this embedded editor),
  the preview swap, an open-in-window icon in the free space just before the divider, and
  the host controls **Dock right/bottom** and **Hide** on the right (the pane toggle itself
  lives in the browser's top search row). The browser editor's formatting tools collapse to a rounded grab
  bar above the first field and slide open on hover or keyboard focus; preview face titles
  and field titles render slightly smaller here. A pane toggle pinned in the browser's top
  search row always restores a hidden editor, even with an empty selection. The
  open-in-window icon, or the blue window icon in the search row, opens the editor as a
  floating in-app window (drag to move, corner to resize, ×/Escape to close) that returns
  to the browser with the same row focused and scrolled into view. Every editor window
  opened from it — Fields, Card types, Choose Note Type, Preview, New deck, Open note —
  stays above the editor content; the portaled Fields and Card types windows also cover
  the floating window's own chrome. Escape closes the topmost overlay first, and ×/Escape
  confirm unsaved edits through the editor's close path. Preview windows follow ADR 0127:
  a single Escape closes only the topmost preview and that keypress is consumed; later
  Escapes follow the focused host's normal behavior. New preview windows use
  `shell/useEscapeToClose.ts` (owning document, capture phase, focus-scoped), and stacked
  floating windows share `shell/floatingWindowStack.ts` so one Escape closes one window.
  Opening
  it collapses the embedded pane; closing restores that pane only if it had been visible.
  While the embedded pane is open, the selection/action bar below the table is not rendered,
  so the table and pane keep its space; hiding the pane renders it again with the selection
  intact. The floating window is an overlay: opening it closes the embedded pane, so the bar
  is visible while the floating window is open. The top bar's pager (Previous/Next) only
  appears when the result exceeds the page size; the result count then reads `1–100 of 240`
  with the default page size instead of the total. Visible
  columns, column widths, saved searches, and the pane's dock/size geometry persist in
  this browser profile under `fsrs-cards.browse.*`; the split/preview toggle is
  host-owned while embedded. The pane starts hidden when the Browser opens unless the
  per-user `browser_settings.editor_open` preference is on (Settings → **Browser
  editor**). That preference follows the account across browsers and devices: the
  Settings checkbox and the pane's show/hide toggle both update it (ADR 0092), while
  choosing a layout from View → Editor Layout only reveals the pane for the session.
  The toolbar starts with a **☰ Browse** menu button (ADR 0078): a two-pane popover with
  the seven Anki-style menus (Edit, View, Notes, Cards, Go, Assistant, Help), their
  actions, state-aware enabled/checked items, and submenus. It renders inside the panel and
  is never portaled, so a detached popout keeps it. Unimplemented Anki commands appear
  disabled with a `soon` hint. Chords the browser reserves are unbound and the rest moved
  to Alt-safe equivalents (flags Ctrl+Alt+1–6, mark Ctrl+Alt+K, tags Ctrl+Alt+T/Shift+T,
  deck Ctrl+Alt+D, suspend Ctrl+Alt+J, bury Ctrl+Alt+B, card info Ctrl+Alt+I, help
  Ctrl+Alt+H); the help topic lists the full map. Panels use in-panel confirmation
  dialogs rather than native window prompts. A confirmation dialog owns the keyboard while
  it is open (`shell/useFocusTrap.ts`): Left/Right (or Up/Down) select an action, Enter
  presses the selected one, and Escape cancels. The row menu, floating editor window, and
  shared context menu portal to the owning document (`shell/portalTarget.ts`) so they also
  stay in a detached window. **Notes → Find Duplicates…** opens an in-panel modal that
  scans active notes of one note type by one normalized field
  (`GET /v1/browser/duplicates`), shows each member's review count and last six grades,
  defaults the keeper to the most-reviewed copy (ties to the oldest), and hands the
  non-keepers selected by the single keeper radio to the existing Recycle Bin confirmation
  (ADR 0229).
- Panels receive `PanelProps` (`instance`) and use `useServices()` / `usePlatform()`.
- Each panel's `definition.ts` is its only registry coupling. It imports shared shell
  services, never another panel or the registry.
- Panels never import another panel, the registry, Dockview, or Tauri APIs.
  `tests/panelImports.test.ts` enforces this.
- Dialogs carry a `?` icon instead of a Help button: hovering or focusing it writes a
  one-line hint to the status bar (`status.hint` on the event bus) and clicking opens the
  matching page under `docs/help/` through `platform.openExternal`.
- Panel config is JSON and versioned. It contains references and presentation state,
  never note or card content.
- Cross-panel communication uses the typed event bus; payloads carry IDs, not objects.
- **Notes / Card Editor:** a create/edit window, not a library list. The top bar has
  Type, Deck, Retention, and Importance on uniformly sized controls; the left pane previews
  the generated card with a Front/Back toggle (card tabs only when several cards are
  generated); the right pane holds the fields — Multiple Choice `choice_1`…`choice_12`
  fields included, each
  rendered like any other field with the correct-answer radio at the start of its header
  action strip (one group for a single-answer type, independent toggles for a multi-answer
  clone; the radio stores the letter for the field number, so `choice_5` = e; disabled on
  non-choice fields) — tags, and actions. A three-row toolbar above the fields carries
  Fields…/Cards…/Type settings/Preview plus style, paragraph, and insert groups; bold,
  italic, strikethrough, underline, highlight, colour, alignment, lists, links, images,
  indent/outdent, rule, ™ and Cloze insert Markdown or the safe tags, while math and
  abbreviation stay disabled; the per-field `<>` button toggles Markdown source (ADR 0035,
  ADR 0058, ADR 0126). **Insert media** opens a two-item menu: **Choose from media
  library…** shows the shared searchable picker in insert mode (all kinds, with an
  All/Images/Audio/Video filter) and embeds the chosen item as `![name](media:<uuid>)`;
  **Upload from this device…** uploads an image (PNG/JPEG/WebP up to 10 MB), MP4 video up
  to 250 MB, or MP3/WAV/M4A/AAC/OGG/FLAC audio up to 80 MB from a file picker. Files can
  also be pasted or dropped directly onto a field, with at most two uploads in flight.
  Both paths insert `![name](media:<uuid>)` at the captured selection
  (append if the field changed during the upload), cache the local blob for an immediate
  preview, and emit one `media.changed`. The reference renders an `<img>`, a controlled
  `<video>`, or a controlled `<audio>` according to the stored MIME type (ADR 0129). The
  captured-selection insertion is a shared pure
  helper, also used by Fast Add (ADR 0107). **Image from URL** keeps the HTTPS-only path, and
  **Open media library** opens the Media Library. **Link selection to media** captures the
  selected field text, opens the same picker in link mode, and replaces the
  selection with `[text](media:<uuid>)`; the item stays out of the layout until clicked
  (ADR 0121). On every card face, a `media:` link opens the image in a draggable,
  resizable floating window instead of navigating. Undo/redo sit at the left of the first
  toolbar row and cover only field text: typing is grouped into ~700 ms runs, toolbar edits are
  discrete steps, and the stack (100 entries) resets on New/Open, a note-type or field-list
  change, Save, and Image Occlusion canvas edits (ADR 0122). Ctrl/Cmd+Z,
  Ctrl/Cmd+Shift+Z, and Ctrl/Cmd+Y work while a field editor is focused; the listener is
  attached to the editor body, matches `[data-field-editor]`, and runs in the capture phase
  so it follows a detached pane and beats CodeMirror's default keymap. Fields use
  `MarkdownFieldEditor`, a source-preserving CodeMirror 6 editor (ADR 0126): a complete
  inline link hides its brackets and `(target)` and shows the label in the card-link style,
  the label remains editable in place, emptying it removes the whole link, adjacent
  Backspace/Delete removes the link as a unit, and the field's `<>` toggle shows the raw
  Markdown. Raw Markdown remains the stored/exported value; CodeMirror's history is not
  installed, and the view is recreated when Dockview moves the pane to a popout. Selection
  drawing makes the caret a 2 px bar in the theme's text colour and paints the selection
  with `--accent-soft`; native inputs use the same caret colour at platform width. Images
  and other Markdown stay raw. Inline replacements trim the selection's outer whitespace but
  leave it in the field, so a double-clicked word keeps the following space when wrapped or
  linked. The preview has **Front** and **Back**
  tabs; Front starts selected whenever a card is opened, the chosen face survives editing
  and saving, and opening another card (New, a different note, Card type, or Note type)
  resets to Front. The Back tab renders the card as Review does after Show answer: the
  question and answer for Basic and Cloze, the revealed result for Multiple Choice, and
  the mode-aware unmasked image for Image Occlusion. The pane applies the active
  template's scoped CSS (`render.css`, ADR 0040). An empty face says “Empty front” or
  “Empty back” in place of its content. For field-based
  Multiple Choice the face renders the template segments, so `{{choices}}` and
  `{{correct_answers}}` appear where the template places them (ADR 0050); previews use
  authored choice order. A non-empty field named like a user note or an AI note renders as a
  labelled role-tinted block (amber **User note**, violet **AI note**); a blank field
  renders nothing, and renaming the field removes the treatment. Cloze and Image Occlusion
  cards build their answer strings directly, so they do not render these blocks. The Cards window offers the generated tokens in its insert menu,
  shows a **Generated** chip row under the template editor (`{{choices}}`; also
  `{{correct_answers}}` on the back) that inserts or removes each token and marks the ones
  in use, and offers a factory-template restore. Templates also accept Anki's special
  fields, conditionals, and filters (ADR 0135); the insert menu groups the special fields
  and a filter selector wraps the chosen field, and previews evaluate them with the
  editor's actual tags, deck path, flag, and card id (sample values elsewhere).
  The stock Basic back templates include `{{FrontSide}}` at the top; the back face
  itself renders only the answer template, so removing that token shows only the
  answer. Every stock back ends with `{{source}}` after a blank line; the cloze and
  image-occlusion renderers append it after the generated answer. `{{hint:…}}`/`{{type:…}}`
  render collapsed hints and inline typed boxes in both preview and Review. The top bar orders Note type, Card type (a compact card
  selector that drives the preview), Deck | the pane-layout icon; ⋯ menus beside those
  three controls open Fields…, Card types…, and a New deck window.
  The top action bar also carries the shared card-flag button (ADR 0100). It shows the
  flag of the card selected by the Card type control; one click toggles the last-used
  color (default Red) or clears it, and double-click, ArrowDown, or right-click opens the
  six-color palette plus No flag. The editor matches that preview card to a saved card by
  `(template, ordinal)` and reads/writes its flag through `GET/PUT
  /v1/cards/{card_id}/flag`; flags refresh on `cards.changed` without reloading the note
  or discarding a draft. A new note or an unsaved card shows the button disabled. The
  Browser passes the selected row's `card_id` as the initial card, so the editor opens on
  that card; a later Card type change moves the flag target without changing the row
  selection.
  The Preview button opens a window that is an exact replica of the review card at
  repetition time: the note-type · template kicker, the question, options, and the answer,
  plus the review's bottom bar — a label-sized centered **Show answer**
  or the four ratings once revealed, with the inactive ⋯ actions button at the right.
  Clicking Show answer, an option, or a rating behaves like the review face. Card tabs (for
  multi-card types) and Close sit above and below the replica.
  **Delete note** sits in the top bar immediately left of the pane-layout toggle (in the
  embedded browser editor it follows Dock/Hide, with the floating-window icon in the bar's
  free space) and still asks for confirmation.
  Open…, New, Save, and Close are a right-aligned row
  pinned to the bottom of the editor, with a ⋯ menu and read-only
  `Retention: … · Importance: …` status text at its left in the blue focus color (the menu
  sets both values: retention, and the note's importance a/b/c or Default (c)).
  The importance menu also shows where the current value comes from (the note tier or the
  default c) and warns when sibling cards override the note
  ("N of M cards override this note"); Open… is a searchable window, Preview sits at the end of the tags
  row, and the old
  Draft/Saved pill is gone. **Close** warns when the draft differs from the saved note
  (every field, tag, importance, retention, type, and choice), offering **Discard and close**
  or **Keep editing**; a clean editor closes immediately. In the Notes panel, Close asks
  the shell to remove the pane and return to the pane shown before it, restoring the
  replaced pane when necessary. In the browser's embedded editor it hides the pane, and in
  the floating card window it closes the window. There is no deck filter. **Open…** is a
  searchable picker. The Type control is a button that opens the floating, resizable
  **Choose Note Type** window (filter, list, Choose / Manage… / Cancel). Changing type keeps a
  per-type draft of the fields and correct marks, maps positionally, and applies on Save; a
  new note may switch freely, a saved non-MC note may move to MC with a warning, and MC notes
  may not leave the family or move from multi- to single-answer (ADR 0047). Choosing a refused
  target opens a message explaining the rule, leaves the picker open on the note's current
  type, and changes nothing; the server still rejects such a save with 422. **Manage…** opens
  the **Note Types** window (note counts, Add… by cloning an
  existing type, Rename…, Delete, Options…, Close), and **Options…** edits the type's
  LaTeX header/footer and dvisvgm flag. Built-in types are shared rows with per-user
  name/option overrides; custom types belong to the profile (ADR 0030). A vertical
  separator resizes the preview (20–70%, remembered), and the pane-layout icon toggles
  the two-area view and editor-only. Field editors start one line tall and grow with their
  text (CodeMirror's content height); the Tags input is a fixed bar above the bottom
  actions. The toolbar starts
  with field Undo/Redo, then the type-settings gear, then style, paragraph, and insert
  groups, with Cloze (for Cloze notes) and Clear field. An Image Occlusion note replaces the field list with
  a native-Anki-style canvas while its mask editor is visible (ADR 0108, ADR 0112): the
  ordinary toolbar stays and its first row adds the Anki Dashboard/Table-refresh buttons
  for Toggle Mask Editor (Ctrl+Alt+Shift+M) and Reset Image Occlusion; the canvas has a
  full-height left rail (Select, Rectangle, Ellipse, Polygon, Text, Fill) and Anki's mask
  toolbar (mode dropdown, undo/redo, zoom out/in/reset, translucency, delete, duplicate,
  group/ungroup/select all, alignment). A new shape is selected with eight resize handles;
  drag to move, drag a handle to resize, Delete removes it, Ctrl/Cmd+D duplicates, and
  Ctrl/Cmd+Z/Shift+Z undo and redo. Ctrl/Cmd+wheel zooms around the pointer and
  Space-drag pans; `[`/`]`/`F` also zoom. Fill opens a basic/custom/native/screen color
  picker and recolors a clicked mask or its group; text is Anki's white Arial object.
  Legacy freehand/arrow shapes still render but are not tools. Toggling the mask editor
  shows Header, Back Extra, and Comments in the normal field editor; reset confirms,
  clears the masks, and returns to the image picker when adding. Each mask or grouped set
  becomes one card and the preview panels render its masks.
  Fields… opens a floating **Fields for {note type}** window that moves by its title bar,
  resizes from its corner, and detaches into its own window. It is split by a draggable
  divider (default 38% left): the left half holds the ☰ menu, the note type's field list
  with the field count, and the selected row; the right half shows **{FIELD} FIELD
  SETTINGS** with a fixed three-line Description box and a bordered Options box whose
  checkbox rows sit one per line. The ☰ menu toggles **Organize fields** (drag rows to
  reorder) and sets one note-type Font and Size applied to every field. Add, Delete
  (two-step confirm), and Rename sit on the footer's left with Save and Cancel on the
  right; Save persists the whole list. Renaming or deleting a field migrates note
  values and template references, and editing a built-in type materializes a user-owned
  copy (ADR 0032). Cards… opens the floating **Card types for {note type}** window, which
  moves when its title bar is dragged and resizes from its bottom-right corner, and whose
  two halves are headed **Template** and **Preview**. The Template half has a
  three-line options menu and the preview swap at the left of its tab strip, Front / Back /
  Styling tabs, and a field box plus a small insert (+) button at its right; the Styling tab
  edits the selected card type's own CSS (stored as `render.css`, ADR 0040), applied to the
  preview and to the Review card with every selector scoped under the card. The Preview
  half has Front / Back tabs and a ⋯ preview-options menu at its right. The bottom row
  holds the Card type selector, Generate box, and Yes/No Type-the-answer toggle on the
  left, with Save and Cancel on the right. The three-line menu offers Restore to Default,
  Add Card Type…, Rename Card Type…, Remove Card Type…, Reposition Card Type…, the disabled
  Deck Override…(off), Copy Info to Clipboard, and the disabled Browser Appearance…. The
  insert button appends the selected field's token to the active template tab. The split
  halves are draggable; the swap icon cycles Both / Preview only / Template only, and the
  preview menu toggles Fill Empty Fields, Night Mode, and Add Mobile Class. The same editor
  backs the Note Types panel. Save persists the complete template list;
  adding a card type creates its cards for existing notes and removing one soft-deletes
  them (ADR 0033). Neither edits
  note-type fields or templates; ADR 0004 defers that. Fields are raw Markdown text rendered
  through `CardMarkdown` (GFM plus a sanitized `u`/`mark`/colour/alignment subset, ADR 0058);
  the stored value, delimited text and Library JSON keep the markup verbatim. The browser's list columns
  show that raw source, while every card face renders it. Retention and importance apply to all
  cards of the note; retention is a card-level override (`retention_override`) and
  `NoteOut.retention_mixed` reports disagreement. The new-deck input accepts
  `Parent::Child::Leaf` paths and creates missing ancestors; the deck rename dialog accepts
  a full path too, moving the deck under the created/resolved ancestors with the last
  segment as its name, and rejects moves into its own subdecks. New notes require a deck; the
  tree's Top level cannot hold notes. Tag names may contain `::`; the store normalizes them
  to lowercase, and a hierarchical tag tree is future work.

- **Media Library:** the `media` pane, titled **Media Library**, is a maintenance browser
  over the companion store (ADR 0110, ADR 0123, ADR 0124). The toolbar starts with a
  **Library | Recycle Bin (N)** toggle, followed by All / Images / Audio / Video tabs,
  a debounced name+tag search, an All/Used/Unused filter
  (library only), a List/Thumbnails toggle, a tag-pane toggle (library only), sort +
  direction, page size (25/50/100), Refresh, **Move unused to Recycle Bin (N)**, and a help
  button. The bin hides usage/tags/delete-unused, sorts by Deleted, and shows Restore,
  Delete permanently…, and Empty Recycle Bin… for the selection. List mode is a
  sortable `role="grid"` table with resizable columns (device key
  `fsrs-cards.media.column-widths.v1`), a checkbox column, thumbnail, name, tags, kind,
  dimensions/duration, size, created (or deleted) date, usage, and an action. The Name
  column fills the pane unless explicitly resized. Grid mode uses responsive tiles with a live CSS
  `--media-thumb-size`; Ctrl/Cmd + +/- or wheel and the toolbar slider adjust the size up
  to the profile's `thumbnailMax` (default 320, range 160–480, Settings → Appearance,
  `fsrs-cards.media.v1`). Pages come from `GET /v1/media` with `kind`, `usage`, `q`,
  repeated `tags`, `deleted`, `sort`, `direction`, `limit`, and `offset`; the response carries
  `total`, `total_bytes`, `unused_count`, `kind_counts`, `tag_counts`, `recycled_count`, tags per row, and a
  derived `kind`. A Zotero-style collapsible tag pane shows scoped or library-wide counts,
  filters tags as you type, supports multi-tag AND filtering, drag-to-tag (Shift-drop
  removes), and a right-click Rename/Merge/Delete/Apply menu against
  `POST /v1/media/tags/{rename,delete}`; **Manage tags…** exposes the same operations. The
  Details pane has Info/Tags/Used-by tabs; tag editing uses `PATCH /v1/media/{id}` for one
  item or `POST /v1/media/bulk-tags` for a selection, and renaming uses the same PATCH
  while showing the used-by impact list. The single-item dialog also calls
  `GET /v1/media/{id}/tag-suggestions`: existing active tags are ranked in precedence tiers
  (image title/alt/link, note tags and nearby text, co-occurrence on other images in the
  same notes, then optional semantic neighbours from the note index), with semantic-only
  results capped at two by default and no popularity-only or automatic writes (ADR 0130).
  Settings → Assistant & automation adds profile-local media controls: show/hide, maximum
  chips (4–12, default 8), semantic matching, similarity threshold (default 30%),
  semantic-only cap (0–5, default 2), and context notes (1–10, default 5); the precedence
  tiers and internal support/share floors stay fixed (ADR 0131). Chips are advisory and
  disappear as
  the tag field gains them. Selection is
  page-scoped (click, Ctrl/Cmd, Shift, checkboxes, header checkbox) with the shared
  `rowSelection` keyboard helpers; grid navigation is column-aware. Space toggles, Enter
  opens details, Delete/Backspace opens the confirmed move-to-bin (library) or
  permanent-delete (bin) flow, Ctrl/Cmd+A selects the page, Escape
  closes menu/preview/details, and Shift+F10 opens a `ContextMenu`. A 400 ms hover preview
  uses the single-owner `hoverPreviewOwner` slot and the shared `shell/previewPosition`
  math; its frame starts at a 420 px base, is capped at 45% of the window width and 55% of
  its height, and never upscales past the image's natural pixels. The collapsible details pane fetches `GET /v1/media/{id}` and lists the notes using
  the item (title, deck path, updated date, **Open note** via `note.editRequested`), with
  **Copy reference** and the status-appropriate delete/restore actions. Per-item delete keeps the 409 in-use rule;
  `POST /v1/media/bulk-delete` moves only unused selected IDs to the bin;
  `POST /v1/media/delete-unused` moves unused items matching the current type/search
  across pages. Soft delete and restore emit `media.changed {deleted:false}`; purge and
  empty emit `{deleted:true}` so `MediaProvider` stops serving them and clears cached
  thumbnails. `POST /v1/media/{restore,purge}` and
  `POST /v1/media/recycle/empty` drive the bin (ADR 0124). Every destructive action uses
  the in-panel `MediaConfirmDialog`; native prompts are not used because they do not gate
  the action in the desktop WebView. List/grid thumbnails are client-generated and
  cached in a separate small LRU: images use `createImageBitmap`, video rows draw a first
  frame through a two-slot decoder only when near the viewport, and audio rows use the kind
  icon. The details pane and hover preview use the full-blob
  `MediaProvider` cache, which remembers each blob's kind so an embed can choose its
  element without another request. The panel reloads on `media.changed`, `cards.changed`,
  `note.saved`, `note.deleted`, and `library.changed`, and persists view/sort/direction/
  page size/details-open under `fsrs-cards.media.v1`. `CardMarkdown` delegates `media:`
  embeds to `MediaEmbed`, which resolves the blob and renders `MediaImage`, a video
  player, or an audio player; it resolves `media:` link targets into the floating
  `MediaLinkViewer` and keeps the existing path for external HTTPS images. An image in that
  viewer renders through `ZoomableImage` (`src/media/imageZoom.ts`): fitted on open,
  fit-relative 1–8×, clamped pan, Ctrl/Cmd+wheel and Ctrl/Cmd +/−/0 zoom, pointer pinch,
  drag-to-pan when zoomed, and a −/percentage/+/Fit toolbar; video/audio and inline card
  images keep `MediaEmbed`, and `FloatingWindow` still owns Escape (ADR 0149). The Media
  Library details image preview opens the same viewer. A media link's
  text is the visible card text; its reference still counts as media usage because usage
  scans every `media:<uuid>` occurrence in the field text (ADR 0121). The Review panel's
  window keydown guard treats `audio` and `video` as typing targets, so Space and the
  rating keys do not fire while a player is focused (ADR 0129).

## Session UI

- **Start session (composable set, Slice 15, ADR 0045):** choose a scope
  (deck/subtree, tag, saved group), a **filtered** universe (every matching card, due or
  not; new cards only when explicitly included), an optional **target**, optional
  **weighted** allocation (a saved profile or per-deck weights), an optional **ahead** axis,
  category order, importance-first/due-first, and randomization. The panel shows a running
  set and its remaining/reviewed/dropped counts. Starting a set pauses the running one,
  never abandons it.
- **Session history:** the newest 20 sessions with status, scope, and
  planned/reviewed/skipped counts. The **Scope** column names the set's deck path,
  tag, query, saved group, card selection, or “All due cards”, so a paused set is
  identifiable before it is resumed. Rows support single, Ctrl/Cmd-toggle, and
  Shift-range selection, Arrow/Home/End/
  Page navigation, Ctrl/Cmd+A, Escape, Space, Enter/double-click resume, and Shift+F10 or
  the context-menu key. While the panel is the active pane, Ctrl/Cmd+A selects every
  loaded row from anywhere in the panel — the grid, the header, the toolbar, or the
  background (including a sidebar button that still has focus after opening it) — without
  moving focus; text fields, open menus, and modal dialogs keep their native select-all.
  A toolbar and a per-row `⋯`/right-click menu offer **Resume** (one paused set; the
  running set pauses), **Pause** (the running set), and **End** (the selected
  running/paused sets, after an in-panel confirmation). End is terminal for the set but
  keeps the row and its counts; unreviewed cards remain in the collection. The table stays
  visible during refreshes and reports action results in a live region.
- **Session recycle bin:** the History / Recycle bin toggle switches the same table and
  selection model, including the panel-wide Ctrl/Cmd+A. History adds **Delete** (soft
  delete): it confirms, moves the selected rows out of history, and keeps their logs,
  statistics, and allowance tags; an active set is paused first. The bin lists only deleted sessions newest-deletion first and offers
  **Restore** (clears the flag; status is unchanged, so a paused set is resumable) and
  **Delete permanently** (confirmed; removes the session and its item rows but never the
  review logs). Purge warns that ahead/filtered reviews will count as normal afterward.
  There is no automatic purge.
- **Filtered + weighted:** weights resolve over the first-level deck branches present in
  the filtered universe (the selected decks when the scope is deck-only; otherwise each
  card's top-level ancestor). A branch with no eligible member receives no slots and the
  coverage reports the unallocated remainder.
- **Weighted review:** target count, per-deck weight rows (0–100, one decimal), saved
  profile selection or save, ordering/randomization settings, and the returned allocation
  (effective target, per-deck allocation/eligibility/shortfall, learning outside). The
  existing Review panel handles the queue.
- **Review:** after the queue empties on an ahead-enabled session, show a warning and a
  horizon/target form that appends ahead cards. Ahead/filtered review results show up in
  statistics and session history by kind.
- **Review:** multiple-choice cards are served through the presentation endpoint. Choices
  are the note type's `choice_1`…`choice_12` fields, discovered by name and sorted
  numerically (ADR 0128); the correct field uses the letter for the choice number. Correct
  options are assigned random display positions first, the distractors fill the rest, and the
  list is labeled `a)`, `b)`, `c)`, … in display order up to `l)`. Selecting a choice only
  marks it
  (a card with one correct answer uses a radio group, two or more use checkboxes, regardless
  of the type's authoring permission); **Show answer**
  submits the selected IDs and reveals the template back, with correct rows green,
  selected-wrong rows red, the template's `Correct answer(s): c), d)` line, and the
  Correct/Incorrect verdict. Correctness is an exact set match (ADRs 0046, 0050). Choice
  rows keep the radio/checkbox, letter, and text on one line on the card background,
  inherit the card's font size/family, and can be restyled through the template CSS
  (`ul`/`label`); long text wraps under itself, and a paragraph gap separates the stem from
  the list. The Preview window reveals the back without requiring a selection and applies
  the same scoped template CSS as the live preview and the Review card. Every card face
  uses the global `.card` base (`text-align: left`) and `TemplateSegments`' left-aligned
  80ch column; the face wrappers do not set `text-align`, so a note type's scoped CSS
  still overrides the alignment. The template editor's Back label is preview chrome
  outside the card flow, so its Front and Back first lines share the card origin
  (ADR 0203). It is a non-modal
  `FloatingWindow` portaled to the owning window body: the card is shown at real review
  size (no transform/scale), text wraps to the window, and the card face scrolls inside a
  fixed card tab row and a fixed review/Close footer. It opens at 80% of the owning
  viewport, can be dragged by its title bar and resized from the corner, and is hard-capped
  at 80% by `floatingWindowGeometry`'s fractional maximum. Its position and size are
  profile-scoped (`fsrs-cards.note-editor.preview-window.geometry.v1` through
  `profileStorage()`, implemented in `noteEditor/previewWindowPreferences.ts`) and restored
  clamped to the current viewport, so a large-screen or popout placement cannot strand it
  off-screen. The window uses the floating-window Escape stack: one Escape closes the
  topmost floating window and the next reaches the host, with focus returning to the
  Preview trigger. A front
  template without `{{choices}}` is a self-graded free-recall card: no presentation, Show
  answer reveals the template's label followed by the generated `a) text` key rows in
  authored order, and rating records no correctness.
  Typed-answer cards show a **Type the answer** input and compare after trimming,
  case-folding, and collapsing whitespace. Both reveal correctness before the manual rating.
  Other note types keep the reveal-then-rate flow (ADRs 0046, 0049, 0050).
  Image Occlusion cards render the image with SVG masks: `hide_all_guess_one` hides every
  mask and reveals the target on the answer, `hide_one_guess_one` hides only the target, and
  `hide_all_reveal_all` reveals every mask. An answer-side **Toggle masks** control reveals
  all masks temporarily (ADR 0108).
- **Review stream (Slice 13, ADR 0045):** with no active session the Review panel renders
  `GET /v1/review/queue` instead of requiring a Start action. The queue is recomputed on
  every load and after each rating, so stopping needs no End. The header shows the stream
  counts (`<due> due · <n> learning · <n> review · <n> new`, where due is learning +
  review, so new cards are never counted as due) and a scope chip (`All decks` or the
  deck chosen by Study Now, with **Show all**); each count uses its state color (due red,
  learning yellow, review green, new blue) and the card's top-right shows the current
  state (New blue, Learning yellow, Review green, Relearning orange) with
  `Importance: <label>` from the user's importance labels. Session headers keep the neutral
  `remaining · reviewed · dropped` text.
  Review shows only the current set or the stream; paused sets are not listed here and
  are resumed from Session History. An empty queue reads “Nothing is due today”
  (or “Nothing is due in <deck>”). Stream submissions send `session_id: null` and a stable
  client-generated `review_log_id` so retries are idempotent; card actions that remove the
  card refetch the queue. The Start Session launcher remains the explicit set entry point.
- **Ad-hoc modes (ADR 0204):** the Browser selection and row menu, Quick Search Review
  (Enter Standard, Shift+Enter Forced), and query/tag Study Now emit
  `review.adHocRequested` instead of starting a set. The request is held in
  `shell/adHocReview.ts` until Review mounts, so selecting in Browse still opens the
  queue. Review loads the read-only `POST /v1/review/queue` as Standard, Forced, or Cram;
  Standard/Forced refetch after each grade, while Cram keeps a local remaining list and
  offers **Cram again** when it empties. Cram grades through `POST /v1/reviews/cram`: the
  first grade of the card's study day schedules normally, later grades show
  “Practice only — schedule unchanged” and expose no undo. The ad-hoc chip replaces the
  scope chip; **Exit** returns to the active session, which is never paused by an ad-hoc
  action.
- **Review summary and Escape (ADR 0146):** every Review flow opens on a pre-flight
  summary: the stream, an explicit set, filtered/weighted sets, a resumed set, and a newly
  started set. It shows the scope/criteria, counts, available daily counts, session limits,
  target/weighted coverage, and the Overview workload estimate when one deck/query scope
  can answer it; card-selection sets read “N cards selected.” The stream summary is
  read-only and creates no session. **Next card** opens the first front directly. The one
  exception is returning from the Notes editor opened on the current card (issue `E`):
  that resumes the card, not the summary. Escape
  navigates the hierarchy (ADR 0199, ADR 0207): on the question side it returns to the
  pre-flight summary and abandons the attempt (no review log, scheduling change, or
  allowance claim; the typed answer, choices, reminder, and clock reset, and the
  summary's Next card starts a fresh front); on the answer side it cancels the
  repetition back to the question side (ADR 0194). After a rating, Escape applies the
  held queue the pause was keeping (exactly as **Next card** does) and returns to the
  summary, including after the last card, where the summary is the end screen; the
  grade is never cancelled or removed. Escape on the summary does nothing. Menus,
  dialogs, and the floating windows consume Escape first. The summary reappears
  whenever the pane is opened or becomes active; session completion keeps the stream
  fallback.
- **Set progress and reconciliation (Slice 15):** a session header reports **remaining**
  first (plus reviewed and dropped counts), never an in-session reviewed count as
  completion. On open and resume the server reconciles planned items against current card
  state: missing/soft-deleted, suspended, or buried members drop; an ahead or filtered
  member drops when its card was reviewed after the set's snapshot; a due-driven member
  drops when it is no longer due. A same-day learning repetition that is due again stays
  pending. A set with nothing pending completes, and resuming such a set returns it
  completed so the panel falls back to the stream.
- **Review layout:** the panel fills its dock area; the card stretches to the remaining
  width and height, and its answer controls are pinned to the card's bottom edge: **Show
  answer** (sized to its label, centered) closes the front and the four rating buttons
  close the back. The card applies its template's CSS (`content.css`, ADR 0040) inside a
  scope class so it cannot alter the workbench.
  Space or Enter also reveals the answer from anywhere on the question
  side except text inputs, dialogs, and menus. On the answer side each rating's configured
  key (defaults 1/2/3/4, edited in Settings and stored per profile) submits it, and Space
  or Enter submit Good; inputs, focused buttons, dialogs, and menus keep their keys.
  Alt+B buries the current card on the question side, the answer side, and the graded
  pause; it is matched by physical key in the capture phase so a card media player cannot
  swallow it, and revealing an answer restores focus to the review surface after the Show
  answer button unmounts.
  Preview and card
  history live in a right side pane toggled by the
  `Stats` button next to Skip (`aria-pressed`, active styling); the pane defaults closed
  and the choice is remembered per browser profile. Closing it gives the card the full
  width. Below 800px the side pane stacks under the card.
- **Optional Next card pause (ADR 0189):** Settings → Study → **Next card** keeps the
  card you just graded on screen after a rating — its question, answer, and statistics —
  until **Next card** (or Space/Enter) shows the following card. The queue update the
  server already wrote is held until then, so there is no blank transition screen and no
  hidden front at any point. The choice is profile-local under
  `fsrs-cards.review.next-card.v1`, defaults off, applies to the stream and to sessions,
  and is set only in Settings; the Review header carries no pause control. The Review panel
  subscribes to the preference, so a change applies without reload: turning it on affects
  the next rating only and never hides the card already on screen. While paused, the
  answer side and the card actions menu stay available, the flag button stays, the rating
  keys and answer auto advance are suppressed, and **Undo grade** remains in the card menu.
  The Stats/Preview pane describes the graded card — refreshed retrievability and history
  including the new review, with a "Statistics for the card you just graded." note — and
  switches to the next card's statistics only when **Next card** is pressed. The per-card
  timer freezes at the rating's duration and the next card's clock starts at **Next card**,
  so the pause never enters `duration_ms`; recognition presentations are served only after
  the summary closes. Closing the floating Deck Options window during a pause moves on to
  the next card rather than re-opening a card that was already rated. A card action that
  removes the card, or a note action on its note, ends the pause and advances. The last
  card of a set pauses too; its **Next card** falls back to the stream or the ended state.
- **Review history peek (ADR 0230, ADR 0231):** the card footer's `‹`/`›` buttons
  and ArrowLeft/ArrowRight step through cards graded in this run. A past card replaces the
  surface read-only: it opens on its back, shows the rating it received, and has its own
  **Front / Back** toggle (Space or Enter flips it while no button or field owns the key).
  The active side is a solid accent segment beside a **Side** label, so the comparison
  surface cannot be mistaken for an ordinary unselected control. The footer carries the
  trail on the left and the timer on the right; the trail is hidden until the first card
  is graded.
  Ratings, Show answer, card tools, the Stats pane and its header button, and session
  controls are absent or disabled, and the assistant's current-card subject is cleared, so
  no surface describes the past card as live. The trail captures a snapshot when a graded
  card is left — **Next card**, Escape from the pause, or an immediate advance — keeps the
  newest 50 entries, is per panel and per run, and resets on scope, ad-hoc, cram, or session
  changes; **Undo grade** removes the restored card. ArrowRight returns from the newest
  past card to the live card; the oldest entry clamps. Escape leaves a past card before
  answer → question → summary and before leaving Focus or Theater. Peek time is excluded
  from `duration_ms` (the live clock freezes and shifts back), and question and answer
  auto-advance timers are suspended until return. Arrows are ignored in typing and media
  surfaces, dialogs, menus, IME composition, and when an arrow is configured as a rating
  key on the live answer side. Nothing is written: review logs remain append-only and no
  scheduling state changes.
- **Review history dialog:** Alt+H, or **Review history** in the card actions menu, opens
  one shell-level read-only dialog for the focused card in Review (including a peeked past
  card), Browse, Quick Search, and the note editor. The request travels on the
  `reviewHistory.openRequested` event, so panels never import each other and the dialog
  fetches `GET /v1/cards/{card_id}/history` and `.../history/next` itself. The top
  **Next** row describes the waiting repetition (the upcoming counter and current
  lapses, due date with **Future** as its time unless the card is in a learning
  step, the interval the last review scheduled (`scheduled_interval_seconds`),
  type, memory state, and expected retrievability at due); its Grade reads
  **Future**. The rest show
  No, Rep, Date@Time, Type, Grade, Post, Int, Dif, S, Ret, and Time. The Next row
  stays pinned under the header, and about ten reviewed rows are visible before
  the table scrolls. Focus and Theater cover the shell, so their visible card
  owns Alt+H even if another control still holds focus. The backend adds cumulative reps/lapses,
  postponements since the previous review, the review type, the stability and difficulty
  written by that review, and the retrievability evaluated by `fsrs_core` just before the
  answer. Nothing is written.
- **Card actions:** a three-dot button sits in the card's bottom bar and opens a tabbed
  dialog — **Card**, **Note**, **Deck**, and **Media** — with a fixed tab strip and one
  scrolling panel (ADR 0104). **Card** carries flag, bury, reset, reschedule, suspend,
  card info, review history (Alt+H), previous card info, forget (placeholder), importance,
  retention, and delete
  card; **Note** carries edit, mark, bury, suspend, create copy, change note type
  (placeholder), and delete note. Importance/Retention and Assistant are sub-views of Card
  with a Back item. **Media** holds the audio placeholders. The Deck tab's first item is
  **Options**; it opens Deck Options as a floating, resizable in-app window over the
  reviewer. The reviewer is paused while it is open, and closing it returns focus to the
  same Review pane and fully restarts the current repetition: question side, cleared
  typed input and multiple-choice selection, and the timer at zero. An answered
  multiple-choice presentation is re-served. Deck-row **Options** still opens the normal
  Dockview Deck Options pane.
  The flag row carries six colored swatches (red, orange, green, blue, yellow, white);
  setting a flag is one click and clicking the active one clears it, with no submenu
  (ADR 0043). The footer also carries the shared flag button beside the ⋯ trigger: click
  toggles the last-used color or clears the card, and double-click, ArrowDown, or
  right-click opens the same palette (ADR 0100). The kicker dot and the in-menu swatches
  remain. Entries whose backend is not built yet stay laid out but disabled with a
  `soon` hint (Forget card, Change note type…). Delete card soft-deletes that card and
  keeps the note while other cards remain; deleting a note's last card deletes the note
  too. Delete note removes the whole note. Importance (tier a/b/c; **Use note importance**
  clears the card override) and Retention (a card override in 80–95% or Inherit) are Card
  sub-views. The popover floats above the
  trigger and never reflows the card. Actions that remove the current card call the
  session skip endpoint so the queue advances without a review log. `Edit note` (or the
  **E** key during review) emits
  `note.editRequested`; the shell focuses the Notes panel (opening it with a `noteId`
  config when absent) and remembers Review as the editor's origin. Closing that editor by
  any path — its Close action, Ctrl/Cmd+W, Close pane, or a detached editor window — returns
  to Review with the same card and skips the pre-flight summary. Card info shows
  `Due: New` and no Original due for a card that has never been studied.
- **Undo the last grade (ADR 0164, ADR 0189):** the Card tab starts with **Undo grade**,
  enabled only while this pane holds the latest grade and labelled with its rating. Undo
  lives only in the card menu; there is no header button or icon, so a rating is a
  deliberate action. It works on the current card, during the graded pause, and
  after the next card is shown; the server restores the graded card, and
  the pane returns to that card with a fresh question side, cleared typed answer and
  multiple-choice selection, a reset timer, and its Stats pane refreshed. The review leaves
  history, statistics, session counts, the daily allowance, and exports. Undo is available
  for stream reviews and for an active or paused session; a session that this review
  completed is reopened, but a manually ended session refuses; once any newer session
  exists, the server refuses the older session's grades. Starting a different session
  retires the item, and the menu emits `review.undone` so the other panels refresh.
- **Focus and Theater (ADR 0200):** the Review header's **Focus** button makes the mounted
  panel a fixed full-window surface. **Theater** renders the same Review surface inside a
  borderless in-app `FloatingWindow` over a dark scrim: centered at 60% screen width (or the
  configured maximum) and 80% height, movable by its grip, and resizable from its corner.
  Settings → Appearance → **Review theater** stores backdrop transparency (default 30%) and
  maximum width (default 60%) profile-locally; the open window follows changes. Neither mode
  writes the Dockview layout, card, queue, or session, so exiting restores the same card,
  answer side, typed text, timer, and session. **F**/**T** toggle them while Review is
  active, the command palette offers enter/exit commands, and Escape backs out one step
  (answer → question → summary → leave the mode) while overlays and the graded pause keep
  Escape first. The mode is bound to the active pane, resets when that pane loses focus, and
  traps Tab inside the Review surface (including the Theater window's close control) while
  active.
- **Review action bar:** one fixed bottom slot holds the primary action in every state —
  **Next card** on the pre-flight summary and after a rating, **Show answer** on the front,
  and the four ratings on the answer side. The rating row is centered and capped at four
  120px buttons at 45px tall; the single button matches the row's width and height, and
  the flag and card-actions controls sit beside it. The slot stays put while the summary
  or card content scrolls above it. The four buttons use a profile-local grading style from
  Settings → Appearance → **Grading buttons** — **Tinted fill**, **Soft wash** (default), or
  **Tinted outline**. The fixed Again/Hard/Good/Easy hues mix with the active theme
  surfaces, so the choice is independent of the color theme; labels and intervals are
  centered. The single **Next card** / **Show answer** slot follows the same style with the
  theme accent and keeps its 504 × 45 geometry.
- **Settings:** study timezone and day-start hour, default preset, preset retention/daily
  limits, card retention choices (one to five whole percentages 80–97; defaults 80, 85,
  90, 95, 97), and importance labels use the content APIs. The importance section edits the
  three global rows (label and value 1.0–9.9) and rejects a save that breaks a > b > c. The
  card menu's retention
  submenu lists only the configured choices, lowest to highest, plus Inherit. Study also
  carries the profile-local **Next card** preference.
- **Settings layout and themes:** the panel is a two-column surface: a category list
  (Appearance, Study, Keyboard shortcuts, Scheduling tools, Review & search, Assistant &
  automation, Data & backups, Profile) that highlights the section in view and jumps to it
  on click, and a scrolling content column of card-style sections. **Keyboard shortcuts**
  lists the active bindings (Show answer, the configured rating keys, Next card, Alt+B for
  Bury card, E for Edit note, F/T for Focus and Theater, and Escape for the review
  hierarchy) and groups the card and remaining note, deck/media, and assistant menu actions
  that have no binding yet as "Not assigned" placeholders. Appearance offers 32 palettes in five picker sections: **Essentials**
  (System, Default Dark, Default Light), **Popular dark** (One Dark, Dracula, Catppuccin
  Mocha, Tokyo Night, Nord, Gruvbox Dark, Rosé Pine), **More dark** (Catppuccin Macchiato,
  Catppuccin Frappé, Rosé Pine Moon, Everforest Dark, Kanagawa, Night Owl, Ayu Mirage,
  Solarized Dark, GitHub Dark, Monokai), **Popular light** (Catppuccin Latte, Solarized
  Light, GitHub Light), and **More light** (Rosé Pine Dawn, Everforest Light, Ayu Light,
  Atom One Light, Gruvbox Light, Nord Light, Quiet Light, Material Lighter, Blue Topaz,
  Things). The supplementary palettes are adapted from popular editor and Obsidian themes.
  Each is shown as a miniature rendered with the real tokens. Palettes live in
  `src/styles/tokens.css` under `[data-theme]`; the choice is
  profile-local under `fsrs-cards.theme.v1`, applies immediately to the document and every
  registered detached window, follows the operating system for System, and never reaches
  the backend or the library. Appearance also offers a profile-local **Card text size**
  from 25% to 400% (default 100%), stored under `fsrs-cards.card-font-scale.v1`. The
  card faces start at `1em`; `--card-font-scale` multiplies that base, so template CSS
  can still override it. Ctrl/Cmd + `+`/`-` step the scale by 5%, Ctrl/Cmd + 0 resets it,
  and Ctrl/Cmd + wheel steps it; a card surface that consumes the wheel or key first
  (the Media Library grid, an image viewer) wins. The scale reaches Review, both editor
  previews, the template preview, and detached windows. Each palette tunes `text-primary`, `text-secondary`, and
  `text-muted` to at least WCAG AA (4.5:1) on every surface it is used on, keeps the three
  levels ordered, and provides `--accent-text` for accent-colored text and icons so the
  button accent (`--accent`) can stay a solid background color. Input placeholders follow
  `--text-muted`, and `--danger`, `--success`, and `--warning` are text-safe on the card
  and input surfaces. `tests/themeTokens.test.ts` guards these token pairs for every
  palette; `e2e/theme-contrast.spec.ts` audits the rendered shell, sidebars, panels,
  menus, and dialogs, and accepts `AUDIT_THEMES` to cover more than the default light
  theme. Assistant & automation also hosts the profile-local **Note editor tag
  suggestions** checkbox and **Media Library tag suggestions** section
  (`fsrs-cards.tag-suggestions.v1`, both default on). The media section adds maximum chips,
  semantic matching, similarity threshold, semantic-only cap, context-note count, and a
  reset action; dependent controls disable when suggestions or semantics are off.
- Ahead is a mode on the current session, not a separate panel. Before an ahead block show
  a warning (configurable). After the queue empties, offer the ahead prompt only when
  enabled.
- **Statistics:** combined totals plus a kind filter/breakdown (normal, weighted, ahead,
  filtered) and a reviewed-ahead count.
- **Graphics Statistics:** the `graphics-statistics` panel reports from
  `GET /v1/stats/graphics`. Its toolbar sets deck scope (collection or one deck subtree),
  the browser search grammar, and last-12-months/all-history for the calendar; each graph
  keeps its own range control, and the ⋯ menu offers Refresh and Reset graph options. The
  grid holds Today, Future Due (backlog and cumulative line), Calendar, Reviews
  (count/time), Card Counts (with a suspended/buried split), Review Intervals, Card
  Stability, Card Difficulty, Card Retrievability, Retention (Young/Mature/All), Hourly
  Breakdown (counts plus success-rate line), Answer Buttons, and Added. Settings →
  Statistics is a compact card grid grouped by tab: each card shows the tab's description,
  a visible/total count, and its graphs as checkboxes; a summary line shows the total
  visible and **Show all graphs** restores every graph. The grid uses three columns at the
  Settings content width and collapses to two or one in a narrow pane. The choice is
  stored in this browser profile under `fsrs-cards.statistics.visible-graphs.v1`, applies
  immediately through `statistics.visibilityChanged`, and never deletes data. The panel
  splits into six tabs — **Calendar**; **Workload** (Today, Added, Future Due);
  **Collection** (Card Counts, Reviews); **Retention** (Retention, Review Intervals);
  **Card Memory** (Card Stability, Card Difficulty, Card Retrievability); and **Review
  Habits** (Hourly Breakdown, Answer Buttons). Each graph has a drag grip and
  Alt+Left/Right keyboard movement, reordering only within its tab; the active tab and each
  tab's order persist under `fsrs-cards.statistics.active-tab.v1` and
  `fsrs-cards.statistics.graph-order.v1`. A tab with every graph hidden shows an
  instruction instead of a blank page, and the ⋯ menu resets options or the order.
- **Simulation:** the `simulation` activity (and **Open Simulation panel** in the command
  palette) opens a read-only panel backed by `POST /v1/simulation/forecast` and
  `POST /v1/simulation/retention`. Scope is the whole active collection or one deck subtree,
  optionally intersected with a Browser query; suspended, buried, and soft-deleted cards are
  always excluded. Controls set the horizon, Good/Profile outcomes, Schedule/Upstream engine,
  seed, and replicates. The Schedule result renders new/learning/review bars plus the static
  due overlay, totals/mean/peak/time, overloaded days, and an explicit
  truncated/backlog/pending-new warning; Upstream is labelled separately and never averaged
  with Schedule (its static overlay is not shown). Retention runs a scheduled grid against a
  daily minutes budget and shows per-retention workload, feasibility, and the highest
  feasible retention. The panel auto-runs once on open, then requires **Run forecast** after
  a control change; a result carries the submitted signature and data epoch, so a late
  response is discarded and cards/reviews/settings/library/deck events mark the result stale
  without refetching. Nothing is saved and no scheduling state changes.
- **Overview:** the Decks sidebar's **Open Overview panel** menu item opens or focuses
  the `overview` panel without changing its scope; clicking a deck/tag/Today row also
  re-scopes and opens it. The panel is collection-scoped by default and can be re-scoped to any
  deck by clicking it; it is laid out as a centered column sized
  just past the review calendar's natural width (not the full pane). The header row
  (OVERVIEW left, Study Now right) shares that centered column, aligning both edges with
  the summary border; the summary card below spans the column while its content keeps the
  Deck Summary's 420px layout (`All Decks` New/Learning/Due/Review, Mature/Young,
  Learned/Unseen, Total with percentages, Done in/on); the study widget and heatmap widget
  share the column width. The Deck Summary's Due row is the due-review count and uses the
  light-red Due color; Review is the full review-state count (Mature + Young) and uses
  light green. Learning, Review, and Due count cards due before the next
  study-day start (ADR 0087), so a scoped Today bucket shows the same Review figure in its
  workload rows as its Total. The study widget shows today's studied cards/time, seconds
  per card, cards per minute,
  estimated minutes remaining, the New/Learn/Reviews/Due/Total counters (New blue, Learn
  yellow, Reviews green, Due red, Total neutral), and
  total/past-week study time. The heatmap widget renders the last 365 study days as a
  Sunday-first week grid (levels scaled to the year's maximum) with daily average, days
  learned, and longest/current streaks. Clicking a deck sets the shared overview
  scope: the summary title becomes the deck path and the counts, done estimate, study
  widget, heatmap, and Study Now all follow that deck's subtree. Clicking a tag sets a
  query scope instead: `GET /v1/stats/overview?query=tag:…` filters the same report to the
  matching cards (including descendant tags), the summary title uses the tag path, and
  Add opens the editor with no deck preselected. **Add**, beside Study Now, is shown in
  every scope; it opens the Notes editor in the central workspace on a new note,
  preselecting the scoped deck when one is set, and raises the editor's window when the
  Notes pane is detached. If that detached window is gone, a fresh editor opens in the
  grid. **← All
  Decks** returns to the collection and also clears the deck and tag highlights.
  Deck/all Study Now scopes the sessionless review stream; a query-scoped Study Now starts
  a filtered session over the query with New cards included (filtered sets bypass normal
  allowances) and focuses Review. Either action first pauses a running set instead of
  refusing; ADR 0045's one-running-set rule keeps it resumable from Session History, and
  Review stays on the requested stream or set. A deck, tag, or All decks click moves
  focus into the Overview once its scoped report is ready; while it is the active pane and
  focus is on its content (or the page body), Space or Enter runs the same action as
  **Study Now**. Focused controls keep their own keys, and the shortcut follows the Review
  summary's repeat, modifier, and modal guards. Neither widget changes scheduling state.
  A separate
  `deck-summary` panel type remains registered but is not bound to a deck click; the
  Overview is the deck companion.

## Pronunciation

Review's Pronunciation Helper is presentational and local-only. Preferences (enabled,
language, voice, speed, pre-playback delay) live in `profileStorage()` beside the Theater
preferences; no backend settings row exists. `usePronounce` fetches
`GET /v1/pronunciation/status`, sends the selected text or word to
`POST /v1/pronunciation`, and plays the returned WAV after the configured pause, measured
from the gesture. The backend normalizes the text. `pronunciationPlayback` is a shell
singleton, so only one Review pane speaks; each pane owns the audio and pending request it
starts, so another pane's card change, unmount, or Escape does not stop it, while a new
gesture takes over the output. The gestures are Ctrl/Cmd+double-click on card text and a
**Pronounce** item on a selection context menu; links, inputs, and media controls are
excluded, and Ctrl/Cmd-click on links is suppressed while the helper is enabled. Cards,
notes, and review history are never touched. The backend `pronunciation` module owns
synthesis and its disposable cache; the catalog version includes the selected speaker so
the WAV cache cannot replay another speaker.

Custom words are a plain `custom-words.txt` beside the voice folders, not a pack or a
database. `FileCustomWords` reads `word<TAB>IPA` lines and `PronunciationService` wraps
whole-word matches in Piper's `[[...]]` block before the cache key and synthesis; the
transformed text is also the cache identity, so editing an entry invalidates only that
speech. The IPA syllabifier inserts word boundaries before stressed syllables when the
entry has no spaces, which is what keeps `ˈθaɪəˌzaɪd` from collapsing back to the wrong
default. Settings reads and writes the same file through the pronunciation API; the file
is shared by profiles and is not part of the library backup. See ADR 0236.

## Events

`src/shell/events.ts` defines the event map. Current events:

- `resource.focused` — a panel focused a resource.
- `cards.changed` — card content changed; consumers invalidate caches.
- `note.saved` / `note.deleted` — the Notes panel created, edited, or deleted a note.
- `recycleBin.changed` — the content Recycle Bin restored or permanently deleted one or
  more notes or cards; consumers reload lists and counts.
- `note.addRequested` — a panel (the Overview's **Add** button) asked for the Notes editor
  on a new note; the shell focuses the existing Notes panel or opens one, preselecting the
  requested deck. `note.add` carries the same request to an already-mounted editor.
- `pane.closeRequested` — the Notes editor's **Close** action; the shell removes that pane
  and returns to the pane shown before it, restoring it when opening another panel had
  replaced it.
- `pane.openRequested` — a pane asks the shell to focus or open a panel type (the
  Browse menu uses it for Manage Note Types) without importing the registry.
- `session.started` — Start Session, the Review panel, or Session History started or
  resumed a set; the shell focuses Review.
- `session.paused` — a set was paused from Review or Session History; no set is running
  unless another is resumed.
- `session.ended` — a set ended manually, completed, or was abandoned; an ended set cannot
  be resumed.
- `session.deleted` — a set moved to the recycle bin (an active set is paused first).
- `session.restored` — a recycle-bin set returned to history with its previous status.
- `session.purged` — a recycle-bin set was permanently removed.
- `review.submitted` — a rating was persisted; statistics and history refresh. The event
  carries the card, rating, and optional session id.
- `review.undone` — the latest rating was undone and removed; the same panels refresh
  against the restored card (ADR 0164).
- `review.scopeRequested` — Study Now asked the Review panel to show a deck-scoped stream;
  the shell stores the scope and focuses Review. `review.requested` resets the scope to all
  decks.
- `review.adHocRequested` — a Browser row, Browser filter-tree row, Quick Search, or query
  Study Now action asked for a sessionless Standard, Forced, or Cram queue; the shell
  focuses Review and the panel applies the request without touching the running set
  (ADR 0204).
- `library.changed` — an import or library refresh changed content; panels and the deck
  tree refresh.
- `decks.changed` — a deck was created or updated; the deck tree refreshes.
- `deck.selected` — a deck row was selected; the Decks sidebar remembers it for the New
  deck path suggestion. The editor does not filter by deck; Open… searches the whole
  library.
- `browse.selectionChanged` — the Browser's current selection, deduplicated to note IDs,
  for the Transfer panel's selection export scope.
- `browse.notesRequested` — an import result group's **Show in Browser** asks the shell to
  focus or open the Browser on a fixed note-ID set; `browse.notesIntent` hands it to an
  already-open panel, which replaces its filter and shows a first-200 notice when the group
  was capped.
- `overview.scopeRequested` — a deck or tag row was clicked; the shell sets the shared
  Overview scope and focuses or opens the Overview panel. An empty payload (the virtual
  **All decks** row, the **All decks** action, or the Overview's **← All Decks** shortcut)
  asks for the whole-collection summary and clears the deck and tag highlights; a query
  payload asks for a filtered summary such as a tag.
- `browse.searchRequested` — the Decks sidebar's Browser action or a deck, pinned, tag,
  or Today row's **Open in Browser** context-menu action asks the shell to focus or open
  the Browser, optionally replacing its query and focusing the `Search cards` box.
  `browse.searchIntent` hands the same request to an already-open panel.
- `quickSearch.requested` — the Decks sidebar's Search action asks the shell to focus or
  open the Quick Search panel; `quickSearch.searchIntent` hands the focus request to an
  already-open panel.
- `deck.optionsRequested` — a deck row's Options menu item asks the shell to focus or open
  its Deck Options panel.
- `review.deckOptionsRequested` — the Review Deck tab's **Options** item asks the shell to
  float this card's Deck Options over that Review pane (`{ deckId, panelId }`).
- `review.repetitionRestartRequested` — the shell asks one Review pane to restart its
  current repetition after the floating Deck Options window closed (`{ panelId }`).
- `review.presentationRequested` — a command-palette command asks one Review pane to switch
  to Focus, Theater, or normal (`{ panelId, mode }`). The mode is session-only UI state;
  it is not written to the layout.
- `deck.summaryRequested` — a deck row's **Open deck summary** item asks the shell to
  focus or open the Deck Summary panel for that `deckId`.
- `transfer.importRequested` — a deck's Import action asks the shell to focus or open
  Import / Export on Import with that deck preselected; `transfer.importIntent` hands the
  request to an already-open panel.
- `transfer.exportRequested` — a pane asks the shell to open the Transfer panel at an
  export format and scope (`fsz`, `fszd`, `notes`, `cards`, or `fszc`);
  `transfer.exportIntent` hands that scope to an already-open panel.
  Scopes come from the note editor, the Browser selection, a saved search, or a deck.
- `note.editRequested` — the Review card-actions menu asks the shell to open or focus the
  Notes panel on a note; `note.edit` carries the same request to an already-mounted Notes
  panel.
- `editor.detachRequested` — the browser's embedded card editor asks the shell to open its
  note in a Notes pane split beside the browser (ADR 0039).
- `cards.changed` — card-level state changed (authoring, flags, bury, suspension); the deck
  tree refreshes.
- `media.changed` — an upload (`deleted: false`) or a manager deletion
  (`deleted: true`) with the affected media IDs; the Media Library reloads and the media
  resolver drops deleted entries.
- `settings.changed` — Settings saved study settings or importance labels; the Review card
  menu reloads the importance labels and retention choices.
- `statistics.visibilityChanged` — Settings changed the visible-graph set; an open
  Graphics Statistics window reloads the preference.
- `session.queue.updated` — remaining counts or coverage changed.
- `review.ahead` — an ahead/filtered review was submitted; statistics consumers react.
- `palette.openRequested` — the Browse Help menu opens the command palette.
- `status.hint` — one-line contextual help for the status bar; `null` clears it. The
  shared `HelpButton` (`?`) emits it on hover or focus and opens the matching
  `docs/help/<topic>.md` page on click.

`session.queue.updated` and `review.ahead` are declared when their features land. Event
payloads carry IDs; panels fetch through their services.

## Layout persistence

- Strict Zod schema at `src/shell/layout/schema.ts`, version 9.
- `{ version, panels, activePanelId, dockview, shell: { activity, sidebarOpen, sidebarWidth, secondarySidebarOpen, secondarySidebarWidth, deckColumns } }`.
- `dockview` is the serialized Dockview tree; all other fields are validated.
- Unknown versions, unknown panel types, unknown fields, and malformed JSON fall back to
  `defaultLayout()`.
- Migrations are pure functions applied version by version. Version 1 → 2 adds the
  primary sidebar width; version 2 → 3 adds the secondary sidebar open state and width;
  version 3 → 4 adds the deck-browser column visibility preference; version 4 → 5 adds the
  optional `noteId` target to a Notes panel; version 5 → 6 adds the Note Types activity
  and panel; version 6 → 7 keeps only the active panel and clears the saved Dockview
  tree, because the central area no longer shows tabs (ADR 0038); version 7 → 8 raises the
  primary sidebar's minimum width to 350px so the deck table is never truncated (the
  secondary sidebar keeps its 200px minimum); version 8 → 9 removes the Library activity
  and moves a layout saved on it to Home, because that icon opened the same Notes pane as
  the divider-separated Note Editor shortcut. Adding a new activity
  or panel type is backward compatible, so the Browse activity and panel needed no
  version bump.
  A schema change requires a migration and a stored-fixture test.
- Saves are debounced 250 ms on layout changes, immediate on discrete actions, flushed on
  `beforeunload`, and never persist an empty layout.
- Review Focus/Theater presentation is intentionally absent from the schema and is
  session-only; toggling a mode never writes the layout (ADR 0200). The Theater appearance
  preferences live in profile storage under `fsrs-cards.review.theater.v1`, not here.
- Storage key: `fsrs-cards.workspace.layout.v1`; blocked storage is swallowed.

## Activity bar, sidebar, palette

- Activity bar: 44px icon rail with accessible labels, `aria-current`, `aria-expanded`,
  and keyboard focus. It has Home, Browse, Decks, Review, Statistics, Graphics statistics,
  Note types, Simulation, and Exam. Clicking an icon only selects/switches the contextual sidebar
  or, when it is already active, collapses/expands that sidebar. Exam is the one exception:
  selecting it opens the Simulator window by default. Otherwise an icon never opens, focuses,
  replaces, or re-scopes a middle pane; scope changes stay on explicit controls such as
  **All decks**, overview **← All Decks**, and review setup. The active icon keeps
  `aria-current="page"` and its accent highlight while the sidebar is collapsed, with
  `aria-expanded="false"`; a click then only reopens the same sidebar. Each activity
  sidebar exposes an explicit **Open <panel> panel** action for its companion pane
  (Decks: **Open Overview panel** in its `⋯` menu). A
  divider-separated circular **+** (tooltip **Quick note (Ctrl + Alt + N)**) sits below the
  activities and opens the **Fast Add** modal (ADR 0073), starting its deck from the
  active pane's context: the Decks Overview supplies its selected deck (none for All
  Decks), the Review pane supplies the deck of the card it is showing (none while no card
  is up), and any other pane uses the last deck selected in the Decks sidebar. The
  context rules live in the shell; Review publishes its current card's deck through
  `shell/reviewCardScope.ts`. A divider-separated Note Editor shortcut below the
  activities always focuses or opens the Notes pane without changing the activity, and
  raises its window when the pane is detached into a popout (a pane whose popout window is
  gone is replaced by a fresh editor in the grid); it
  carries the accent left border and `aria-pressed="true"` while the Notes pane is the
  active one. A Media Library shortcut beside it does the same for the `media` pane
  (open when absent, focus when present, no duplicate), with the same active styling.
  **Recycle Bin** is a regular activity (trash icon) whose contextual sidebar opens the
  `recycle-bin` pane; it is otherwise independent of the current activity.
- Save and close chords: Ctrl/Cmd+S and Ctrl/Cmd+W are claimed by the editor
  that owns focus — the note editor, the note-type fields/templates/options
  editor, a profile dialog, Fast Add, or a floating window. The shell's window
  handler only prevents the browser's Save Page dialog and its tab/window close
  when no editor claims the chord; it never saves or closes on its own.
- Central workspace: one panel per group, no tab strip (ADR 0038). Opening any panel
  replaces the active one; same-type panels are focused instead. A slim bar at the top
  right of the workspace splits the active pane vertically (side-by-side) or horizontally
  (stacked), detaches the active group into its own popout window (`public/popout.html`)
  for a second monitor, or closes the active pane. Starting a session focuses Review.
- Decks activity: the sidebar is a Study Mode header, a ChatGPT-style action list, and
  four sections in a vertical resizable accordion. The header shows the active mode
  (`SRS optimized`) with the deck `⋯` menu
  (Open Overview panel, New deck, Organize decks, Collapse all sections, Expand all
  sections, New/Learn/Due column toggles) on its right. FSRS due-based queues are the only
  scheduling mode; the former Exam optimized session and its budget were removed with the
  Exam planner (ADR 0215). The action list has
  **All decks** (whole-collection Overview, clears deck/tag selection), **Browser**
  (focus/open the Browser), **Search** (focus/open the Quick Search panel), and a disabled
  placeholder.
  The sections are **Pinned** and **Decks** (mandatory) plus **Tags** and **Today**
  (configurable, on by default; the registry leaves room for Card state, Note types,
  Flags, and Saved searches). Pinned starts collapsed, Decks expanded, Tags and Today
  collapsed; every section has a `>` chevron that rotates when expanded and a
  hover-revealed menu icon. The Pinned section's `⋯` menu offers **Undo**/**Redo**; the
  other sections keep a disabled placeholder. Expanded bodies share
  the stack height and scroll internally; splitters between adjacent expanded sections
  resize only those two, and a single expanded section fills the stack. Every section may
  be collapsed; the deck options menu offers **Collapse all sections** and **Expand all
  sections**, and an all-collapsed stack persists and reloads all collapsed. Today is
  capped at 40% (min 20%) while another section is expanded, and Tags at 65% while Decks
  is expanded; effective caps also reserve the other sections' minima. Collapsed states
  and fractions persist under `fsrs-cards.deck-sidebar.sections.v1`. Any section header
  can be dragged to reorder the stack (drop above or below the header midpoint), and
  Alt+↑/↓ moves the focused header; the order persists under
  `fsrs-cards.deck-sidebar.order.v1`, independently of collapse and size state, and the
  per-section bounds are unchanged wherever a section sits. Pinned stays hidden while **Organize decks** mode is active,
  without changing its stored slot in the order.
  The Pinned section lists explicit pins in pin order (pinned/unpinned from the deck
  row's right-click menu, stored under `fsrs-cards.deck-pins.v1`, deleted decks pruned);
  rows show the leaf name with the full `::` path as their tooltip, share the table's
  rolled-up counts and selection/Overview behavior, carry the same New/Learn/Due header
  (plus the trailing pin column) and width-driven hiding as the Decks table, and unpin
  from their pin icon. The Decks section
  is the Anki-style table (Decks | New | Learn | Due) over `listDecks` plus per-deck own
  counts from `GET /v1/decks/counts`; Learn and Due count cards due before the next
  study-day start, so Due matches the Today bucket and the Overview (ADR 0087).
  Suspended and buried cards are excluded from all six counts (new, learn, due, total,
  mature, young), so the table matches the Today buckets and the Overview. The table
  header now carries only the column labels (no duplicate clickable Decks title), and the
  first row is a virtual **All decks** entry above the first real deck. It uses the same
  grid and width rules, shows New/Learn/Due totals summed from the rolled-up roots, and
  scopes the Overview to the whole collection; it is highlighted only while that scope is
  active (`deckId` null and an empty query), so a tag or Today query does not light it up.
  It is not a deck: it has no drag, insert-zone, pin, context-menu, or edit behavior, and it
  works in organize mode exactly like the **All decks** action, which stays available while
  the section is collapsed. An empty library still shows the row and zeros, with **No decks
  yet.** below it. Counts roll up through
  every descendant and are colored (New blue, Learn yellow, Due red, using the state
  tokens). Parent rows
  have a `+`/`−` disclosure; leaves render a spacer. Deck labels match the action rows
  (13px, regular weight, secondary text), first-level labels are not bold, and indentation
  shows depth. The open/collapsed state persists under
  `fsrs-cards.deck-tree.expanded.v1`; deleted ids are pruned. The deck-name track is
  capped at 160px, and the New/Learn/Due tracks are sized to their header labels (28px,
  30px, and 28px), so neither the description nor the counts take more room than they
  need. Because the four columns do
  not fit a narrow sidebar, count columns hide by width in a fixed order — Learn below
  285px, New below 255px, Due below 215px — so only deck names survive at the 160px
  minimum; a column switched on but suppressed reads `On · hidden` in the Study Mode
  `⋯` menu. Clicking a deck name selects it (dark row highlight;
  a single selected deck also highlights its first-level ancestor), remembers it for the
  Create Deck suggestion, and scopes the Overview to that deck. In organize mode Shift
  extends the selection and Ctrl/Cmd toggles a row; the main window keeps whichever deck
  or All Decks summary was active before organizing. Outside organize mode modifier
  clicks simply scope the Overview. Hovering a row marks it and its first-level deck.
  The selected row's right-click menu has Pin/Unpin, Rename, Options, **Open in
  Browser**, **Open deck summary**, Export, Import, Delete, and Reset deck; it is portaled
  at the pointer so section scrolling cannot clip it. There is no per-row cog. Open in Browser
  focuses/opens the Browser with the deck's `deck:<path>` query. Open deck summary opens or
  focuses the `deck-summary` panel for that deck. Export opens Transfer on the deck-archive
scope, Import focuses Transfer on Import and preselects the deck, and Options opens or
focuses Deck Options. Rename uses an in-app dialog. Pinned rows have a right-click context menu with
  **Open in Browser**, **Unpin deck**, and **Undo**/**Redo** pin changes. Pin history is
  session-local (last 50 changes); the Pinned section's `⋯` menu repeats Undo/Redo so an
  accidental unpin is recoverable even when the list is empty. The Study
  Mode-level ⋯ menu carries
  Open Overview panel, New deck (with the selected deck's `path::` suggestion), and the
  Organize decks toggle; organize
  mode makes rows draggable, shows insertion lines and the Top level zone, and its Undo
  reverses the last move. Self/descendant moves are rejected and the tree plus Notes deck
  paths refresh via `decks.changed`. Clicking a deck scopes the Overview (rolled-up counts,
  maturity from review stability, and Study Now scoping the sessionless stream). Deleting
  the scoped deck, or any deck that disappears from the live list, drops the scope back to
  All Decks so the Overview never requests a missing deck. Summary
  titles use ` > ` breadcrumbs; paths deeper than four levels keep the first three and the
  leaf. Selecting the Decks activity does not open a dockview panel; use its
  **Open Overview panel** menu item or click a deck/tag/Today row.
  The Tags section loads `GET /v1/tags`, builds the `::` tree, and shows rolled-up note
  counts. Clicking a tag row scopes the Overview to the same Browser-grammar query
  (`tag:<path>`, which includes descendants) and highlights the row; the filtered summary
  uses the normal Overview widgets, hides Add, and its Study Now starts a filtered session
  with New cards included. The Today section reuses the Browse `TODAY_SEARCHES` buckets
  (`prop:due<=0 -is:new -is:suspended -is:buried`, `prop:due=0 …`, `prop:due<0 …`,
  `added:2`, `edited:2`, `rated:2`) and `GET /v1/browser/counts`; clicking a row scopes the
  Overview to that query with a `Today: <bucket>` title, highlights the row, and its Study
  Now starts a filtered session over the same query. All due is exactly Due today plus
  Overdue; the three due buckets count active cards (non-new, non-suspended, non-buried)
  by whole study day, so a card scheduled later today is already Due today. Added, Edited,
  and Studied cover today and the previous study day. The All due row carries the
  "Due today + overdue" tooltip. All due, Due today, and Overdue carry the light-red Due
  dot; the Card State rows use the same legend (New blue, Learning yellow, Review green),
  and the Due column shows due-today and overdue values in light red and `New` values in
  light blue. The due buckets, the deck table's Due column, the
  Overview's Learning/Review/Due/Total counters, and the Review header's due figure use
  the same whole-study-day availability rule (ADR 0087); only non-due counts differ (for
  example, Studied counts review logs). Tag and Today rows also
  have a right-click **Open in Browser** action, which opens the full Browser on the same
  `tag:<path>` or bucket query instead of the filtered Overview summary.
- Quick Search panel: the Decks sidebar's **Search** action focuses or opens one
  `quick-search` panel in the middle pane. It is a launcher, not a second Browser: it has
  no Browser filter tree, filter rows, pin, saved searches, table chrome, pagination, or
  total. It shares `shell/SearchFields.tsx` with Browse, so the grammar and meaning fields,
  **Aa**, **Clear**, and the `?` guide are identical; Browse additionally passes its Go,
  Live, Pin, and Filter slots. Quick Search stays always live with a 200 ms as-you-type
  debounce, a request-generation guard, and Enter-to-review (ADR 0099, 0168). The same
  shared fields mean the two surfaces cannot drift in parsing, placeholder, match case, or
  semantic behavior. The result count is the **Quick search tool** preference (10
  by default, 1–20); each row shows only the main/sort field and the back/answer field. The
  panel states the exact match total (`Showing 10 of 47 matches`) and, while the setting is
  below 20, **Show more** expands the list to 20. **Open in Browser** is always available
  when a search is active, including when every result already fits. Keyword results use
  the browser page's `total`; when the meaning field
  is non-empty, retrieval receives `filter = keyword` and `query = meaning`, and the
  response's `matched` count is the total. Click
  selects, Shift+click or Shift+Up/Down selects a block, arrows move, and Enter or the
  right-click **Review** starts a filtered session over the selected card ids; semantic
  results are note-level and are resolved through `getNote(...).cards` before the session
  starts. Sessions are already durable: leaving an unfinished review keeps it active on the
  Review panel, and paused sets can be resumed from Session History. Semantic rows carry the same
  `#rank · NN%` match badge as the Browser's Match column, to the left of the two text
  lines. The meaning field is disabled only when `GET /v1/retrieval/status` reports
  unavailable; when it has text it calls `POST /v1/retrieval/search` with the shared
  minimum-similarity setting, shows the note types' sort/second fields, and shows passive
  coverage when the index is incomplete; indexing is managed in Browser and runs in the
  background. There is no semantic toggle; an empty meaning field uses the keyword path.
  Hovering a result for the configured delay (500 ms by default; 0
  disables) shows a portaled front-card thumbnail over the results, right-aligned to the
  search box's right border (300 px by default, 200–400) so it covers part of the visible
  rows without extending past the results edge, rendered through the shared preview
  pipeline and dismissed as soon as the hover leaves. Preferences are profile-local under
  `fsrs-cards.quick-search.v1` and are edited in the Settings panel's **Quick search tool**
  section; minimum similarity and automatic maintenance come from `fsrs-cards.search.v1`
  (Settings → Browser search). No backend setting is involved.
- Deck Options panel: opened from a deck row's Options item as a normal Dockview pane,
  or from the Review Deck tab's **Options** item as a floating, resizable window over the
  reviewer (ADR 0104). The floating instance is ephemeral and is never written to the
  layout; closing it focuses the same Review pane and restarts the repetition. The top
  bar selects the deck's preset
  (with a used-by count), saves it, and offers Add/Clone/Rename/Remove preset and Save to
  all subdecks. Saving writes the shared preset, so every deck using it changes. The
  single-plane page currently edits daily limits, learning/relearning steps, desired
  retention with Preset / This deck tabs (the deck tab is an override saved with the deck
  settings; blank inherits the preset), maximum interval, fuzzing, leech
  threshold/action, timers/auto advance, branch importance,
  and the five display-order values. **Branch importance** is 1.0–9.9 (default 5.0) and is
  relative to sibling branches; it composes with the card value only in single-deck
  sessions. Burying and audio stay laid out but inactive; Easy Days is deferred until
  `fsrs_core` owns weekday load reduction. Suspend removes a card from every queue;
  Tag Only adds a `leech` note tag. The Review pane uses timer settings to send
  `duration_ms`, shows the optional on-screen timer, and runs auto advance. The FSRS
  section shows the 21 parameters,
  `Optimize Current Preset`/`Optimize All Presets`, the review/card counts, the last
  optimization date, and whether optimization is due. Optimization is explicit (never
  automatic), requires at least 400 reviews for the preset, and recommends 1,000; it is
  due after a 30-day or count-doubling interval, records each run in
  `preset_optimizations`, replaces the preset parameters for future reviews, and never
  reschedules cards.
- Contextual sidebar: resizable from 160px to 600px (default 310px; the secondary sidebar
  keeps a 200px minimum), with a slim 6px left inset so sidebar content sits close to the
  activity rail; content follows the
  activity, mounted while hidden so its state survives a toggle; Reset layout is an icon
  pinned to the bottom of the fixed activity bar (the command palette also offers it). Drag
  the separator on the right edge, or focus it and use Arrow/Home/End. The
  width is persisted in the layout and restored on reload. The active activity icon stays
  highlighted (and current) whether the sidebar is open or collapsed; `aria-expanded`
  reports visibility. The deck table's count columns hide as the
  width drops (see the Decks activity above).
- Header controls: Commands is on the left; the right-side icon group has two disabled
  placeholders (notifications/help), **Previous pane** and **Next pane** arrows, the
  primary-sidebar toggle, and the secondary-sidebar toggle. Both sidebar toggles expose
  `aria-pressed`; the pane arrows disable at the ends of the navigation history.
  The history holds up to 40 panel instances. Opening a panel still replaces the active
  pane, but the replaced instance stays in the history, so Back/Forward can restore it
  (in the closed pane's group, leaving other split groups alone); every focus change
  appends an entry and drops the forward branch. The editor's Close uses the same history
  to return to the previous pane; an editor opened from Review always returns to that
  Review card, restoring the pane when opening the editor replaced it and skipping the
  pre-flight summary even when the editor lived in a detached window.
- Secondary sidebar: right-side assistant region, closed by default (default width 280px,
  clamped 200–600px). Drag its left separator or focus it and use Arrow/Home/End; the open
  state and width persist in the layout and restore on reload. It hosts the ChatGPT-style
  assistant panel (ADR 0037, `AssistantChat`): a toolbar with a circular **Chat history**
  button, a centered **Chat | Skills** segmented control (Skills is a placeholder pane),
  and a right-side **New chat** button or pill with **Conversation options** once the
  conversation has messages. The drawer lists Pinned, Recents (eight, with **See all…**),
  and Archived conversations, searches titles and message text, and has a blue **New
  chat** footer pill plus an avatar button opening Assistant settings. Each history row
  has a `⋯` menu for Pin/Unpin, inline Rename (Enter or blur saves, Escape cancels), and
  two-step Delete; archived rows offer Rename and Delete only, and deleting the active
  conversation selects the next most recent one or starts a new chat. The conversation
  menu offers Share, Pin, Add to project, Lock chat, Uploaded files, Find in chat,
  Archive, and Delete; Pin, Uploaded files, Archive, and two-step Delete work, the rest are
  disabled placeholders. User turns are right-aligned accent bubbles; assistant replies are
  unbubbled GFM Markdown (headings, lists, tables, code, links) through
  `AssistantMarkdown`/`react-markdown`, with a Copy action (thumbs-down, read-aloud, and
  share are placeholders); raw HTML is not injected. The pill composer has a `+` menu
  (Camera, Photos, Files, Plugins; Files reads text files into the prompt, the others are
  placeholders), a textarea, and a send button or the disabled mic/voice placeholders.
  Conversations persist in this browser profile under
  `fsrs-cards.assistant.conversations.v1` (at most 60; active id
  `fsrs-cards.assistant.active.v1`; mode `fsrs-cards.assistant.mode.v1`). Assistant
  settings store one API key per provider under
  `fsrs-cards.assistant.api-key.<provider>.v1`, the active provider under
  `fsrs-cards.assistant.provider.v1`, and a default model per provider under
  `fsrs-cards.assistant.model.<provider>.v1`; only `****` plus the last four characters
  of a key are shown. Each provider declares an ordered model list (ADRs 0041 and 0044;
  Anthropic: Opus 5.5, Sonnet 5.5, Haiku 5.5; OpenAI: GPT-4o mini, GPT-4o; DeepSeek:
  V4 Pro, V4.1 Flash). DeepSeek defaults to V4 Pro because V4.1 Flash ignores the
  provider's web-search tool; Flash is labelled “no search” and a hint appears while it
  is selected.
  Assistant settings choose the provider's default model, and a compact **Model** picker
  above the composer overrides it for the active conversation; the choice is stored on
  that conversation and falls back to the provider default when it belongs to a different
  provider.
  Assistant settings also step the panel's own text size between 80% and 140% in 10%
  increments, persisted under `fsrs-cards.assistant.font-size.v1` and applied through a
  local CSS variable, so it scales only the assistant panel and not application zoom.
  Every provider can search the web on the model's own initiative or when asked (ADR 0044).
  Anthropic calls use `@anthropic-ai/sdk` (base URL pinned to `https://api.anthropic.com`,
  `dangerouslyAllowBrowser`) and always declare the server-side `web_search_20250305`
  tool alongside the read-only library functions while that consent is on. OpenAI
  (`https://api.openai.com/v1/responses`) and DeepSeek
  (`https://api.deepseek.com/responses`) share a Responses transport that always declares
  `{"type": "web_search"}` plus the library functions when consented; DeepSeek adds
  `reasoning: {effort: "none"}` to keep replies non-thinking. Search runs provider-side
  and results are folded into the answer; only `message`/`output_text` items are rendered,
  `web_search_call` and `reasoning` items are ignored, and sources appear only as links the
  model writes. Provider-side searches add no library receipt.
  **Library access** (ADR 0042) is a per-provider consent toggle in Assistant settings,
  stored under `fsrs-cards.assistant.library-read.<provider>.v1`, default off, and applied
  immediately on revoke. While it is on, the webview runs a bounded tool loop (at most 8
  provider round trips) over read-only tools — `search_cards` (Anki-style browser
  search; 1–50 results, 20 default), `get_note`, `list_decks`, `list_note_types`,
  `list_tags`, `list_presets`, `get_selection`, and `find_related` — executed through the
  shared API client under the user's own token. Each
  result is capped at 16 KB (4,000 characters per note field) and treated as untrusted
  data; a failed lookup is returned to the model as a tool error instead of aborting the
  turn. The reply carries a collapsible **Library lookups** receipt listing what was read.
  No review log, statistic, plan, setting, preset, or write endpoint is exposed. With the
  scope off, no tools are advertised. Provider keys and chat text never reach the FSRS
  backend; only read requests reach the local API, under the user's own token. The desktop
  CSP permits the three provider hosts in `connect-src`.
  **Current-card context** (slice A1): the review card's ⋯ menu has **Explain this card**,
  and the Browse selection bar has **Ask assistant** for either the selected notes or, when
  nothing is selected, the active filter. Panels emit
  `assistant.openRequested` with IDs and a label; the shell opens the secondary sidebar,
  and the assistant shows a removable context chip. On send it fetches the note by ID under
  the library-read consent, prepends a bounded context block to the provider prompt, and
  stores that context on the chat turn so it survives a reload. The Browse context carries
  the selected note IDs and the active search query; it never carries the row bodies. With
  consent off, the action explains how to enable it and attaches nothing. No write or
  scheduling endpoint is involved.
  **AI Inbox and proposals** (slice A2): Assistant settings has a separate per-provider
  **Propose changes** consent (default off, requiring library access) and an
  `ai::generated` provenance toggle. While it is on, the assistant advertises
  `propose_notes` and `get_inbox_summary`; `propose_notes` creates a pending batch, never a
  note. A proposal receipt in the chat has an **Open AI Inbox** action. The
  `assistant-inbox` panel (`PANEL_REGISTRY`, title AI Inbox) lists drafts grouped by target
  deck, shows fields/validation/duplicate warnings, and offers Approve, Reject, Undo, and
  Edit the created note. Approval is the only write path; the panel calls the proposal
  endpoints and never writes notes itself. After approval, each applied item also offers
  **Open note** (created, rewritten, or duplicate-skipped target) through
  `note.editRequested`, so the learner can return to the note the draft changed.
  **Selection and tags** (slice A4): the assistant gains `get_selection` and
  `propose_tags`; the Browse context can be a selection or a filter-only scope. Tag batches
  render their mode, tag chips, note count, and a sample preview in the AI Inbox. The server
  intersects proposals with the active selection and applies uniform add/remove/replace
  tags atomically, preserving `marked`; approval stores before/after tags for undo.
  **Rewrites** (slice A5): the review card's ⋯ menu has **Rewrite for clarity**, which opens
  the assistant with the card attached and a rewrite prompt. Propose consent advertises
  `propose_updates`; a rewrite batch never carries a taxonomical selection from a review
  card, while a Browse turn constrains it to the active selection. The AI Inbox renders a
  before/after diff of only the changed fields plus the model's reason. An applied rewrite
  offers **Open note**, which focuses the modified note in the Notes editor. Approving merges
  the changed values into the current full field map, revalidates the rendered card, compares
  the note's `content_hash`, and leaves every card's FSRS state untouched.
  **Organization** (slice A6): the assistant gains `list_presets`, `propose_decks`, and
  `propose_moves`. A deck proposal is a reviewable tree: each item shows its proposed path
  and preset, children reference a sibling by a client key, and approval creates the decks
  in dependency order in one transaction. A move proposal shows the destination path, note
  count, sample, and an explicit warning that the destination deck's preset applies to the
  moved cards; approval changes only `notes.deck_id` and the cards' `preset_id`. Undo
  removes created decks only while they are empty and restores each moved note to its
  previous deck while it is still in the destination.
  **Related notes** (slice A3): the Browse selection bar has **Related** (enabled for one
  selected note), which opens the `related-notes` panel. The panel shows retrieval coverage
  and lists semantically close notes with score, fields, tags, and **Open note**; the
  background indexer maintains the index, and manual builds live in Browser. If no local
  model is installed, it explains how to install one. The assistant's `find_related` tool
  uses the same endpoint.
  **External assistant** (slice A8): Settings has an **External assistant** section that
  creates scoped automation tokens (read, or read + propose), shows the raw token once,
  copies an MCP client configuration using `platform.resolveBackend()` for the API URL,
  lists expiry/last-used/revoked state, and revokes tokens. The section never displays a
  stored hash and never sends the token to a provider. The design is in
  [Assistant](assistant.md).
- Command palette: `Ctrl/Cmd+K`, grouped commands (Panels, Workspace), ranked filtering,
  Enter runs the first match, Escape closes.
- Status bar: library identity, active panel, readiness.
- A global File/Edit/View/Help menu bar remains deferred. The Browse pane has its own
  menu bar (ADR 0078) because a complete command set exists there and it must travel with
  a detached pane; global actions still live in the header button, the command palette,
  and the sidebar.

## Fast Add note capture

`src/shell/fastAdd/` implements the capture-first dialog (ADR 0073). It is shell-owned,
not a dockview panel: `Workbench` mounts `FastAddDialog` permanently and toggles its
`open` prop, so draft state survives closing. The shell never imports it from a panel.

- **Entry and shortcut.** The activity-bar `+`, the command palette's **Add note (Fast
  Add)**, and `Ctrl/Cmd+Alt+N` open the dialog. The chord ignores auto-repeat, IME
  composition, and `AltGraph`; it does not open over another modal, and the palette does
  not open over Fast Add.
- **Fields.** Auto-growing textareas (one line tall until the text wraps), a native
  deck selector labelled with the full `Parent::Child` path, and a comma-separated tags
  input. No preview, importance, or retention controls.
- **Quick note types.** The footer's lower-left **Note type** chip is an interactive
  pull-down selector (a native select styled as the chip, deliberately outside the Tab
  order) listing the types
  marked **Include in quick note type selector** (ADR 0082) that Fast Add can author: a
  `basic` type with at least one field whose fields after the first two are optional
  (Fast Add fills the first two and leaves the rest empty), or a `cloze` type whose
  template names its text field and whose other fields are optional. The shared Basic and
  Cloze types are marked by default; any type may be
  marked in either Options surface, but ineligible types stay hidden there. If nothing is
  marked, every eligible type is offered as a fallback; if only ineligible types are
  marked, the selector is empty and the dialog offers **Open Note Editor**.
- **Type and fields.** Values map by field ordinal, never by key or field name; a cloze
  type maps its question text to the template's cloze field. Switching types keeps the
  question, answer, tags, and deck in state (Cloze hides the answer but restores it when
  switching back). Basic is the initial default; once the user picks Cloze (or another
  quick type) that choice is remembered by note-type id under
  `fsrs-cards.fast-add.last-type.v1.<user_id>` until they change it. A hidden, deleted, or
  newly ineligible type falls back to the first basic-family type, then the first
  available type.
- **Cloze.** A cloze type shows one textarea for the template's cloze field and no
  answer row; extra fields such as Back Extra stay empty in Fast Add. A braces
  button at the top-right of the field wraps the selected text in `{{cN::…}}`; with no
  selection it inserts `{{cN::text}}` and selects the placeholder. The ordinal is one
  past the highest existing deletion. The button preserves the textarea selection and
  sits before the textarea in DOM, so forward Tab is unchanged. Saving a cloze note with
  no deletion shows a local error instead of calling the API.
- **Capture shortcuts.** `==answer==` and `==answer|hint==` convert to native
  `{{cN::…}}` markers while typing; a Basic note switches to the built-in Cloze type when
  the answer is empty and the type was not chosen by hand, with an Undo notice. The first
  top-level `::` splits `question::answer` on paste and save; a line containing only `::`
  splits a multiline note. `==` wins when both appear. Existing cloze markers, code spans
  and fences, links, URLs, IPv6 literals, and escaped markers are ignored. Two
  profile-local toggles live in Settings → Study → **Capture shortcuts** (ADR 0163). Fast
  Add shows a one-line tip and a header `?`; the note editor has the same `?` beside the
  field status line. The note editor runs the same parser but auto-switches only a new,
  untouched note; a saved note uses the note-type picker, whose positional warning and
  confirmation still apply.
  The editor applies the shortcuts only to Basic and Cloze types; Multiple Choice and
  Image Occlusion keep their own fields.
- **Images.** The question and answer textareas accept PNG, JPEG, or WebP images pasted
  from the clipboard or dropped onto the field, up to 10 MB each (ADR 0107). Each file
  uploads through `POST /v1/media` and inserts `![name](media:<uuid>)` at the captured
  selection; if the field changed during the upload the reference is appended instead,
  and several files are joined with blank lines. A muted “Uploading N image(s)… Save after
  it finishes.” line shows while an upload runs; Save and `Ctrl/Cmd+Enter` do nothing until
  it settles. Unsupported or oversized files and upload failures appear inline while the
  dialog is open (a failure completing after close goes to `status.hint`). Fast Add has no
  image picker or preview: the reference is saved verbatim and rendered by the editor,
  Browse/Quick Search previews, Review, and the template preview. Media references are
  stripped from the text sent to the semantic-suggestion endpoint.
- **Deck.** Context deck (active Overview/Review or the sidebar's last `deck.selected`) →
  the profile's last Fast Add deck (`fsrs-cards.fast-add.last-deck.v1.<user_id>`) → the
  root `Default` deck → the first deck. The last-used value is validated against the live
  list.
- **Keys.** Tab follows native order question → answer → deck → tags → Save; the
  footer note-type chip is click-only and is skipped by Tab because it is changed
  infrequently. Enter inserts
  a newline in a textarea, saves on the Save button, and saves in the tags input.
  `Ctrl/Cmd+Enter` saves anywhere; `Ctrl/Cmd+Shift+Enter` saves and closes. Escape closes
  and restores the focus target captured when the dialog opened. Keyboard handling skips
  IME composition (`isComposing`/keyCode 229) and repeats; a focus trap keeps Tab inside.
- **Save.** The payload is `POST /v1/notes` with the resolved type, deck, positional
  fields, optional tags, and importance tier c. A synchronous guard prevents a second request
  from a repeated chord. On success the shell emits `note.saved` and `cards.changed`, the
  dialog clears question/answer/tags/suggestions, keeps the deck and type, focuses the
  question, and shows a transient “Saved to …” line plus a polite live announcement.
  Errors keep every input; 404 reloads decks and focuses the selector, 422 shows the
  server message, and an unreachable backend says the draft is kept.
- **Drafts.** Unsaved text is held in memory per profile (`fastAddDraft.ts`), never in
  localStorage, and cleared after a successful save. The dialog is keyed by user id so a
  shared browser profile cannot show another account's draft.
- **Suggestions.** A 650 ms idle debounce calls `POST /v1/retrieval/suggest` (ADR 0075)
  with the current fields and considers up to **100 neighbours** (the API ceiling), one
  in-flight at a time, latest-draft coalescing, and stale responses ignored. The response
  shows at most the configured number of tags (default 7, range 4–10) and decks (default
  4, range 2–8), with separate absolute minimum similarities (default 30%, range 20–100%)
  set in Settings → **Fast Add suggestions**. Suggestions are hidden while the model is
  unavailable, below five indexed notes, or below 50% coverage; in those cases a muted
  line explains that the search index is incomplete or unavailable instead of silently
  showing nothing. While the Tags input is untouched, suggested tags appear as included
  chips and are added on save (remove with `×` or Backspace); once the user types a tag
  they become optional “click to add” chips, and clearing the field restores the included
  behavior. Deck hints are advisory, mouse-only rows (“Similar notes use … · Use”), one per
  returned deck up to the configured maximum, and are never applied automatically; the
  deck determines the note’s preset and scheduling context, so accepting one is always an
  explicit click. Nothing about a pending request delays Save (ADR 0090).
- **Editor suggestions.** The same debounced engine backs a second row inside the Note
  Editor tags bar, shared by the Notes panel and both Browser editors (ADR 0101). The row
  appears only while at least one suggestion is visible, is capped at about two chip lines
  and scrolls, and renders nothing when the response is empty, suppressed, or unavailable.
  Editor chips are click-to-add only and append to the comma-separated Tags input; they
  are never merged on Save, so editing an existing note cannot gain tags without an
  explicit click. Suggestions matching a tag already in the input (typed or loaded from
  the saved note, case-insensitive) are hidden. The profile-local preference
  `fsrs-cards.tag-suggestions.v1` (`editorChips`, default on) is controlled by Settings →
  Assistant & automation → **Note editor tag suggestions**; open editors react through the
  preference subscription. Fast Add keeps its independent included-versus-optional chip
  behavior.
- **Future work.** Proposed, unscheduled follow-ups are tracked in the
  [slice roadmap](../tasks/slice-roadmap.md#deferred-to-later-slices): an OS-level hotkey,
  extra entry points with context decks, post-save undo, a full note-type picker beyond
  the quick set, duplicate hints, tag autocomplete, a searchable deck selector, and index
  refresh after save.

## Design tokens

`src/styles/tokens.css` is authoritative. Default Dark is the `:root` fallback; 31 further
palettes override the same token names under `[data-theme="…"]`, including Default Light
and the editor/Obsidian-inspired palettes listed in Settings → Theme. Components use CSS
Modules and only `var(--token)`. Production UI must not hard-code hex colors. Dockview is
themed by mapping its variables to the tokens in `src/styles/dockview-theme.css`.
`scripts/gen_themes.py` is the authoring helper used to derive a new palette's text,
status, and accent shades to AA from the theme's surfaces and brand hues; it is not part
of the build.

The card-state legend is a semantic token family: `--state-new` (blue),
`--state-learning` (yellow), `--state-review` (green), `--state-relearning` (orange), and
`--state-due` (light red, deliberately not the rose/pink some palettes use for danger).
Each palette tunes the hues for contrast; `tests/themeTokens.test.ts` guards the text
pairs.

## Platform adapters

`src/platform/` exposes `PlatformAdapter` (`resolveBackend`, `restartBackend`,
`revealPath`, `canLogin`, `getSessionToken`, `setSessionToken`, `canRestoreBackups`,
`canManageBackupFiles`, `restoreBackup`, `chooseBackupFolder`, `chooseBackupFile`,
`openExternal`, `notify`). `restoreBackup` carries the validated media format, whether the
source is a folder, and the expected library id.
`createPlatformAdapter` chooses the browser or Tauri implementation; dynamic Tauri imports
stay inside `src/platform/tauri.ts`. Panels never import Tauri APIs. Adding a desktop
capability requires a plugin, Rust initialization, a capability entry, and an adapter
method. `notify` is used by the external backup reminder; it requests permission when the
first due reminder needs it and silently does nothing when permission is denied, leaving
the in-app banner as the fallback.

`resolveBackend` returns a `BackendInfo` with `status` (`starting`, `ready`, or `error`),
`baseUrl`, an optional per-launch `token`, and the library/log paths. The browser adapter
returns `/api` plus optional `VITE_API_BASE_URL`/`VITE_API_TOKEN` overrides. The Tauri
adapter invokes `backend_info` and polls while the sidecar is starting; `restartBackend`
invokes `backend_restart` and `revealPath` opens Explorer at the log file.

`App.tsx` resolves the backend asynchronously, fetches `/v1/auth/config`, and probes
`/v1/auth/me`. It renders `BootScreen` while starting or on a backend error, `LoginScreen`
when hosted login is enabled and no usable token exists, and the workbench only when ready.
Panel services receive the base URL and token; every panel continues to use `useServices()`.

Browser sessions store only the raw token in `localStorage`
(`fsrs-cards.session.token.v1`). A stored session takes precedence over a build-time
`VITE_API_TOKEN`; the desktop ignores stored sessions and uses its launch token. Sign-out
calls `/v1/auth/logout`, clears the token, and returns to login. A 401 on a session-bearing
client clears the token and returns to login; local/Tauri clients do not show login.

## Import and export in the UI

The Transfer panel has two tabs, `Import` and `Export`, with a complete ARIA tab list and
keyboard navigation (`TransferTabs`). Import is file-first. `FileSection` accepts one file;
`ImportScreen` inspects it with `POST /v1/import/inspect/file`, and `PreflightSummary` shows
the manifest-authoritative format, counts, samples, warnings, and record errors. The
extension is only a hint: a mismatch warns and requires confirmation. With no file selected,
a paste event on the active Import tab reads Tab/Pipe-delimited text from the clipboard,
ignores editable targets, and feeds an in-memory `.txt` file through the same inspect path; a
selected file ignores further paste. For text files, `importModel.ts` detects the first
content row as a header only when enough cells are known field or table labels, so a leading
blank line or a Q&A first row stays data. The screen then renders `DestinationSection`,
`OptionsSection`, and, for delimited text, `FieldMappingSection` with the shared positional
mapping.
Behavior settings are profile-local
(`fsrs-cards.transfer.default-import-delimiter.v1` and the behavior record); destination, tag
text, and mapping are per run. The behavior record also carries the default importance tier
(**c** unless changed), the notes-table `#importance column` toggle, and the export
checkbox. A sticky `ActionBar` owns Import, the progress box, and the
blocking reason, so Import is disabled only for an error the user can see.

Delimited import maps regular column N to field N of each row's note type and resolves the
note type and deck per row. Fields use Tab or Pipe; tags always use commas, with quoting for
a tag that contains a comma or quote. `FieldMappingSection` and `MappingPreview` render two selector lists:
**Special columns** (note type, deck, GUID, tags, importance, retention) and **Fields**. Source
options read `3. front` with a header and `Column 3` without one; there is no drag or drop.
The fields list keeps ten rows visible and scrolls. The right column shows the real field
names when every row resolves to one note type and `Field 1…N` when the file carries several;
the distinction is the resolved type count, not whether a note-type column is mapped. Inspect
returns low-cardinality column profiles (up to 31 values, each with a count and up to five
sample rows) so the preview can group one row per type without a second upload. The preview
shares a ten-row budget, gives every type at least one row past ten types, and caps at 30
types with a truncation notice. `#key:value` headers are hints, not authority. The action
sends column indices. A single-transaction mode uses row savepoints and rolls back every row
on cancel or a fatal error. One note type and one deck per row are supported; mixed-type
selections use sequential columns.

Archives (`.fsz`, `.fszd`) show a preflight summary and note samples, then Auto, Restore, or
Merge plus notes/note-type update conditions, safe note-type copy, the Restore-only
learning-progress toggle, and tag options. UWorld containers show the embedded note type,
note-type mode, deck path, source, and shared note options. A split set is detected from
`part01`; `setImport.ts` stages every part, validates the set block, and commits once, with
the commit polling a progress id. Progress and cancellation share the shell
`shell/progress/StagedProgress` component. Its model (`stageProgress.ts`) is pure and its
view is built by `transferProgress.ts`: a segmented overall bar across Upload, Read, Media,
and Records (Stage parts plus the import stages for a split set) over a detailed
current-stage bar with count, ticker, throughput, ETA, and stall text. The overall measure is
imported records; media and section counts stay in their own stage. A finished run is
replaced by a completion summary.

`ImportResult` renders the unified New / Updated / Skipped / Failed report: exact counts, up
to 200 detail rows per group, the format/mode/media/source summary, a full-log download from
`GET /v1/import/reports/{id}/log.csv`, and **Show in Browser**. Show in Browser emits
`browse.notesRequested`; the Browser replaces its filter with the group's note IDs and shows
a first-200 notice when the group was capped. A successful import emits `library.changed`
and offers **Review these cards** (`review.requested`).

The Export tab uses `FormatSelector`, `ScopeSection`, `ExportOptionsSection`,
`ExportSummary`, and `ExportResult`. It offers collection archive (`.fsz`), deck archive
(`.fszd`), notes table, cards table, and UWorld container (`.fszc`) over one shared scope:
whole collection, deck, deck + subdecks, search, Browser selection, saved search, or note
GUID list. A normal open defaults to Deck archive, a deck row opens Deck archive at that
deck, and the Browser selection and Note Editor open Notes table. UWorld export is offered
only when the live summary resolves the scope to one Multiple Choice note type.

Live summaries come from `/v1/export/fsz/summary`, `/v1/export/notes-table/summary`,
`/v1/export/cards-table/summary`, and `/v1/export/fszc/summary`. Saving uses
`platform.saveBinaryResponse` for archives and containers and `platform.saveTextFile` for
tables. Archives and containers use a progress id and Cancel. `.fsz` and `.fszd` report
reading, media, and writing; `.fszc` also reports record reading, media, and container build
progress, and its save stage follows the bytes written. A cancelled save is reported
without leaving a partial file. The result banner reports the saved path, counts, **Show in
folder** when the platform provides a path, and **Export again**.

The Browser and Note Editor no longer save JSON or CSV copies directly. Their **Export**
menus emit `transfer.exportRequested` with the current note or selection as a notes- or
cards-table scope. A deck row's Export emits the deck-archive scope. A deck row's Import
emits `transfer.importRequested`. The shell retargets an already-open Transfer panel through
`transfer.importIntent` and `transfer.exportIntent`; it opens a new panel and passes a
pending intent when none exists. Library JSON remains API-only.

Settings includes a "Data & backups" section backed by `/v1/maintenance/backups`: it lists
snapshots (reason, time, size, schema, image count/size, and Recent/Daily/Weekly/Monthly
tier badges), creates a **Snapshot now** manual snapshot, reveals the backups folder, and
edits the automatic interval (5–240 minutes) and the four GFS counts (recent 1–100;
daily/weekly/monthly may be 0). The list reports the effective recovery window, total disk
use, and an unavailable custom folder rather than silently looking empty. Restore is only
offered when `platform.canRestoreBackups`; selecting a snapshot validates it through the
API, creates a pre-restore snapshot, invokes the Rust restore command with the validated
media format and library id, and reloads the app on success (or shows a reload action after
a post-stop failure).

The section also renders the external backup reminder from
`/v1/maintenance/backups/reminder`: an on/off switch, a Daily/Weekly/Monthly/Custom
cadence (custom days 1–30, weeks 1–4, months 1–12), an optional default parent folder,
last-export and next-reminder status, and a **Back up to default location** action that
uses a dated export. The reminder draft is saved with its own PATCH, independently of the
full-row backup settings. A blank default folder means the user chooses an exact folder
with **Save a backup folder…**; a missing configured parent warns but remains a valid
saved preference. Only a successful export resets the timer; **Snapshot now** and restores
do not.

A shell-level banner polls `/v1/maintenance/backups/reminder` on launch, every 60 seconds
while the window is visible, on visibility/focus changes, and after
`backup.reminderChanged`. It renders only when the active profile's reminder is enabled
and due, and offers **Back up now**, **Later (N days)**, and **Turn off**. With a
configured available parent, **Back up now** writes a dated folder directly and emits a
status hint; with no usable default it sets a one-shot settings target and opens
**Data & backups** through `pane.openRequested` + `settings.categoryRequested`. The
banner and Settings stay in sync through `backup.reminderChanged`. Desktop calls
`platform.notify` at most once per due occurrence, deduplicated through profile-scoped
storage; the browser workbench never emits a native notification and relies on the
in-app banner. Hosted PostgreSQL reports the reminder unsupported, so no banner appears.

When `platform.canManageBackupFiles` is true (desktop only), the section also offers
**Save a backup folder…**, **Restore from file…**, and **Restore from folder…**. The Rust
shell owns the folder and file pickers; the workbench never imports Tauri APIs. Saving a
copy writes a self-contained folder (main database, media metadata, manifest, index, and
friendly-named images) and asks before replacing a non-empty folder. Restoring validates the
source first, warns when images are absent or legacy, and uses the same two-step confirmed
restore. The browser workbench shows the settings and snapshot list but hides the folder and
file actions.

## API client

- Backend OpenAPI is the contract; `docs/contracts/openapi.v1.json` is committed and
  documents the `BearerAuth` scheme on protected operations.
- `pnpm client:generate` writes `packages/api-client/src/generated/schema.d.ts`; never
  hand-edit it.
- Preset options are read/written through `GET/PATCH /v1/presets/{id}/options`; card
  suspension through `GET /v1/cards/{id}/suspension` and `POST/DELETE
  /v1/cards/{id}/suspend`. The Review panel reads the item's `preset_id` to load timer and
  auto-advance settings.
- The hand-written client wraps `fetch`, maps the error envelope to `FsrsCardsApiError`,
  accepts `baseUrl`/`authToken`/`fetch`/`onUnauthorized` options, and is injectable for
  tests. It also exposes `getAuthConfig`, `register`, `login`, `me`, `logout`, `listBackups`,
  `createBackup`, `getBackupSettings`, `updateBackupSettings`, `exportBackup`, and
  `validateBackup`.
- The Vite dev server proxies `/api/*` to `127.0.0.1:8000`, stripping the prefix.
- A packaged build has no proxy: the client receives the sidecar's dynamic loopback URL
  and the per-launch bearer token from the platform adapter.

## Testing

- Vitest: layout schema/migration, registry, event bus, pure command logic, backend config,
  session storage, auth token precedence, CSV headers, and client token/backup plumbing.
- Playwright: the main suite runs the local-mode workbench, including an import→review flow
  (sample/file input, Notes refresh, imported card rated), Settings backup list/create and
  retention persistence,
  pane replacement/split/close, detaching a group into a popout window, the Browse card
  browser (search, filters, selection, columns, saved searches), and its embedded editor
  (row load, full table width, collapse, dock right with the stacked preview, detach into
  a Notes split). `pnpm workbench:e2e:auth` starts
  a bearer-mode API with a temporary migrated database and verifies register, session
  persistence, sign-out, and login.
- Tauri is verified with `cargo check`, `cargo test`, `pnpm desktop:smoke`, and an installed
  build; WebView2 cannot be driven by Playwright.
