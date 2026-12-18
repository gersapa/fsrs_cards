---
title: "Workbench Shell"
summary: "Desktop profiles, events, layout persistence, activity bar, sidebar, command palette, and Fast Add."
status: "Active"
date: "2026-12-05"
---

# Workbench Shell

- **Status:** Shell behavior shared by the browser, hosted, and desktop workbench.
- **Date:** 2026-12-05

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
  `fsrs-cards.note-editor.preview-window.geometry.v1`; Quick Find keeps its remembered size
  and results/preview split under profile-level keys; other floating windows keep their
  device-level size-only keys. The first migrated `Default` profile receives the old
  unscoped values once; a new profile never inherits another person's assistant keys,
  conversations, or saved searches. A source-usage test allows raw `localStorage` only in
  device-level modules and the storage seam. Hosted/browser mode scopes keys by account
  and seals them on sign-out with a server-derived per-account key (ADR 0211); local
  desktop profiles remain unscoped.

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
- `deck.optionsWindowRequested` — the Deck tab's **Options** item in Review or the
  Notes/Browse editor asks the shell to float this card's Deck Options over the owning
  pane (`{ deckId, panelId }`, with `panelId` falling back to the active pane when null).
  Review pauses its repetition and restarts it on close; the editor has no repetition to
  pause.
- `review.repetitionRestartRequested` — the shell asks one Review pane to restart its
  current repetition after the floating Deck Options window closed (`{ panelId }`).
- `review.quickFindOpened` — the shell opened Quick Find over a Review pane
  (`{ panelId }`); that pane freezes its card clock and auto-advance.
- `review.quickFindClosed` — Quick Find closed (`{ panelId }`); the pane restores its
  clock and timers without moving the card or the peek index, unless a guest batch is
  starting or active.
- `review.guestBatchRequested` — Quick Find confirmed a selection and asked one Review
  pane to run a guest batch (`{ panelId, cardIds, mode, label? }`). It carries IDs and mode
  only; the pane loads the mode's server queue itself.
- `review.guestBatchEnded` — a guest batch finished or was exited (`{ panelId }`); the
  pane has cleared the guest layer and restored its live card, clock, queue, and scroll.
- `review.presentationRequested` — a command-palette command asks one Review pane to switch
  to Focus, Theater, or normal (`{ panelId, mode }`). The mode is session-only UI state,
  remembered per Review pane so it survives a child pane replacing it (ADR 0239); it is
  not written to the layout.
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
  session-only; toggling a mode never writes the layout (ADR 0200, ADR 0239). The mode is
  remembered per Review pane in memory so a child pane (Notes editor, Browse, …) that
  replaces Review returns to it; an inactive pane renders normally. The Theater appearance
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
- Start/resume chord: Ctrl/Cmd+L from any pane focuses Review when a card is
  already on screen (returning from a past card in the trail to the live card),
  resumes an active session, and otherwise starts the last
  Overview scope (a query as a Standard ad-hoc review, a deck/All decks as the
  sessionless stream). It never pauses a set and never resumes a paused one. The
  command palette offers **Start or resume review** because a browser reserves
  Ctrl/Cmd+L for its address bar; the desktop webview delivers the chord.
- Central workspace: one panel per group, no tab strip (ADR 0038). Opening any panel
  replaces the active one; same-type panels are focused instead. A slim bar at the top
  right of the workspace splits the active pane vertically (side-by-side) or horizontally
  (stacked), detaches the active group into its own popout window (`public/popout.html`)
  for a second monitor, or closes the active pane. Starting a session focuses Review.
