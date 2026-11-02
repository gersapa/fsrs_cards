# Frontend Workbench

- **Status:** All v1 panels plus the hosted auth gate, import polish, and desktop backup UI
  are implemented: Notes, Browse, Start Session, Review, Weighted Review, Session
  History, Statistics, Settings (including Data & backups), Planner, Import / Export (file
  inputs, sample, header pickers), login/register, and sign-out.
- **Date:** 2026-11-01

## Regions

```text
┌──────────────────────────────────────────────────────────────┐
│ header: brand · library · Commands (Ctrl/Cmd+K) · icons      │
├───┬───────────────┬──────────────────────────────────────────┤
│ A │ contextual    │  Dockview: one pane per group; split     │
│ c │ sidebar       │  and popout groups, no tab strip         │
│ t │ 350px         │                                          │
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
| Settings | study days, presets, daily limits, priority labels, randomization defaults | implemented |
| Import / Export | native JSON export/import, CSV/TSV export and mapped import, reports | implemented |
| Weighted Review Start | target count, deck weights/profile, ordering/randomization, allocation report | implemented |
| Deck Summary | per-deck counts, maturity, learned/unseen, done estimate, Study Now | implemented |
| Deck Options | preset selection and management, daily limits, steps, retention, FSRS parameters, optimization, leeches/suspension, timers/auto advance, display-order defaults, deck priority | implemented (burying, audio, and easy days remain inactive) |

## Panel contracts

- `PANEL_REGISTRY` maps every panel type to a title, default config, and component.
- `createPanelInstance` returns a typed instance with a stable ID; multiple instances of a
  type are first-class.
- Activities: Home, Library, Browse, Decks, Note types, Review, Statistics, Planner. The
  Note types activity opens the `note-types` panel: a filterable note-type list with a
  ☰ menu holding New…/Rename…/Delete beside Fields/Templates/Options tabs (the selected
  type's kind/note-count summary sits at the tab bar's right in the theme's blue), sharing
  `src/noteTypes/` editors with the Notes panel dialogs. The Browse activity opens the
  `browse` panel.
- **Browse:** a card-level table over `GET /v1/browser/cards` (ADR 0036). The search box
  accepts the Anki-style subset parsed by `modules/content/search.py`: bare terms,
  `deck:`, `note:`, `tag:`, `field:`, `is:`, `flag:`, `added:`, `edited:`, `rated:`,
  `due:`, `prop:` comparisons, `-` negation, `or`, parentheses, and `*`/`_` wildcards.
  The left filter sidebar mirrors the grammar with Today, Flags, Card State, Decks, Note
  Types, and Tags sections plus browser-local saved searches, separated by hairlines.
  Decks and Tags render as collapsible trees: paths and tags split on `::` indent one
  level per segment, each parent row toggles its children, deck rows use segment names,
  and tag rows show subtree note counts. Clicking a parent `deck:`/`tag:` filter includes
  its descendants. Clicking a filter replaces
  the query, Ctrl-click appends AND, Shift-click appends a parenthesized OR, and
  Alt-click appends the negation, and the sidebar's Filter box narrows the lists. Rows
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
  the preview swap, and the host controls **Editor**, **Dock right/bottom**, and
  **Hide** on the right. The browser editor's formatting tools collapse to a rounded grab
  bar above the first field and slide open on hover or keyboard focus; preview face titles
  and field titles render slightly smaller here. The bottom pager (Previous/Next) only
  appears when the library exceeds the 100-row page. Visible columns, saved searches, and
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
  generated); the right pane holds the fields,
  multiple-choice options, tags, and actions. A three-row toolbar above the fields carries
  Fields…/Cards…/Type settings/Preview plus style, paragraph, and insert groups; plain-text
  insertions (lists, indent/outdent, rule, ™, Cloze) work and rich-text/media/math actions
  are shown disabled (ADR 0035). The preview stacks “Front of the Card” and “Back of the
  Card” split 30/70 by default with a draggable, profile-persisted divider and keyboard
  adjustment, no note-type kicker, and an “Empty” flag on the title row of an empty side
  instead of placeholder text. The top bar orders Note type, Card type (a compact card
  selector that drives the preview), Deck | the pane-layout icon; ⋯ menus beside those
  three controls open Fields…, Card types…, and a New deck window.
  The Preview button opens a window that reproduces the review card face (question,
  options, Show answer, answer, and the four response buttons) with card tabs and Close.
  Open note…, New note, Preview, Save, Cancel (and Delete note) are a right-aligned row
  pinned to the bottom of the editor, with a ⋯ menu and read-only
  `Retention: … · Priority: …` status text at its left in the blue focus color (the menu
  sets both values); Open note… is a searchable window, and the old
  Draft/Saved pill is gone. There is no deck filter. **Open note…** is a
  searchable picker. The Type control is a button that opens the floating, resizable
  **Choose Note Type** window (filter, list, Choose / Manage… / Cancel). Choosing a
  different type while editing converts the note: fields map by name and the cards are
  rebuilt (ADR 0034). **Manage…** opens the **Note Types** window (note counts, Add… by cloning an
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

- **Start session:** choose scope (deck/subtree, tag, saved filter, selection), mode
  (`normal`/`weighted`/`filtered`), category order, priority-first/due-first, randomization
  mode/quota, and optional ahead. Show target/cap and coverage before starting.
- **Weighted review:** target count, per-deck weight rows (0–100, one decimal), saved
  profile selection or save, ordering/randomization settings, and the returned allocation
  (effective target, per-deck allocation/eligibility/shortfall, learning outside). The
  existing Review panel handles the queue.
- **Start Session:** shares one filter grammar with dynamic groups and filtered sessions.
  Choose normal or filtered mode; filtered sessions expose an include-new toggle. Normal
  sessions can allow ahead reviews and optionally start with ahead cards (horizon/target).
  Starting a session moves the central pane to Review.
- **Review:** after the queue empties on an ahead-enabled session, show a warning and a
  horizon/target form that appends ahead cards. Ahead/filtered review results show up in
  statistics and session history by kind.
- **Review:** multiple-choice cards are served through the presentation endpoint, show
  shuffled options with correctness hidden, record the selection, and reveal correctness
  before the learner self-rates. Other note types keep the reveal-then-rate flow.
- **Review layout:** the panel fills its dock area; the card stretches to the remaining
  width and height, and its answer controls are pinned to the card's bottom edge: **Show
  answer** (sized to its label, centered) closes the front and the four rating buttons
  close the back. The card applies its template's CSS (`content.css`, ADR 0040) inside a
  scope class so it cannot alter the workbench. With no active session the same card and
  bottom bar are shown empty, with
  a centered message and the centered **Start a session** button where Show answer sits.
  Space or Enter also reveals the answer from anywhere on the question
  side except text inputs, dialogs, and menus. Preview and card
  history live in a right side pane toggled by the
  `Stats` button next to Skip (`aria-pressed`, active styling); the pane defaults closed
  and the choice is remembered per browser profile. Closing it gives the card the full
  width. Below 800px the side pane stacks under the card.
- **Card actions:** a three-dot button sits in the card's bottom bar and opens a
  two-section popover — **Card** (flag, bury, reset, set due date, suspend, card info,
  previous card info, delete card) and **Note** (edit, mark, bury, suspend, create copy,
  delete note). Entries whose backend is not built yet stay laid out but disabled with a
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

## Events

`src/shell/events.ts` defines the event map. Current events:

- `resource.focused` — a panel focused a resource.
- `cards.changed` — card content changed; consumers invalidate caches.
- `note.saved` / `note.deleted` — the Notes panel created, edited, or deleted a note.
- `session.started` — Start Session or the Review panel created a session.
- `session.ended` — a session ended, was abandoned, or completed.
- `review.submitted` — a rating was persisted; statistics and history refresh.
- `library.changed` — an import or library refresh changed content; panels and the deck
  tree refresh.
- `decks.changed` — a deck was created or updated; the deck tree refreshes.
- `deck.selected` — a deck row was selected; the shell focuses or opens Notes. The editor
  does not filter by deck; Open note… searches the whole library.
- `deck.summaryRequested` — a deck row was double-clicked; the shell focuses or opens its
  Deck Summary panel.
- `deck.optionsRequested` — a deck's cog Options action asked the shell to focus or open
  its Deck Options panel.
- `transfer.deckRequested` — a deck's Import action asks the shell to focus or open
  Import / Export with that deck preselected.
- `note.editRequested` — the Review card-actions menu asks the shell to open or focus the
  Notes panel on a note; `note.edit` carries the same request to an already-mounted Notes
  panel.
- `editor.detachRequested` — the browser's embedded card editor asks the shell to open its
  note in a Notes pane split beside the browser (ADR 0039).
- `cards.changed` — card-level state changed (authoring, flags, bury, suspension); the deck
  tree refreshes.
- `settings.changed` — Settings saved study settings or priority labels; the Review card
  menu reloads the priority labels and retention choices.
- `session.queue.updated` — remaining counts or coverage changed.
- `review.ahead` — an ahead/filtered review was submitted; statistics and plan staleness
  consumers react.
- `plan.stale` — an active plan needs a user decision (replan or continue).

`session.queue.updated`, `review.ahead`, and `plan.stale` are declared when their features
land. Event payloads carry IDs; panels fetch through their services.

## Layout persistence

- Strict Zod schema at `src/shell/layout/schema.ts`, version 8.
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
  secondary sidebar keeps its 200px minimum). Adding a new activity
  or panel type is backward compatible, so the Browse activity and panel needed no
  version bump.
  A schema change requires a migration and a stored-fixture test.
- Saves are debounced 250 ms on layout changes, immediate on discrete actions, flushed on
  `beforeunload`, and never persist an empty layout.
- Storage key: `fsrs-cards.workspace.layout.v1`; blocked storage is swallowed.

## Activity bar, sidebar, palette

- Activity bar: 44px icon rail with accessible labels, `aria-current`, and keyboard focus.
  It has Home, Library, Browse, Decks, Review, Statistics, and Planner. Clicking an icon
  opens or switches the contextual sidebar to that area; clicking the already-active icon
  while the sidebar is open closes it. Selecting an activity also focuses or opens its
  dockview panel by replacing the active pane; the close click only hides the sidebar,
  except that it brings the activity's pane back if that pane had been replaced. A
  divider-separated Notes shortcut below the activities always focuses or opens the Notes
  pane without changing the activity.
- Central workspace: one panel per group, no tab strip (ADR 0038). Opening any panel
  replaces the active one; same-type panels are focused instead. A slim bar at the top
  right of the workspace splits the active pane vertically (side-by-side) or horizontally
  (stacked), detaches the active group into its own popout window (`public/popout.html`)
  for a second monitor, or closes the active pane. Starting a session focuses Review.
- Decks activity: the sidebar renders an Anki-style table (Decks | New | Learn | Due; no
  section heading, the `⋯` menu sits at the top right) over
  the deck hierarchy from `listDecks` plus per-deck own counts from `GET /v1/decks/counts`.
  Counts roll up through every descendant and are colored (New accent, Learn warning, Due
  success). Parent rows have a `+`/`−` disclosure button; leaves render a spacer. Deck
  labels are 120% size, first-level labels are bold, and indentation shows depth. Clicking
  a deck name highlights it (dark row highlight, first-level ancestor highlighted) and
  remembers it for the Create Deck suggestion; it does not open a panel. Hovering any row
  marks the hovered row and its first-level deck with the same dark row treatment, so a
  deck without subdecks darkens on its own when hovered. The selected
  row's hover-revealed cog menu has Rename, Options, Export, Import, Delete, and Reset
  deck; Options opens or focuses the deck's Deck Options panel. Rename uses an in-app
  dialog like Create Deck. The header ⋯ menu carries the New/Learn/Due column toggles
  (`deckColumns` in the layout) after New deck and Organize deck.
  Double-clicking opens or focuses the Deck Summary panel (counts rolled up through the
  subtree, maturity from review stability, and a Study Now action that starts a normal
  session and focuses Review). The section header's ⋯ menu has New deck first (a Create
  Deck dialog whose input suggests the selected deck's `path::` placeholder; Tab or
  ArrowLeft accepts it) and then an “Organize deck” toggle (off by default). Only organize
  mode makes rows draggable, shows insertion lines between rows and the “Top level” drop
  zone. Drop onto a deck to nest it, onto an insertion line to reorder it between
  siblings, or onto Top level to move it out; self/descendant moves are rejected, and the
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
  automatic), requires at least 400 reviews for the preset, and recommends 1,000; it
  replaces the preset parameters for future reviews and never reschedules cards.
- Contextual sidebar: resizable from 350px to 600px (default 350px; the secondary sidebar
  keeps a 200px minimum), content follows the
  activity, mounted while hidden so its state survives a toggle; Reset layout is an icon
  pinned to the bottom of the fixed activity bar (the command palette also offers it). Drag
  the separator on the right edge, or focus it and use Arrow/Home/End. The
  width is persisted in the layout and restored on reload. The active activity icon is
  highlighted only while the sidebar is open.
- Header controls: Commands is on the left; the right-side icon group has two disabled
  placeholders (notifications/help), the primary-sidebar toggle, and the secondary-sidebar
  toggle. Both toggles expose `aria-pressed`.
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
  `fsrs-cards.assistant.api-key.<provider>.v1` and the active provider under
  `fsrs-cards.assistant.provider.v1`; only `****` plus the last four characters are shown.
  Assistant settings also step the panel's own text size between 80% and 140% in 10%
  increments, persisted under `fsrs-cards.assistant.font-size.v1` and applied through a
  local CSS variable, so it scales only the assistant panel and not application zoom.
  Anthropic calls use `@anthropic-ai/sdk` with `dangerouslyAllowBrowser`; OpenAI and
  DeepSeek use their OpenAI-compatible `/chat/completions` endpoints with a bearer key.
  Keys and conversation content never reach the FSRS backend. The desktop CSP permits the
  three provider hosts in `connect-src`.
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

The Transfer panel reads CSV/TSV or JSON files into its existing import flow, offers a
tracked sample CSV, and derives field/tag/priority pickers from the parsed header row. A
successful import emits `library.changed`, which the Notes panel uses to refresh, and shows a
"Review these cards" action that emits `review.requested`; the Workbench focuses or adds the
Review panel. Imported cards are NEW under the preset daily limit.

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
