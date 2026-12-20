---
title: "Frontend Workbench"
summary: "Hub for the workbench architecture: regions, panel catalog, design tokens, and testing, with links to panel, session, shell, and platform details."
status: "Active"
date: "2026-12-05"
---

# Frontend Workbench

- **Status:** Architecture hub for the implemented workbench. Panel, session, shell, and
  platform details live in the linked documents below. Current slice and refinement state
  lives in `docs/tasks/slice-roadmap.md`.
- **Date:** 2026-12-05

Panel, session, shell, and platform details live in
[panel contracts](workbench-panels.md), [sessions](workbench-session.md),
[shell](workbench-shell.md), and [platform](workbench-platform.md).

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
the primary-sidebar and secondary-sidebar toggles; Commands sits on the left. The
Dockview area sits directly under the header; splitting, detaching, and closing panes are
Commands palette actions under Workspace (ADR 0267).

Users may move panels anywhere Dockview supports; the regions are defaults only.

**Quick Find** (Ctrl/Cmd+F, ADR 0248, ADR 0252) is a shell-owned modal floating window
rather than a panel: it searches and previews cards, then selects one or many IDs and hands
them to the Review pane as a guest batch without replacing the live queue. A preflight
resolves eligibility, skip reasons, and the mode before the handoff. Preview uses the
read-only card-content endpoint, so suspended and buried cards remain readable while their
review is blocked. It is ignored in Browse, which keeps Ctrl+F for its own search.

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
| Review | queue, reveal, ratings with interval previews, skip, pause/end, history, MC shuffle, ahead prompt, card-actions menu, card info, per-card stats sidebar | implemented |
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

Panel registration, config, and per-panel contracts are in
[Workbench panel contracts](workbench-panels.md).

## Inline selection formatting

Selecting and right-clicking rendered text inside an editable `CardMarkdown` — Review
fields on either side (template segments, cloze answers/hints, note groups and hints,
and the fallback question/answer) and the Documents preview body — opens a right-click
`ContextMenu` with a composed header (`noteTypes/SelectionFormatMenu`) holding **B**,
*I*, <u>U</u>, ~~S~~, superscript (`x²`), subscript (`x₂`) toggles, five highlight
swatches (red/pink, orange, yellow, green, blue), and a six-column grid of 18 study
symbols (`↑ ↓ → ← ± × ÷ ≈ ≠ ≤ ≥ ° µ Δ α β ✓ ✗`) below the highlights (ADR 0271).
Selecting text alone opens no popup. The toolbar is driven by a
selection-to-Markdown-source mapping (ADR 0265): editable renders annotate
source-faithful text nodes with offsets, and the selected range is wrapped or unwrapped
in the sanitized inline HTML subset (`<b>`, `<i>`, `<u>`, `<s>`, `<sup>`, `<sub>`,
`<mark class="hl-…">`) plus exact Markdown emphasis delimiters. Cloze text maps back
into its `{{cN::…}}` slot only for verbatim content runs; the generated `[…]`
placeholder and selections crossing a cloze marker stay hidden. Clicking a symbol
replaces the selected source range with that Unicode character (rejecting tag-crossing
ranges, keeping any wrapper around the selection) before the same save path runs.
In Review the composed header sits above Make quick note, Pronounce, and Copy; in the
Documents preview it is the menu's only content. Both selection menus use a wider
(240px) `ContextMenu` to fit the six style toggles and symbol grid. There is no
`contentEditable`: selections that cross blocks, links, code, math, media, or inputs
keep the menu hidden, and partial overlaps or duplicate nesting are no-ops. Saving uses
the existing note (fields only) or document (body only) update and re-renders the
surface in place; Review reveal state, timer, and session are untouched. The Notes and
Document editor toolbars also offer Superscript/Subscript toggles next to B/I/U/S.
A plain primary click on rendered text in Review, a trail peek, or the Documents preview
places a visible caret marker only (ADR 0272). Right-clicking that bare caret opens a
symbols-only palette anchored below it; choosing a symbol inserts it at the mapped raw
source offset, saves through the same note/document update, and clears the caret.
While the caret is active, printable keys (including Space, with modifiers aside)
type at the caret; `Backspace`/`Delete` remove one adjacent rendered character
through annotated text nodes (crossing inline wrappers; unannotated, ignored, or
tag boundaries are no-ops); `Ctrl/Cmd+Backspace`/`Delete` remove the adjacent word;
and `Escape` deactivates the caret (closing an open palette too). All inline edits
— caret typing/deletion/word deletion, symbol insertion, and right-click
formatting/replacement — update an optimistic draft immediately, coalesce saves
through the same note/document update path (latest value, rollback with existing
error UI on failure), and share in-memory per-card/document undo/redo:
`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, `Ctrl/Cmd+Y` while the caret is active (ADRs
0273, 0274). Keys are consumed before Review shortcuts so typing letters or Space
never edits, reveals, grades, or opens another tool; history is not persisted
across reloads. Clicks on links, media, code, math, inputs, entity/escape output,
template literals, ambiguous field copies, or cloze placeholders place no caret,
and formatting buttons appear only for a text selection. Editing over a selection,
IME/paste, Enter/multiline, and draft/Save-Cancel remain deferred.

## Shared Markdown field editor

`noteEditor/MarkdownFieldEditor` is the raw-Markdown CodeMirror field used by both the
Notes editor and the Documents editor. It installs CodeMirror `history()` and keymaps
(including explicit Ctrl/Cmd+Shift+Z redo) and exposes transaction helpers
(`replaceRange`, `undo`, `redo`, `getValue`, `onHistoryChange`). External value syncs
are excluded from history, so only user edits and command transactions are undoable.
The Documents panel applies every toolbar, paste, and media-insert edit through
`replaceRange`; the Notes editor keeps its separate multi-field `FieldHistory` stack
(ADR 0270). Both editors share paste conversion (`pastedHtmlToMarkdown`,
`extractPastedDiagrams`, `normalizePastedDollarMath`) and the media library pickers.

## Design tokens

`src/styles/tokens.css` is authoritative. Default Dark is the `:root` fallback; 41 further
palettes override the same token names under `[data-theme="…"]`, including Default Light,
the vivid colored dark and light palettes, and the editor/Obsidian-inspired palettes listed
in Settings → Theme. The theme picker groups palettes and offers All/Dark/Light tone tabs
plus search. Components use CSS
Modules and only `var(--token)`. Production UI must not hard-code hex colors. Dockview is
themed by mapping its variables to the tokens in `src/styles/dockview-theme.css`.
`scripts/gen_themes.py` is the authoring helper used to derive a new palette's text,
status, and accent shades to AA from the theme's surfaces and brand hues; it is not part
of the build.

Editable Markdown fields (`MarkdownFieldEditor`) and the Documents preview
sheet ignore palette hues and render on neutral paper via the
`--document-paper-*` tokens, selected by the root's `data-theme-tone`
attribute (light: white sheet/black text; dark: black sheet/white text).
Elements marked `data-paper` remap their local surface, text, border, accent,
focus, and danger tokens to that neutral set; surrounding editor and panel
chrome (toolbars, buttons, tags, details) keeps the active color theme.

The card-state legend is a semantic token family: `--state-new` (blue),
`--state-learning` (yellow), `--state-review` (green), `--state-relearning` (orange), and
`--state-due` (light red, deliberately not the rose/pink some palettes use for danger).
Each palette tunes the hues for contrast; `tests/themeTokens.test.ts` guards the text
pairs.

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
