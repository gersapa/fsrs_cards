---
title: "Workbench Panel Contracts"
summary: "Panel registration, config, lifecycle, and per-panel contracts in the workbench."
status: "Active"
date: "2026-12-08"
---

# Workbench Panel Contracts

- **Status:** Panel contracts for the registered workbench panels.
- **Date:** 2026-12-08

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
- Shared pure review/search modules live in `src/shell/` (`reviewCard`, `typedAnswer`,
  `reviewPeek`, `reviewTrailStore`, `quickSearch/`, and `quickFind/`); the old panel paths
  are re-export shims. This lets the shell-owned Quick Find overlay reuse the card shape,
  trail, and search path without importing a panel (ADR 0248).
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
  accessible name: Sort Field, Decks, p, DR, Due, Int, NR, 1R, Rep, Rev, Lap, Pos,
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
- **Documents:** one ad hoc Markdown document per panel tab (`config.documentId`;
  several tabs or splits may show different documents). The fixed ActivityBar has a
  **Documents** activity whose contextual sidebar carries Help and an options menu
  (`New folder`, `Organize folders`) plus actions, in order: **Read documents**
  (shell-only placeholder panel `documents-read`), **New document** (creates in the
  selected folder or unfiled and opens its panel), **Open documents…** (the
  `DialogFrame` picker), and **Document browser** (shell-only placeholder panel
  `documents-browser`). Below the actions is an independent folders-only tree with
  an **All documents** root and a direct-document list for the selected folder;
  full organize supports folder create/rename/move/delete (deleting moves contents
  to the parent) and dragging documents into folders or to top level. Clicking a
  document in the sidebar list opens or focuses its panel in read (Preview) mode
  (`preview: true` in the panel config, or the `documents.previewRequested` event
  when already open); **New document** still opens in edit mode. The command
  palette mirrors **New document**, **Open document…**, **Read documents**, and
  **Document browser**. Opening an already open document focuses its panel. The
  panel holds a title input that fills once from the first visible body line while
  empty, a collapsible **Details** section (Context, Source, Folder, Tags with
  note-tag suggestion chips, then Markdown Summary and Comments editors), and the shared
  `MarkdownFieldEditor` body. Both Markdown editors use CodeMirror history and
  keymaps (Ctrl/Cmd+A select all, Ctrl/Cmd+Z undo, Ctrl/Cmd+Y or Ctrl/Cmd+Shift+Z
  redo) plus the note editor's clipboard/media pipeline: rich HTML to Markdown,
  dollar-math normalization, inline SVG/data-image diagram uploads, file paste or
  drop, media-library insert/link, and `MediaLinkViewer` for media links. The
  `DocumentEditorToolbar` mirrors the note editor's generic formatting/insert
  controls (Undo/Redo, inline styles, colour, alignment, media, links, rule,
  lists, indent/outdent, ™, Markdown source toggle); note-type-only tools are
  excluded. Edit commands apply through the field editor's `replaceRange` so
  undo/redo covers typing, paste, formatting, and media insertion. In an active
  preview pane plain **E** switches to edit mode and focuses the body; in edit
  mode Ctrl/Cmd+W or Escape with focus in the panel returns to Preview keeping
  draft edits, after any open overlay handles the key (ADR 0270).
  Preview renders only non-empty context, source link, tag chips, and a
  Summary collapsed to three lines with Show more / Show less, then the body via
  `CardMarkdown`; fenced `mermaid` code blocks render as diagrams through the shared
  Mermaid renderer (ADR 0276). Comments are not rendered inline in Preview: the Preview
  right-click menu and a toolbar **Comments** toggle open a small non-modal,
  draggable/resizable `FloatingWindow` with the Comments Markdown editor while the
  article remains usable; its geometry is profile-scoped and edits auto-save with
  debounce and flush on close (ADR 0280). Preview text follows `--card-font-scale`, so Ctrl/Cmd + +/-,
  Ctrl/Cmd + wheel, and Ctrl/Cmd + 0 adjust/reset its size through the shared
  card text-scale shortcuts. An explicit **Save** with a dirty marker and Ctrl/Cmd+S
  (`updateDocument`) covers all fields, folder, and canonical tags; **Move to
  Recycle Bin…** confirms soft delete and closes the tab. It is not a note or card
  and has no scheduling state (ADR 0259, ADR 0260, ADR 0261). The Recycle Bin gains
  a Documents filter, count, and restore/purge actions for that kind.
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
  indent/outdent, rule, ™ and Cloze insert Markdown or the safe tags, while math renders
  from `\(...\)`/`\[...\]`/`$$...$$` delimiters without a toolbar insert action, and
  abbreviation stays disabled; the per-field `<>` button toggles Markdown source (ADR 0035,
  ADR 0058, ADR 0126, ADR 0242). **Insert media** opens a two-item menu: **Choose from media
  library…** shows the shared searchable picker in insert mode (all kinds, with an
  All/Images/Audio/Video filter) and embeds the chosen item as `![name](media:<uuid>)`;
  **Upload from this device…** uploads an image (PNG/JPEG/WebP up to 10 MB), MP4 video up
  to 250 MB, or MP3/WAV/M4A/AAC/OGG/FLAC audio up to 80 MB from a file picker. Files can
  also be pasted or dropped directly onto a field, with at most two uploads in flight.
  A pasted `text/html` fragment that carries remote `https:` pictures keeps them in place
  as `![alt](https://example.com/image.png)` image references, so Review renders them by URL; inline SVG and
  `data:` images still upload as media (ADR 0058, ADR 0240). Both paths insert
  `![name](media:<uuid>)` at the captured selection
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
  labelled role-tinted block (amber **User note**, violet **AI note**) set at 0.9× the card
  text by the app default stylesheet; a blank field renders nothing, and renaming the
  field removes the treatment. Front and back field text share the card's base size, and
  editing the default CSS (or its Customize copy in Styling) changes the note ratio.
  Markdown tables fill the measure when they fit and scroll horizontally when
  they do not. Cloze and Image Occlusion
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
  shows the app default stylesheet read-only (ADR 0247), applied to every card surface
  before the selected card type's own CSS (stored as `render.css`, ADR 0040). **Customize**
  copies the default into the editable CSS and **Reset CSS** clears it back to the default;
  template CSS is applied after the default and wins equal-specificity ties. Every selector
  is scoped under the card in the preview and in Review. The Preview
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
  through `CardMarkdown` (GFM plus a sanitized `u`/`mark`/colour/alignment subset, ADR
  0058, KaTeX math from `\(...\)`, `\[...\]` and `$$...$$` after sanitization, with
  doubled ChatGPT copies normalized, ADR 0242, HTTPS links that point straight at a
  picture rendered as the picture with the link as the load-error fallback, ADR 0250,
  and fenced `mermaid` code blocks rendered as SVG by a lazy-loaded Mermaid v13 renderer
  with `securityLevel: "strict"`, the containing theme's light/dark theme, and the raw
  code block as the loading/error fallback, ADR 0276);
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
  `MediaLinkViewer` and renders an `https:` link that points straight at a picture as the
  picture (ADR 0250). An image in that
  viewer renders through `ZoomableImage` (`src/media/imageZoom.ts`): fitted on open to
  contain in the viewport (upscaling small images), zoom shown as true natural-pixel
  percentage with a 100% floor and an 8×-fit ceiling, clamped pan, Ctrl/Cmd+wheel and
  Ctrl/Cmd +/−/0 zoom, pointer pinch, drag-to-pan when zoomed, double-click cycling
  fit → 100% → 150% → 200% around the pointer, and a −/percentage/+/Fit toolbar; video/audio and inline card
  images keep `MediaEmbed` outside Review, and `FloatingWindow` still owns the close
  behavior for an image viewer: the image-mode viewer ignores outside presses and
  consumes Escape without closing, and closes only through its title-bar × or
  Ctrl/Cmd+W (ADR 0279).
  In Review and its history peek, a library image — or a remote picture that a card link
  rendered (ADR 0250, marked `data-link-image-src`) — on the revealed back block content
  gets a zoom frame: `cursor: zoom-in`, a hover magnifier badge, and a single-click target;
  double-click remains the fallback on both sides. The frame carries the library image MIME,
  and a library SVG is sized by CSS to the `80ch` answer column and the card body's measured
  `--review-card-body-height`, while raster images — including remote link pictures — keep
  their natural size. The same viewer opens in image mode at the measured Review surface
  (Standard pane, Focus pane, or Theater section), floored at 320×240 and remounted with
  fit reset when the presentation mode changes; if the surface cannot be measured it falls
  back to natural size plus chrome, capped at 90% of the viewport. Remote link pictures load
  directly from their `https:` URL, re-checked by the resolver; they never enter the media
  store (ADR 0251). O/T stay reachable while the viewer is open through `data-review-owned`,
  and outside presses and Escape are ignored (Escape is consumed by the topmost
  `FloatingWindow`), so only the title-bar × button or Ctrl/Cmd+W closes the viewer
  (ADR 0279).
  Front-side images keep double-click only;
  images inside a link, inline/choice content, raw image-occlusion images (which carry only
  `data-media-id`), raw remote Markdown images (no link marker), and video/audio stay
  non-clickable (ADR 0245, ADR 0246, ADR 0251). The Media
  Library details image preview opens the same viewer. A media link's
  text is the visible card text; its reference still counts as media usage because usage
  scans every `media:<uuid>` occurrence in the field text (ADR 0121). The Review panel's
  window keydown guard treats `audio` and `video` as typing targets, so Space and the
  rating keys do not fire while a player is focused (ADR 0129).
