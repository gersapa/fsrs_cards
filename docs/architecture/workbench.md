# Frontend Workbench

- **Status:** Architecture of record for the implemented workbench: shell, panels, layout,
  events, assistant, import/backup UI, design tokens, and platform adapters. Current slice
  and refinement state lives in `docs/tasks/slice-roadmap.md`.
- **Date:** 2026-11-04

## Regions

```text
┌──────────────────────────────────────────────────────────────┐
│ header: brand · library · Commands (Ctrl/Cmd+K) · icons      │
├───┬───────────────┬──────────────────────────────────────────┤
│ A │ contextual    │  Dockview: one pane per group; split     │
│ c │ sidebar       │  and popout groups, no tab strip         │
│ t │ 350px         │                                          │
│ i │ (220px min)   │                                          │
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

## Panel catalog

| Panel | Responsibility | Status |
|---|---|---|
| Welcome | Product, API health, current slice | implemented |
| Notes / Card Editor | Type/Deck, live card preview, fields and MC authoring, retention/priority card options, Fields/Cards menus, resizable split or single-pane layout; shared `noteEditor/NoteEditor` also embedded by Browse | implemented |
| Browse | Anki-style card browser: search syntax, filter sidebar, sortable columns, selection, card actions, and an embedded card editor docked bottom or right | implemented |
| Start Session | scope selection, ordering/randomization settings, normal/filtered start, ahead options | implemented |
| Review | queue, reveal, ratings with interval previews, skip, pause/resume/end, history, MC shuffle, ahead prompt, card-actions menu, card info | implemented |
| Session History | session list, status, kinds and planned/reviewed/skipped counts | implemented |
| Planner | exam target, two-way start/days window, blackout count, capacity, plan preview/replan, versions, stale notification | implemented |
| Statistics | retention, workload, forecast, interval distribution, kind breakdown | implemented |
| Graphics Statistics | Six-tab Anki-style graph window (Calendar, Workload, Collection, Retention, Card Memory, Review Habits) with per-tab drag reordering: Today, Future Due, Calendar, Reviews, Card Counts, Review Intervals, Card Stability, Card Difficulty, Card Retrievability, Retention, Hourly Breakdown, Answer Buttons, Added | implemented |
| Settings | study days, presets, daily limits, priority labels, randomization defaults | implemented |
| Import / Export | CSV/TSV, Notes JSON, and Library JSON import with preview and positional mapping; scoped Library JSON v2 (note, search/selection/saved search/GUID list, deck or subtree, collection) and full/simple one-row-per-note CSV export with download | implemented |
| Weighted Review Start | target count, deck weights/profile, ordering/randomization, allocation report | implemented |
| Deck Summary | per-deck counts, maturity, learned/unseen, done estimate, Study Now | implemented |
| Overview | Decks activity companion: header row aligned with the summary border, a 420px-content **All Decks** summary card spanning the calendar-width column, and study-speed and review-heatmap widgets in the same column | implemented |
| Deck Options | preset selection and management, daily limits, steps, retention, FSRS parameters, optimization, leeches/suspension, timers/auto advance, display-order defaults, deck priority | implemented (burying, audio, and easy days remain inactive) |

## Panel contracts

- `PANEL_REGISTRY` maps every panel type to a title, default config, and component.
- `createPanelInstance` returns a typed instance with a stable ID; the workspace focuses an
  existing instance of the same type instead of opening a duplicate.
- Activities: Home, Browse, Decks, Note types, Review, Statistics, Graphics
  statistics, Planner. The Decks activity opens the `overview` panel alongside its
  sidebar. The
  Note types activity opens the `note-types` panel: a filterable note-type list with a
  ☰ menu holding New…/Rename…/Delete beside Fields/Templates/Options tabs (the selected
  type's kind/note-count summary sits at the tab bar's right in the theme's blue), sharing
  `src/noteTypes/` editors with the Notes panel dialogs. Deleting a type is refused while
  any note, including soft-deleted notes, references it; deleting a built-in hides it for
  that profile. The Browse activity opens the `browse` panel.
- **Browse:** a card-level table over `GET /v1/browser/cards` (ADR 0036). The search box
  accepts the Anki-style subset parsed by `modules/content/search.py`: bare terms,
  `deck:`, `note:`, `tag:`, `field:`, `is:`, `flag:`, `added:`, `edited:`, `rated:`,
  `due:`, `prop:` comparisons, `-` negation, `or`, parentheses, and `*`/`_` wildcards.
  The search form has a **Live** toggle (off by default, persisted under
  `fsrs-cards.browse.live-search.v1`) that commits the draft query after 200 ms of typing
  inactivity; Enter and **Search** still commit immediately, and turning Live off returns
  to Enter-only. Automatic commits use the same `applySearch` path, so pagination,
  selection, and message state reset exactly like a typed search. Responses carry a
  generation number, so only the newest request may update the table or loading state.
  No index, schema, or API change; ADR 0036's index-backed-query deferral stands. A
  full-text index (SQLite FTS5 plus PostgreSQL `tsvector`/GIN) remains a documented future
  proposal in the roadmap, not scheduled and only to be built if measured type-ahead
  latency requires it.
  The left filter sidebar mirrors the grammar with Today, Flags, Card State, Decks, Note
  Types, and Tags sections plus browser-local saved searches, separated by hairlines.
  Saved Searches and Today stay pinned at the top; the other five section titles are
  drag-reorderable (dropping on a title bar's top or bottom half inserts before or after
  it, and Alt+↑/↓ moves the focused section), and the order persists in this browser
  profile under `fsrs-cards.browse.section-order.v1`. Reordering never changes the rows
  inside a section.
  Decks and Tags render as collapsible trees: paths and tags split on `::` indent one
  level per segment (12px), each parent row toggles its children with the disclosure
  arrow immediately left of its label, deck rows use segment names, and tag rows show
  subtree note counts. Clicking a parent `deck:`/`tag:` filter includes
  its descendants. Clicking a filter replaces
  the query, Ctrl-click appends AND, Shift-click appends a parenthesized OR, and
  Alt-click appends the negation, and the sidebar's Filter box narrows the lists.
  Pressing Enter in that box opens only the branches that hide a match: sections with a
  hit and the collapsed tag/deck parents above it. Rows the user collapsed otherwise keep
  their state, including a matched parent's own children. Each matched row gets the
  selected-deck background (`--surface-3`), and the sidebar scrolls the first match into
  its vertical center. Every
  Today, Flags, Card State, Decks, Note Types, and Tags row shows its card total; the
  totals come from `GET /v1/browser/counts` (deck rows roll up descendants so the number
  matches the `deck:` query) and refresh with the panel's other sidebar data.
  Rows
  carry a flag, suspended, or marked accent in that precedence. The table sorts
  server-side by any column (click a header to reverse) and pages 100 rows at a time.
  Selection is click, Ctrl-click, and Shift-click; the action bar edits, suspends/
  unsuspends, buries, flags, or deletes the selected cards (note deletion is confirmed).
  Double-click or Enter loads the row into the embedded **card editor** pane (ADR 0039):
  the shared `noteEditor/NoteEditor`, mounted through `panels/browse/BrowserEditCard.tsx`,
  starts open at 60% docked at the bottom and can be docked right (fields above a stacked
  Front/Back preview with a horizontal divider) or resized by its border. There is no
  separate "Card editor" header row: the editor's own top bar carries the single-line
  `Note | Card | Deck | New` controls (labels shortened only in this embedded editor),
  the preview swap, and the host controls **Dock right/bottom**, **Window**, and
  **Hide** on the right (the pane toggle itself lives in the browser's top search row). The browser editor's formatting tools collapse to a rounded grab
  bar above the first field and slide open on hover or keyboard focus; preview face titles
  and field titles render slightly smaller here. A pane toggle pinned in the browser's top
  search row always restores a hidden editor, even with an empty selection. The blue window
  icon there, or **Window** in the editor bar, opens the editor as a floating in-app window
  (drag to move, corner to resize, ×/Escape to close) that returns to the browser. Opening
  it collapses the embedded pane; closing restores that pane only if it had been visible. The bottom
  pager (Previous/Next) only appears when the library exceeds the 100-row page. Visible
  columns, saved searches, and
  the pane's open/dock/size geometry persist in this browser profile under
  `fsrs-cards.browse.*`; the split/preview toggle is host-owned while embedded.
- Panels receive `PanelProps` (`instance`) and use `useServices()` / `usePlatform()`.
- Panels never import another panel, the registry, Dockview, or Tauri APIs. An
  architecture test enforces this.
- Dialogs carry a `?` icon instead of a Help button: hovering or focusing it writes a
  one-line hint to the status bar (`status.hint` on the event bus) and clicking opens the
  matching page under `docs/help/` through `platform.openExternal`.
- Panel config is JSON and versioned. It contains references and presentation state,
  never note or card content.
- Cross-panel communication uses the typed event bus; payloads carry IDs, not objects.
- **Notes / Card Editor:** a create/edit window, not a library list. The top bar has
  Type, Deck, Retention, and Priority on uniformly sized controls; the left pane previews
  the generated card with a Front/Back toggle (card tabs only when several cards are
  generated); the right pane holds the fields — Multiple Choice choice slots included, each
  rendered like any other field with the correct-answer radio at the start of its header
  action strip (one group for a single-answer type, independent toggles for a multi-answer
  clone, disabled on non-choice fields) — tags, and actions. A three-row toolbar above the fields carries
  Fields…/Cards…/Type settings/Preview plus style, paragraph, and insert groups; plain-text
  insertions (lists, indent/outdent, rule, ™, Cloze) work and rich-text/media/math actions
  are shown disabled (ADR 0035). The preview stacks “Front of the Card” and “Back of the
  Card” split 30/70 by default with a draggable, profile-persisted divider and keyboard
  adjustment, no note-type kicker, and an “Empty” flag on the title row of an empty side
  instead of placeholder text. Each block scrolls inside its share when its text is
  longer, so a long question cannot push the Back block out of the pane. For field-based
  Multiple Choice the blocks render the template segments, so `{{choices}}` and
  `{{correct_answers}}` appear where the template places them (ADR 0050); previews use
  authored choice order. The Cards window offers the generated tokens in its insert menu,
  shows a **Generated** chip row under the template editor (`{{choices}}`; also
  `{{correct_answers}}` on the back) that inserts or removes each token and marks the ones
  in use, and offers a factory-template restore. The top bar orders Note type, Card type (a compact card
  selector that drives the preview), Deck | the pane-layout icon; ⋯ menus beside those
  three controls open Fields…, Card types…, and a New deck window.
  The Preview button opens a window that is an exact replica of the review card at
  repetition time: the note-type · template kicker, the question, options, and the answer
  with its green rule, plus the review's bottom bar — a label-sized centered **Show answer**
  or the four ratings once revealed, with the inactive ⋯ actions button at the right.
  Clicking Show answer, an option, or a rating behaves like the review face. Card tabs (for
  multi-card types) and Close sit above and below the replica.
  **Delete note** sits in the top bar immediately left of the pane-layout toggle (in the
  embedded browser editor it follows Dock/Window/Hide) and still asks for confirmation.
  Open…, New, Save, and Close are a right-aligned row
  pinned to the bottom of the editor, with a ⋯ menu and read-only
  `Retention: … · Priority: …` status text at its left in the blue focus color (the menu
  sets both values); Open… is a searchable window, Preview sits at the end of the tags
  row, and the old
  Draft/Saved pill is gone. **Close** warns when the draft differs from the saved note
  (every field, tag, priority, retention, type, and choice), offering **Discard and close**
  or **Keep editing**; a clean editor closes immediately. In the Notes panel, Close asks
  the shell to remove the pane and return to the pane shown before it, restoring the
  replaced pane when necessary. In the browser's embedded editor it hides the pane, and in
  the floating card window it closes the window. There is no deck filter. **Open…** is a
  searchable picker. The Type control is a button that opens the floating, resizable
  **Choose Note Type** window (filter, list, Choose / Manage… / Cancel). Changing type keeps a
  per-type draft of the fields and correct marks, maps positionally, and applies on Save; a
  new note may switch freely, a saved non-MC note may move to MC with a warning, and MC notes
  may not leave the family or move from multi- to single-answer (ADR 0047). The picker disables
  refused targets with a reason. **Manage…** opens the **Note Types** window (note counts, Add… by cloning an
  existing type, Rename…, Delete, Options…, Close), and **Options…** edits the type's
  LaTeX header/footer and dvisvgm flag. Built-in types are shared rows with per-user
  name/option overrides; custom types belong to the profile (ADR 0030). A vertical
  separator resizes the preview (20–70%, remembered), and the pane-layout icon toggles
  the two-area view and editor-only. Field editors start one line tall and auto-grow with
  their text; the Tags input is a fixed bar above the bottom actions. The toolbar starts
  with the type-settings gear and
  then style, paragraph, and insert groups, with Cloze (for Cloze notes) and Clear field.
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
  note-type fields or templates; ADR 0004 defers that. Fields are
  plain text, so rich-text formatting is not offered. Retention and Priority apply to all
  cards of the note; retention is a card-level override (`retention_override`) and
  `NoteOut.retention_mixed` reports disagreement. The new-deck input accepts
  `Parent::Child::Leaf` paths and creates missing ancestors; the deck rename dialog accepts
  a full path too, moving the deck under the created/resolved ancestors with the last
  segment as its name, and rejects moves into its own subdecks. New notes require a deck; the
  tree's Top level cannot hold notes. Tag names may contain `::`; the store normalizes them
  to lowercase, and a hierarchical tag tree is future work.

## Session UI

- **Start session (composable set, Slice 15, ADR 0045):** choose a scope
  (deck/subtree, tag, saved group), a **filtered** universe (every matching card, due or
  not; new cards only when explicitly included), an optional **target**, optional
  **weighted** allocation (a saved profile or per-deck weights), an optional **ahead** axis,
  category order, priority-first/due-first, and randomization. The panel shows a running
  set and its remaining/reviewed/dropped counts. Starting a set pauses the running one,
  never abandons it.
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
- **Review:** multiple-choice cards are served through the presentation endpoint. Correct
  options are assigned random display positions first, the distractors fill the rest, and the
  list is labeled `a)`, `b)`, `c)`, … in display order. Selecting a choice only marks it
  (radio for a single answer, checkboxes for a clone that accepts several); **Show answer**
  submits the selected IDs and reveals the template back, with correct rows green,
  selected-wrong rows red, the template's `Correct answer(s): c), d)` line, and the
  Correct/Incorrect verdict. Correctness is an exact set match (ADRs 0046, 0050). Choice
  rows keep the radio/checkbox, letter, and text on one line on the card background,
  inherit the card's font size/family, and can be restyled through the template CSS
  (`ul`/`label`); long text wraps under itself, and a paragraph gap separates the stem from
  the list. The Preview window reveals the back without requiring a selection. A front
  template without `{{choices}}` is a self-graded free-recall card: no presentation, Show
  answer reveals the template's label followed by the generated `a) text` key rows in
  authored order, and rating records no correctness.
  Typed-answer cards show a **Type the answer** input and compare after trimming,
  case-folding, and collapsing whitespace. Both reveal correctness before the manual rating.
  Other note types keep the reveal-then-rate flow (ADRs 0046, 0049, 0050).
- **Review stream (Slice 13, ADR 0045):** with no active session the Review panel renders
  `GET /v1/review/queue` instead of requiring a Start action. The queue is recomputed on
  every load and after each rating, so stopping needs no End. The header shows the stream
  counts and a scope chip (`All decks` or the deck chosen by Study Now, with **Show all**);
  paused sets appear as **Resume** actions. An empty queue reads “Nothing is due today”
  (or “Nothing is due in <deck>”). Stream submissions send `session_id: null` and a stable
  client-generated `review_log_id` so retries are idempotent; card actions that remove the
  card refetch the queue. The Start Session launcher remains the explicit set entry point.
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
  Preview and card
  history live in a right side pane toggled by the
  `Stats` button next to Skip (`aria-pressed`, active styling); the pane defaults closed
  and the choice is remembered per browser profile. Closing it gives the card the full
  width. Below 800px the side pane stacks under the card.
- **Card actions:** a three-dot button sits in the card's bottom bar and opens a
  two-section popover — **Card** (flag, bury, reset, set due date, suspend, card info,
  previous card info, delete card) and **Note** (edit, mark, bury, suspend, create copy,
  delete note). The flag row carries six colored swatches (red, orange, green, blue,
  yellow, white); setting a flag is one click and clicking the active one clears it,
  with no submenu (ADR 0043). Entries whose backend is not built yet stay laid out but disabled with a
  `soon` hint (Forget card, Change note type…). Delete card soft-deletes that card and
  keeps the note while other cards remain; deleting a note's last card deletes the note
  too. Delete note removes the whole note. A
  divider separates the Card actions from the card options: Priority (1–5, highest first)
  and Retention (a card override in 80–95% or Inherit). The
  popover floats above the trigger and never reflows the card. Deck `Options` is not in
  this menu. Actions that remove the current card call the session skip endpoint so the
  queue advances without a review log. `Edit note` emits `note.editRequested`; the shell
  focuses the Notes panel (opening it with a `noteId` config when absent).
- **Settings:** study timezone and day-start hour, default preset, preset retention/daily
  limits, card retention choices (one to five whole percentages 80–97; defaults 80, 85,
  90, 95, 97), and priority labels use the content APIs. The card menu's retention
  submenu lists only the configured choices, lowest to highest, plus Inherit.
- Ahead is a mode on the current session, not a separate panel. Before an ahead block show
  a warning (configurable). After the queue empties, offer the ahead prompt only when
  enabled.
- **Plan staleness:** after a stale-triggering review, the Planner shows the reason with
  “Replan now” and “Continue with current plan”; never replans silently. The Planner also
  shows expected vs all-good forecast, feasibility/gap, capacity confidence, warnings,
  options, and day rows.
- **Plan window:** Start date and Days available stay in sync through the read-only
  `POST /v1/plans/window` preview; the form shows the resolved exam study day. Blackout
  days are an integer strictly fewer than days available.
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
  Statistics is a checkbox list of the same thirteen graphs, grouped by tab; the choice is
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
- **Overview:** selecting the Decks activity opens the primary sidebar and the `overview`
  panel together. The panel is collection-scoped by default and can be re-scoped to any
  deck by clicking it; it is laid out as a centered column sized
  just past the review calendar's natural width (not the full pane). The header row
  (OVERVIEW left, Study Now right) shares that centered column, aligning both edges with
  the summary border; the summary card below spans the column while its content keeps the
  Deck Summary's 420px layout (`All Decks` New/Learning/Review, Mature/Young,
  Learned/Unseen, Total with percentages, Done in/on); the study widget and heatmap widget
  share the column width. The study widget shows today's studied cards/time, seconds per
  card, cards per minute,
  estimated minutes remaining, the New/Learn/Reviews/Due/Total counters, and
  total/past-week study time. The heatmap widget renders the last 365 study days as a
  Sunday-first week grid (levels scaled to the year's maximum) with daily average, days
  learned, and longest/current streaks. Clicking a deck sets the shared overview
  scope: the summary title becomes the deck path and the counts, done estimate, study
  widget, heatmap, and Study Now all follow that deck's subtree. **Add**, beside Study
  Now, opens the Notes editor in the central workspace on a new note, preselecting the
  scoped deck. **← All Decks** returns to
  the collection and also clears the deck tree's row highlight, matching the Decks table
  header button. Neither widget changes scheduling state. A separate `deck-summary` panel
  type remains registered but is not bound to a deck click; the Overview is the deck
  companion.

## Events

`src/shell/events.ts` defines the event map. Current events:

- `resource.focused` — a panel focused a resource.
- `cards.changed` — card content changed; consumers invalidate caches.
- `note.saved` / `note.deleted` — the Notes panel created, edited, or deleted a note.
- `note.addRequested` — a panel (the Overview's **Add** button) asked for the Notes editor
  on a new note; the shell focuses the existing Notes panel or opens one, preselecting the
  requested deck. `note.add` carries the same request to an already-mounted editor.
- `pane.closeRequested` — the Notes editor's **Close** action; the shell removes that pane
  and returns to the pane shown before it, restoring it when opening another panel had
  replaced it.
- `session.started` — Start Session or the Review panel started or resumed a set.
- `session.ended` — a set ended, was paused, completed, or was abandoned.
- `review.submitted` — a rating was persisted; statistics and history refresh.
- `review.scopeRequested` — Study Now asked the Review panel to show a deck-scoped stream;
  the shell stores the scope and focuses Review. `review.requested` resets the scope to all
  decks.
- `library.changed` — an import or library refresh changed content; panels and the deck
  tree refresh.
- `decks.changed` — a deck was created or updated; the deck tree refreshes.
- `deck.selected` — a deck row was selected; the shell focuses or opens Notes. The editor
  does not filter by deck; Open… searches the whole library.
- `browse.selectionChanged` — the Browser's current selection, deduplicated to note IDs,
  for the Transfer panel's selection export scope.
- `overview.deckRequested` — a deck row was clicked; the shell sets the Overview
  scope to that deck and focuses or opens the Overview panel. A `null` deck id (the
  **Decks** table-header button or the Overview's **← All Decks** shortcut) asks for the
  whole-collection summary and clears the deck tree's row highlight.
- `deck.optionsRequested` — a deck's cog Options action asked the shell to focus or open
  its Deck Options panel.
- `transfer.deckRequested` — a deck's Import action asks the shell to focus or open
  Import / Export with that deck preselected.
- `transfer.exportRequested` — a pane asks the shell to open the Transfer panel at an
  export scope; `transfer.exportIntent` hands that scope to an already-open panel.
  Scopes come from the note editor, the Browser selection, a saved search, or a deck.
- `note.editRequested` — the Review card-actions menu asks the shell to open or focus the
  Notes panel on a note; `note.edit` carries the same request to an already-mounted Notes
  panel.
- `editor.detachRequested` — the browser's embedded card editor asks the shell to open its
  note in a Notes pane split beside the browser (ADR 0039).
- `cards.changed` — card-level state changed (authoring, flags, bury, suspension); the deck
  tree refreshes.
- `settings.changed` — Settings saved study settings or priority labels; the Review card
  menu reloads the priority labels and retention choices.
- `statistics.visibilityChanged` — Settings changed the visible-graph set; an open
  Graphics Statistics window reloads the preference.
- `session.queue.updated` — remaining counts or coverage changed.
- `review.ahead` — an ahead/filtered review was submitted; statistics and plan staleness
  consumers react.
- `plan.stale` — an active plan needs a user decision (replan or continue).
- `status.hint` — one-line contextual help for the status bar; `null` clears it. The
  shared `HelpButton` (`?`) emits it on hover or focus and opens the matching
  `docs/help/<topic>.md` page on click.

`session.queue.updated`, `review.ahead`, and `plan.stale` are declared when their features
land. Event payloads carry IDs; panels fetch through their services.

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
- Storage key: `fsrs-cards.workspace.layout.v1`; blocked storage is swallowed.

## Activity bar, sidebar, palette

- Activity bar: 44px icon rail with accessible labels, `aria-current`, and keyboard focus.
  It has Home, Browse, Decks, Review, Statistics, Graphics statistics, Note
  types, and Planner. Clicking an icon
  opens or switches the contextual sidebar to that area; clicking the already-active icon
  while the sidebar is open closes it. Selecting an activity also focuses or opens its
  dockview panel by replacing the active pane; the close click only hides the sidebar,
  except that it brings the activity's pane back if that pane had been replaced. A
  divider-separated circular **+** (**Add note**) sits below the activities and opens the
  Notes editor with a deck prefilled from the active pane's context: the Decks Overview
  supplies its selected deck (none for All Decks) and the Review pane supplies the deck of
  the card it is showing (none while no card is up). Any other pane, or no pane, shows a
  status-bar warning and does not open the editor. The context rules live in the shell;
  Review publishes its current card's deck through `shell/reviewCardScope.ts`. A
  divider-separated Note Editor shortcut below the activities always focuses or opens the
  Notes pane without changing the activity, and carries the same accent left border while
  the Notes pane is the active one.
- Central workspace: one panel per group, no tab strip (ADR 0038). Opening any panel
  replaces the active one; same-type panels are focused instead. A slim bar at the top
  right of the workspace splits the active pane vertically (side-by-side) or horizontally
  (stacked), detaches the active group into its own popout window (`public/popout.html`)
  for a second monitor, or closes the active pane. Starting a session focuses Review.
- Decks activity: the sidebar renders an Anki-style table (Decks | New | Learn | Due; no
  section heading, the `⋯` menu sits at the top right) under a **PINNED DECKS** section. The
  pins are explicit (the row cog's **Pin deck** / **Unpin deck**) and stored in pin order in
  this browser profile under `fsrs-cards.deck-pins.v1`; deleted decks are pruned on reload.
  The section starts collapsed and shows nothing but its title; with no pins it shows a hint
  pointing at the ⋯ menu. Clicking the title cycles collapsed → compact (the first three
  pins plus a `more…` row) → fully expanded → collapsed, and the last state is restored on
  reload. Pinned rows show the leaf name with the full `::` path as their tooltip, share the
  table's rolled-up counts and selection/Overview behavior, and unpin from their pin icon.
  The section is hidden while organize mode is active. Because the table's four columns do
  not fit a narrow sidebar, count columns are hidden by width in a fixed order — Learn
  below 320px, New below 275px, and Due below 230px — so only deck names survive at the
  220px minimum. A column switched on in the ⋯ menu but suppressed by width reads
  `On · hidden` there and is marked `(hidden)` in the cog's Column options.
  The table sits over
  the deck hierarchy from `listDecks` plus per-deck own counts from `GET /v1/decks/counts`.
  The **Decks** header is a button: it clears any selected row without changing the tree's
  open/collapsed state and scopes the Overview to the whole collection (it looks active
  while no deck is selected).
  Counts roll up through every descendant and are colored (New accent, Learn warning, Due
  success). Parent rows have a `+`/`−` disclosure button; leaves render a spacer. Deck
  labels are 120% size, first-level labels are bold, and indentation shows depth. The
  open/collapsed state persists per browser profile under
  `fsrs-cards.deck-tree.expanded.v1`, so activity switches and reloads keep the tree open;
  ids for deleted decks are pruned after a reload. Clicking
  a deck name selects it (dark row highlight; with one selected deck its first-level
  ancestor is highlighted too), remembers it for the Create Deck suggestion, and scopes
  the Overview panel to that deck. In organize mode, Shift+click extends the selection
  across the visible rows and Ctrl/Cmd+click toggles a row; the main window keeps whichever
  deck or All Decks summary was active before organizing. Outside organize mode, modifier
  clicks simply scope the Overview. Entering organize through the ⋯ → Organize deck menu
  clears the previous highlight(s) while leaving the Overview on its current deck or All
  Decks summary. Hovering any row
  marks the hovered row and its first-level deck with the same dark row treatment, so a
  deck without subdecks darkens on its own when hovered. The selected
  row's hover-revealed cog menu has Rename, Options, Export, Import, Delete, and Reset
  deck; Export opens the Transfer panel on the deck's JSON scope (exact or with subdecks),
  Import preselects the deck, and Options opens or focuses the deck's Deck Options panel. Rename
  uses an in-app dialog like Create Deck. The header ⋯ menu carries the New/Learn/Due column toggles
  (`deckColumns` in the layout) after New deck and Organize deck.
  Clicking scopes the Overview panel to that deck (counts rolled up through the subtree,
  maturity from review stability, and a Study Now action that scopes the sessionless
  review stream to the deck and focuses Review). Summary titles use breadcrumb paths with
  ` > `; paths
  deeper than four levels keep the first three levels and the leaf, as in
  `Country > Estate > County > … > Ward`. The section header's ⋯ menu has New deck first (a Create
  Deck dialog whose input suggests the selected deck's `path::` placeholder; Tab or
  ArrowLeft accepts it) and then an “Organize deck” toggle (off by default). Only organize
  mode makes rows draggable, shows insertion lines between rows and the “Top level” drop
  zone. Dragging a selected row moves the whole selected block (topmost selected decks, in
  visible order); drop onto a deck to nest the block, onto an insertion line to reorder it
  between siblings, or onto Top level to move it out; an Undo icon beside the Top level
  zone reverses the last move while organize mode is active. The mode is entered only from
  the ⋯ → Organize deck menu; entering or leaving it clears selection, and the Overview
  keeps its current deck or All Decks summary. Self/descendant moves are rejected, and the
  tree plus the Notes deck paths refresh via `decks.changed`. Opening Decks does not open a
  dockview panel.
- Deck Options panel: opened from a deck's cog. The top bar selects the deck's preset
  (with a used-by count), saves it, and offers Add/Clone/Rename/Remove preset and Save to
  all subdecks. Saving writes the shared preset, so every deck using it changes. The
  single-plane page currently edits daily limits, learning/relearning steps, desired
  retention (preset value plus a this-deck override), maximum interval, fuzzing, leech
  threshold/action, timers/auto advance, deck priority, and the five display-order
  values. Burying and audio stay laid out but inactive; Easy Days is deferred until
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
- Contextual sidebar: resizable from 220px to 600px (default 350px; the secondary sidebar
  keeps a 200px minimum), content follows the
  activity, mounted while hidden so its state survives a toggle; Reset layout is an icon
  pinned to the bottom of the fixed activity bar (the command palette also offers it). Drag
  the separator on the right edge, or focus it and use Arrow/Home/End. The
  width is persisted in the layout and restored on reload. The active activity icon is
  highlighted only while the sidebar is open. The deck table's count columns hide as the
  width drops (see the Decks activity above).
- Header controls: Commands is on the left; the right-side icon group has two disabled
  placeholders (notifications/help), **Previous pane** and **Next pane** arrows, the
  primary-sidebar toggle, and the secondary-sidebar toggle. Both sidebar toggles expose
  `aria-pressed`; the pane arrows disable at the ends of the navigation history.
  The history holds up to 40 panel instances. Opening a panel still replaces the active
  pane, but the replaced instance stays in the history, so Back/Forward can restore it
  (in the closed pane's group, leaving other split groups alone); every focus change
  appends an entry and drops the forward branch. The editor's Close uses the same history
  to return to the previous pane.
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
  provider round trips) over five read-only tools — `search_cards` (Anki-style browser
  search; 1–50 results, 20 default), `get_note`, `list_decks`, `list_note_types`, and
  `list_tags` — executed through the shared API client under the user's own token. Each
  result is capped at 16 KB (4,000 characters per note field) and treated as untrusted
  data; a failed lookup is returned to the model as a tool error instead of aborting the
  turn. The reply carries a collapsible **Library lookups** receipt listing what was read.
  No review log, statistic, plan, setting, preset, or write endpoint is exposed. With the
  scope off, no tools are advertised. Provider keys and chat text never reach the FSRS
  backend; only read requests reach the local API, under the user's own token. The desktop
  CSP permits the three provider hosts in `connect-src`.
- Command palette: `Ctrl/Cmd+K`, grouped commands (Panels, Workspace), ranked filtering,
  Enter runs the first match, Escape closes.
- Status bar: library identity, active panel, readiness.
- A classic menu bar (File/Edit/View/Help) is intentionally deferred until real
  commands exist. Global actions currently live in the header button, the command
  palette, and the sidebar.

## Design tokens

`src/styles/tokens.css` is authoritative. Dark is the primary theme; a light override is
provided via `[data-theme="light"]`. Components use CSS Modules and only `var(--token)`.
Production UI must not hard-code hex colors. Dockview is themed by mapping its variables
to the tokens in `src/styles/dockview-theme.css`.

## Platform adapters

`src/platform/` exposes `PlatformAdapter` (`resolveBackend`, `restartBackend`,
`revealPath`, `canLogin`, `getSessionToken`, `setSessionToken`, `canRestoreBackups`,
`restoreBackup`, `openExternal`, `notify`).
`createPlatformAdapter` chooses the browser or Tauri implementation; dynamic Tauri imports
stay inside `src/platform/tauri.ts`. Panels never import Tauri APIs. Adding a desktop
capability requires a plugin, Rust initialization, a capability entry, and an adapter
method.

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

## Import and backups in the UI

The Transfer panel has an **Import | Export** segmented control. The Export tab's JSON block
selects a scope — whole collection, exact deck, deck + subdecks, Browser search, Browser
selection, saved search, or a pasted note GUID list — and writes the scoped Library JSON v2.
The CSV block selects a source (search, Browser selection, saved search, note list), a note type,
a delimiter, and a **Full** or **Simple** format: Full is the note-per-row format with GUID,
revision, hash, type, deck, tags, priority, retention, and fields (it round-trips through Import
under Update); Simple is field columns with raw values only, for another SRS. The Notes editor's
top bar and the Browser selection bar each offer a JSON / CSV (full) / CSV (simple) export menu
for the current note or selection. A deck row's **Export** opens this panel on the JSON deck scope.
The Import tab reads
CSV/TSV, Notes JSON, or Library JSON
and shows the file preview, Import options (note type, deck, Existing notes Update/Ignore/
Duplicate, Match scope, tag-all/tag-updated, default priority/retention), and, for CSV, a
positional Field mapping card (all fields plus GUID/Tags/Priority/Retention columns). Header
text is a label only; the request sends 0-based column indices. Library JSON swaps the note-type
and deck pickers for a Restore/Merge mode. A successful import emits `library.changed`, shows
the added/updated/unchanged/ignored/skipped counts with collapsible errors and warnings, and
offers "Review these cards" (`review.requested`); the shell focuses or adds Review.
`transfer.deckRequested` switches to Import and preselects the deck. Imported cards are NEW
unless a Library JSON restore carried explicit scheduling state.

Settings includes a "Data & backups" section backed by `/v1/maintenance/backups`: it lists
snapshots (reason, time, size, schema), creates a manual snapshot, reveals the backups
folder, and performs a two-step restore. Restore is only offered when
`platform.canRestoreBackups`; it creates a pre-restore snapshot through the API, invokes the
Rust restore command, and reloads the app on success (or shows a reload action after a
post-stop failure).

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
  and `createBackup`.
- The Vite dev server proxies `/api/*` to `127.0.0.1:8000`, stripping the prefix.
- A packaged build has no proxy: the client receives the sidecar's dynamic loopback URL
  and the per-launch bearer token from the platform adapter.

## Testing

- Vitest: layout schema/migration, registry, event bus, pure command logic, backend config,
  session storage, auth token precedence, CSV headers, and client token/backup plumbing.
- Playwright: the main suite runs the local-mode workbench, including an import→review flow
  (sample/file input, Notes refresh, imported card rated), Settings backup list/create,
  pane replacement/split/close, detaching a group into a popout window, the Browse card
  browser (search, filters, selection, columns, saved searches), and its embedded editor
  (row load, full table width, collapse, dock right with the stacked preview, detach into
  a Notes split). `pnpm workbench:e2e:auth` starts
  a bearer-mode API with a temporary migrated database and verifies register, session
  persistence, sign-out, and login.
- Tauri is verified with `cargo check`, `cargo test`, `pnpm desktop:smoke`, and an installed
  build; WebView2 cannot be driven by Playwright.