- Quick Find: Ctrl/Cmd+F opens a modal floating window from any pane and focuses it when
  already open (ADR 0248, ADR 0252). It searches with the Quick Search path and previews any
  existing card read-only through the card-content endpoint. It is a selector and handoff
  surface, not a grader: the reviewer selects one or many cards, confirms a mode in the
  preflight, and `review.guestBatchRequested` hands the IDs and mode to the target Review
  pane, which runs the guest batch. A single card resolves Standard → Forced → Cram; a
  batch picks a mode explicitly. Suspended and buried cards stay previewable and can be
  included through Unsuspend/Unbury. The results/preview divider is draggable (arrow keys
  when focused, double-click resets), and both the divider share and the window size are
  stored per profile through `shell/quickFind/quickFindPreferences.ts`. It is ignored inside
  a modal dialog and in Browse, which keeps Ctrl+F for its search box, and it is installed
  in each popout window. The window is portaled into the active pane's owning document; the
  opener element is restored on close, falling back to that document's Review pane. The
  overlay is shell-owned (`shell/quickFind/`) and never imports a panel.
  `review.quickFindOpened`/`Closed` freeze and restore the card clock; a guest batch keeps
  the clock frozen until `review.guestBatchEnded`.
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
  `duration_ms`, shows the optional on-screen timer, and runs auto advance. The
  question timer reveals the answer and the answer timer rates the card after the
  configured action; **Show Reminder** displays a reminder instead and never reveals or
  rates, and a multiple-choice recognition card never reveals itself on a timer. The FSRS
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
  Review card, restoring the pane when opening the editor replaced it, even when the
  editor lived in a detached window.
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
  unbubbled GFM Markdown (headings, lists, tables, code, links, images) through
  `AssistantMarkdown`/`react-markdown`, with a Copy action (thumbs-down, read-aloud, and
  share are placeholders); raw HTML is not injected. Markdown images render inline only
  for absolute `https:` URLs as lazy, no-referrer pictures wrapped in a link to the full
  image; a non-https or failed image falls back to its alt text link (ADR 0266). The pill
  composer has a `+` menu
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
  V4.1 Flash only, ADR 0263). DeepSeek is Flash-only and V4 Pro is not offered; a stored
  `deepseek-v4-pro` model falls back to Flash.
  Assistant settings choose the provider's default model, and a compact **Model** picker
  above the composer overrides it for the active conversation; the choice is stored on
  that conversation and falls back to the provider default when it belongs to a different
  provider.
  Assistant settings also step the panel's own text size between 80% and 140% in 10%
  increments, persisted under `fsrs-cards.assistant.font-size.v1` and applied through a
  local CSS variable, so it scales only the assistant panel and not application zoom.
  Every provider can search the web on the model's own initiative or when asked (ADRs 0044
  and 0263).
  Anthropic calls use `@anthropic-ai/sdk` (base URL pinned to `https://api.anthropic.com`,
  `dangerouslyAllowBrowser`) and always declare the server-side `web_search_20250305`
  tool alongside the read-only library functions while that consent is on. OpenAI
  (`https://api.openai.com/v1/responses`) and DeepSeek
  (`https://api.deepseek.com/responses`) share a Responses transport that always declares
  its web tools plus the library functions when consented: OpenAI declares
  `{"type": "web_search"}`, while DeepSeek Flash declares `{"type": "deepseek_web_search"}`
  and `{"type": "deepseek_read_url"}` (ADR 0263). DeepSeek sends
  `reasoning: {effort: "none"}` for plain chats and `{effort: "low"}` when library consent
  adds client function tools, because DeepSeek rejects client tools with
  `deepseek_web_search` unless thinking mode is on (ADR 0264). Search runs provider-side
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
  Add)**, and `Ctrl/Cmd+Alt+N` open the dialog from any pane, preview, or dialog. The
  chord is app-scoped and avoids Ctrl/Cmd+A select-all, Ctrl/Cmd+Shift+A (browser tab
  search or add-ons), Ctrl/Cmd+N, and Ctrl/Cmd+Shift+N. It ignores auto-repeat, IME
  composition, and `AltGraph`, so a layout's Ctrl+Alt character is never stolen. Fast Add
  stacks above another modal with its own top-layer z-index and inert background; Escape
  closes only the topmost overlay, and the dialog underneath stays open. The shortcut
  installer runs in the main window and in every detached window, and the dialog portals
  into the pressed window's body.
- **Selection capture.** `selectionCapture.ts` reads a selection only inside one Review
  card side (`[data-card-side]`) or one assistant reply body
  (`data-quick-note-selection`); inputs, links, buttons, media, dialogs, and menus keep
  native behavior. `Ctrl/Cmd+Alt+N` carries that text into the front field when the
  question is empty. An existing draft is never replaced: a **Selection ready** chip
  offers **Insert** or **Dismiss**, and an applied selection shows **From selection** with
  **Clear** until the field is edited. Text is normalized to clean prose and capped at
  2,000 characters at a word boundary. Review and the assistant offer **Make quick note**
  and **Copy** from their **Selection** right-click menus; Review keeps **Pronounce** when
  pronunciation is enabled. `fastAdd.openRequested` carries the text, deck id, and owning
  panel id, so a detached Review pane opens its own dialog. Nothing is written to the
  system clipboard (ADR 0258).
- **Freeze and refresh.** While the overlay is open, every Review pane holds its card
  clock and auto-advance through `review.overlayOpened` / `overlayClosed`. The shell wraps
  the event bus for the dialog and buffers `note.saved`, `cards.changed`, and
  `media.changed` until it closes; the released `cards.changed` carries
  `{ source: "capture" }`, which Review ignores so the visible card keeps its side, typed
  answer, selection, and scroll. Browse and other consumers refresh once after close, and
  Review refreshes on the next grade.
- **Fields.** Auto-growing textareas (one line tall until the text wraps), a native
  deck selector labelled with the full `Parent::Child` path, and a comma-separated tags
  input. No preview, importance, or retention controls.
- **Paste bridge.** `src/media/pastedHtml.ts` converts clipboard HTML into field
  Markdown when it carries meaningful formatting: headings, emphasis, lists, links,
  blockquotes, inline and fenced code, simple tables, and the safe inline tags `<u>`,
  `<mark>`, `<sub>`, and `<sup>`. KaTeX/MathJax TeX annotations become `\(...\)` or
  `\[...\]`; remote images keep the existing https-only rule. Unformatted fragments
  return null so plain paste and the capture shortcuts keep native behavior.
  `src/media/pastedMath.ts` normalizes clearly-math `$...$` to `\(...\)`. The same
  bridge runs in the note editor.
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
- **Images.** The question and answer textareas accept PNG, JPEG, WebP, and SVG images
  pasted from the clipboard or dropped onto the field, up to 10 MB each (ADR 0107). When
  the clipboard carries `text/html` with an inline SVG or a `data:` image instead of a
  file (a diagram copied from a rendered explanation), the paste bridge normalizes it
  into an SVG file, strips active markup, and uploads it (ADR 0240). A fragment that
  instead carries remote `https:` pictures keeps them in place as
  `![alt](https://example.com/image.png)` Markdown image references (ADR 0058). Each file uploads
  through `POST /v1/media` and inserts `![name](media:<uuid>)` at the captured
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
- **Full editor handoff.** The footer **Open in editor** chip (next to the type chip,
  click-only and skipped by Tab) applies the capture shortcuts and hands the fields,
  type, deck, and tags to the notes editor. The draft lives in
  `src/shell/noteEditorComposeSeed.ts` under a one-shot token for 15 s; the
  `note.addRequested` / `note.add` payload and the Notes panel config carry only the
  token, never the content. Quick Add closes and clears its in-memory draft; an
  already-open Notes pane switches to a new note with the seed, while a cold pane
  applies it on mount.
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
