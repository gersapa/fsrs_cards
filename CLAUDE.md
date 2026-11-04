# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this repository is

`fsrs_cards` is a local-first, card-only spaced-repetition application. It keeps Anki's
note/card separation, uses `fsrs-core` as the authoritative FSRS-6 memory scheduler, and
uses `exam_revision` to plan reviews toward a fixed date. The desktop UI is a VS Code-like
React workbench shared with a future webapp; the backend is a FastAPI modular monolith
over a portable SQLite library file.

This is a fresh repository. Do not import or copy code from the sibling `learning-app`;
reuse its proven patterns only.

Current state: **v1 slices (0–9), desktop packaging (10), hosted identity (11), library
safety (12), review stream (13), note-type integrity and field-based Multiple Choice (14),
sets/reconciled sessions (15), the Anki-style importer (16), note identity/versioning
foundations (17), the export layer (18), and scoped export levels (19) complete**. The local-first application
and its hosted mode exist:
SQLite/PostgreSQL storage, migrations `0001`–`0022`, fsrs-core adapter, content authoring,
composable review sets (scope × weights × ahead × target) with daily accounting, the
original textual statistics and the
separate read-only Graphics Statistics window, multiple-choice presentations,
Settings, exam planning/versions/staleness, CSV/TSV, Notes JSON, and Library JSON import
(preview, positional mapping, stable note GUIDs, Update/Ignore/Duplicate) with a sample and
post-import review flow, Library JSON v2 and one-row-per-note CSV export at the whole-collection,
deck (exact or subdecks), Browser search/selection, saved-search, or note-GUID scope, with full
and content-only simple CSV formats, email/password registration, expiring bearer tokens,
automatic and manual SQLite backups with in-app restore, CORS/logging, a Docker Compose
deployment, and an unsigned Windows NSIS installer that launches a bundled PyInstaller
backend. Notes carry a permanent GUID (UUID v7 for new notes), a canonical SHA-256
`content_hash`, and a master `revision` that increments only for master-content changes; this is
the foundation for the future master/student synchronization model in
`docs/architecture/synchronization.md` (ADR 0053). ADRs 0001–0055 record the settled decisions.
`docs/tasks/slice-roadmap.md` is the handoff document; read it before starting work.

Post-slice refinements (2026-11-01): the Planner window uses a read-only start/days
preview with strict blackout bounds; the workbench has a sidebar-only Decks activity with
`Parent::Child` deck paths, click-collapsible trees, and organize-mode drag (nest, move
out, and between-sibling reorder); the header carries **Previous pane** / **Next pane**
breadcrumb arrows beside the primary/secondary sidebar toggles (a bounded history of pane
instances, so arrows restore panes that another panel replaced) with a resizable persisted
secondary sidebar; local E2E runs against a temporary library;
CSV import reports column-count errors. The Decks sidebar is an Anki-style table with no
section title, headed Decks | New | Learn | Due (descendant roll-up and persisted column
toggles); a **PINNED DECKS** section sits above it, collapsed by default and showing a hint
until a deck is pinned from its ⋯ menu. Clicking the PINNED DECKS title cycles collapsed →
compact (three pins plus `more…`) → fully expanded, and that state plus the pin order is
remembered in this browser profile under `fsrs-cards.deck-pins.v1`; pinned rows show the
leaf name with the full `::` path as a tooltip, carry the same rolled-up counts and
Overview scoping, unpin from their pin icon, and are pruned when a deck is deleted.
The table's count columns are hidden as the sidebar narrows — Learn first, then New, then
Due — leaving deck names at the 220px minimum; a column switched on in the ⋯ menu but
hidden by width reads `On · hidden` there and in the deck options popover. Clicking
a deck scopes the Overview panel to that deck (Notes opens from the fixed Note Editor shortcut),
a new note requires an explicit deck, and the Create Deck dialog suggests the selected
deck's path. The **Decks** header is itself a button: it clears any selected row (leaving
the tree's open/collapsed state alone) and returns the main window to the whole-collection
summary. Each deck's open/collapsed state is remembered in this browser profile under
`fsrs-cards.deck-tree.expanded.v1`, so switching activities or reloading keeps the tree as
it was; missing deck ids are pruned when the deck list reloads. Clicking a deck makes it the
selected row and scopes the Overview panel to it:
its title becomes a ` > ` breadcrumb of the deck path, every summary count, study widget,
and heatmap is limited to the deck's subtree, and Study Now starts that deck's queue. The
Overview's **← All Decks** action, the **Decks** header button, and the Decks activity
return it to the whole collection; the first two also deselect the deck tree row.
In organize mode, Shift+click extends the selection across the visible rows and
Ctrl/Cmd+click toggles one row; outside organize mode clicks simply scope the Overview.
While organizing, the main window keeps the deck or All Decks summary that was active
before the mode was entered. The ⋯ → **Organize deck** menu is the only way to enter the
mode; entering it clears the previous highlight(s) without changing the Overview. An
**Undo** icon appears beside the Top level drop zone while organize mode is active and
reverses the last move. A separate Deck Summary panel type remains registered but is not bound to a deck
click. A deck's
cog Options opens a Deck Options panel: a shared-preset selector with used-by counts,
Save, Add/Clone/Rename/Remove preset, Save to all subdecks, and a single-plane page with
daily limits, learning/relearning steps, desired retention plus a this-deck override,
maximum interval, fuzzing, and FSRS parameter optimization. Leech threshold/action
(Tag Only or Suspend), timers, auto advance, and the five display-order values are
editable; burying, audio, and easy days remain laid out but inactive. Suspend uses
`card_suspensions` and removes the card from every queue; Tag Only writes a `leech` note
tag. Deck priority weights (0–100, default 50) multiply card priority by the first-level
subdeck branch for single-deck scopes; filtered sets spanning decks order by explicit
card priority only. Rename uses an in-app dialog like Create Deck. Optimization is
explicit (never automatic), uses the Rust `fsrs-rs-python` optimizer through the fsrs
adapter, requires 400 reviews (1,000 recommended), is due after a 30-day/count-doubling
interval, records each run in `preset_optimizations`, and never reschedules cards. The
schema is version 22. The Notes editor has a three-row toolbar above the fields (Fields…/Cards…/Type
settings/Preview, style and paragraph groups, and insert actions); plain-text actions
work (lists, indent/outdent, horizontal rule, ™, Cloze) while rich text, media, math, and
HTML source are disabled pending a rich-text decision. The preview pane stacks **Front of
the Card** and **Back of the Card** with a visible separator and no Front/Back toggle, and
a Preview button opens the same stacked view in a window. The Notes panel's Type control
opens a floating, resizable
Choose Note Type window (filter, list, Choose/Manage…/Cancel); Manage… opens the Note
Types window (note counts, Add… by cloning, Rename…, Delete, Options…, Close) and
Options… edits a type's LaTeX header/footer and dvisvgm flag. Fields… opens a floating
window (drag its title bar to move it, resize the corner, detach it into its own window,
and drag the divider between the field list and the field options): the left half lists
the fields with Add/Delete/Rename beneath it and drag-reordering enabled by the
three-line menu's **Organize fields** toggle; the selected field is highlighted and its
description and five options appear as a left-justified checkbox list on the right. The
same menu sets one note-type font and size applied to every field, which takes precedence
over workbench theme styling for field editing. Renames and deletions migrate note values
and template references, and editing a built-in first copies it into the profile and
moves the profile's notes to the copy.
The Cards window is a floating editor (drag its title bar to move it, resize from the
bottom-right corner) with a **Template** half and a **Preview** half. The Template half's
top strip carries a three-line options menu (Restore to Default,
Add/Rename/Remove/Reposition Card Type…, Copy Info to Clipboard, and disabled Deck
Override…(off) and Browser Appearance…), the preview swap, the Front/Back/Styling tabs,
and a field box with a small insert (+) button; the Preview half has Front/Back tabs and a
⋯ menu with Fill Empty Fields, Night Mode, and Add Mobile Class. The split is draggable, the
swap icon cycles Both / Preview only / Template only, and the bottom row holds Card type,
Generate, and the Yes/No Type-the-answer toggle on the left with Save and Cancel on
the right. Templates are
soft-deleted when removed. Deleting a type is refused while any note (including
soft-deleted notes) references it; deleting a built-in hides it for that profile. No dialog has a Help button: a `?` icon shows a one-line status-bar
hint on hover/focus and opens `docs/help/<topic>.md` on click. The Review Stats pane
defaults closed and remembers the choice in
this browser profile. The Review card pins its answer controls to the card's bottom edge —
Show answer (label-sized, centered; Space or Enter does the same) closes the front, the
four ratings close the back — and the three-dot actions menu shares that bottom bar.
Rating shortcuts default to Anki's 1/2/3/4 for Again/Hard/Good/Easy, are configurable in
Settings as one distinct single character per rating (`review_rating_keys`, kept with the
profile), and Space or Enter also submit Good on the answer side. The menu has four sections: card actions (flag — six inline
swatches, red/orange/green/blue/yellow/white; clicking the active one clears, no submenu, ADR 0043 — bury,
reset, set due date for non-new cards, suspend, card info, previous card info, delete card) with
Priority (1–5, highest first) and Retention (configured 80–97% choices
or inherit; defaults 80, 85, 90, 95, 97) below a divider, note actions (edit, mark, bury,
suspend, create copy, delete note), a Deck section whose Deck options entry opens the
current card's deck in the Deck Options panel, and an Audio section listing Replay audio,
Pause audio, Audio -5s, Audio +5s, Record own voice, and Replay own voice as disabled
placeholders until an audio pipeline exists. Planned entries stay laid out but disabled with a
`soon` hint (Forget card, Change note type…, all audio entries). Delete card soft-deletes one card through
`DELETE /v1/cards/{card_id}`; the note stays while another card remains and is deleted
with the last card. Review history is kept.
Flags and burials live in app-owned tables; note
suspension reuses `card_suspensions`; actions that remove the current card skip its session
item. The Notes panel is a create/edit window: Type/Deck plus Retention/Priority card
options on top, a live card preview on the left, fields and multiple-choice authoring on the
right, Fields…/Cards… read-only inspectors modeled on Anki's dialogs, a plain-text
toolbar with Cloze insertion, a draggable
preview/editor split, and a three-state pane toggle (split/preview/editor). Its bottom row
ends with **Close** instead of Cancel: when the draft differs from the saved note it warns
with **Discard and close** / **Keep editing**, and closing returns the main window to the
pane shown before the editor (restoring it when Add or another panel replaced it).
**Delete note** sits in the top bar immediately left of the pane-layout toggle (after
Dock/Window/Hide in the browser's embedded editor) and keeps its confirm step. The Preview
window is an exact replica of the review card: note-type · template kicker, question,
options, ruled answer, and the review's bottom bar — centered label-sized **Show answer**
or the four ratings with the ⋯ actions button at the right. There is no
library list or deck filter; Open… is a searchable picker, and note-level retention is
written as each card's `retention_override`. Multiple Choice authors `front`, `choice_1`…`choice_8`,
and a `correct` field (choice 1 and 2 required, 3–8 optional); the editor lists every
choice slot as an ordinary stacked field (the `correct` field itself is hidden) and puts
the correct-answer radio at the start of each field header's action strip, before the
count/clear/source buttons: one group for the single-answer default and independent
click-to-clear toggles for a clone whose **Accepts multiple correct answers** setting is
on. Non-choice fields show the same radio disabled. Multiple Choice cards are
template-driven (ADR 0050): templates may use `{{choices}}` and `{{correct_answers}}`,
virtual tokens computed from the choice fields (never stored); the built-in front/back are
`{{front}}\n{{choices}}` and
`{{front}}\n{{choices}}\nCorrect answer(s): {{correct_answers}}\n{{explanation}}`. The
label is template text (translatable); the token emits only comma-separated letters
(`c)`, `c), d)`). The built-in type has one optional `explanation` field after the eight
choice slots. The Cards window shows a **Generated** chip row for these tokens.
The server mirrors the choice slots into `note_options` and review serves a shuffled
presentation labelled `a)`, `b)`, `c)` in display order, placing correct options first into
random positions; a multi-answer card requires an exact set match. Selecting a choice is
only a reminder; **Show answer** submits the selection and reveals the back (green correct,
red selected-wrong, plus the labelled `{{correct_answers}}`). Choice rows keep the radio/checkbox,
letter, and text on one line on the card background, inherit the card's font size/family,
long text wraps under itself, and a paragraph gap separates the stem from the list; the
choices can be restyled through the template CSS (`ul`/`label`), and the Preview window
reveals the back without requiring a selection. A front template without `{{choices}}` is a
self-graded free-recall card: no presentation, Show answer reveals the template's label and
the generated key rows (`a) text`) on the following lines, and rating records no
correctness. Previews use
authored choice order. Changing a note's type maps fields
positionally, keeps a per-type draft (fields and correct marks) so switching back restores
values, and applies the conversion on Save; new notes may switch freely, saved notes may go
non-MC → MC (with a warning) and single → multi MC, while MC → non-MC and multi → single are
refused. Typed-answer cards show a Type the answer input and compare case/whitespace-
insensitively before the manual rating; cloze hints render `[hint]` on the question. The
secondary sidebar hosts the ChatGPT-style assistant panel (ADR 0037): a toolbar with a
**Chat history** button, a centered **Chat | Skills** segmented control (Skills is a
placeholder pane), and **New chat** / **Conversation options**; a history drawer with
search, Pinned/Recents/Archived sections, per-row Pin/Unpin, inline Rename, and two-step
Delete, a blue New chat pill, and an avatar button for Assistant settings (provider, one
key per provider, and a panel-only text size of 80–140% in 10% steps persisted under
`fsrs-cards.assistant.font-size.v1`); right-aligned
user bubbles; unbubbled Markdown replies with Copy
(plus disabled placeholders); and a pill composer whose `+` menu offers Camera, Photos,
Files, and Plugins (only Files is active, reading text files into the prompt).
Conversations persist in this browser profile (at most 60), as does one API key per
provider (Anthropic, OpenAI, DeepSeek), showing only the last four characters. Calls go
directly from the webview. Every provider declares its server-side web search tool, so the
model searches the web when the user asks or when it judges it necessary: Anthropic via
`@anthropic-ai/sdk` with `web_search_20250305`, and OpenAI and DeepSeek through the
Responses API with `{"type":"web_search"}` (ADR 0044). Keys and chat text never reach the
backend. Each provider offers a model list with a default chosen in Assistant settings,
and a compact Model picker above the composer overrides it per conversation.
`deepseek-v4-pro` is the DeepSeek default because `deepseek-flash` ignores web search;
Flash is labelled no-search and shows a hint when selected.
Assistant library access (ADR 0042) is an off-by-default per-provider consent: while on,
a webview tool loop (8 rounds max) exposes five read-only tools (`search_cards`,
`get_note`, `list_decks`, `list_note_types`, `list_tags`) that execute through the shared
API client under the user's own token; results are capped at 16 KB, reduced to content and
identity (no scheduling state, priority, flags, or card options), and treated as
untrusted. The reply shows a collapsible lookup receipt. No write, settings, plan,
statistics, or filesystem endpoint is exposed. Assistant replies render GFM Markdown as
React elements (`react-markdown`, no raw HTML injection). The desktop CSP allows `api.anthropic.com`, `api.openai.com`, and
`api.deepseek.com`. The workbench layout schema is version 9: the primary sidebar can be
dragged down to 220px (deck count columns drop at 320/275/230px, leaving names only), has a
350px default, Reset layout is an icon pinned to the bottom
of the fixed activity bar, and the central workspace shows
one panel per group with no tabs, every newly opened panel replaces the active one, and a
top-right workspace bar splits that pane vertically/horizontally, detaches the active group
into a same-origin popout window (`public/popout.html`), or closes it (ADR 0038). The
header carries **Previous pane** / **Next pane** history arrows, and the fixed activity bar
has a circular **+** (**Add note**) that opens the Notes editor prefilled from the active
pane — the Overview's selected deck (none for All Decks) or the Review pane's current card
deck, read through `shell/reviewCardScope.ts` — while any other pane shows a status-bar
warning and opens nothing. The fixed
activity bar has a **Browse** item (magnifier) opening the Anki-style card browser (ADR
0036): a card table with server-side search (`/v1/browser/cards`; bare terms, `deck:`,
`note:`, `tag:`, `field:`, `is:`, `flag:`, `added:`/`edited:`/`rated:`/`due:`, `prop:`
comparisons, negation, `or`, parentheses, wildcards). A **Live** toggle on the search form
(off by default, remembered in this browser profile under
`fsrs-cards.browse.live-search.v1`) commits the draft after a 200 ms typing pause so the
table updates as you type; Enter/Search always commit immediately, and turning Live off
restores Enter-only search. The browser has a filter sidebar with Anki's click
modifiers (Ctrl=AND, Shift=OR, Alt=not) and its own name filter (Enter opens only the
sections and collapsed tag/deck parents hiding a match, shades matched rows like the
selected deck, and centers the first match; other rows keep their collapse state; every
filter row shows its card total from `/v1/browser/counts`, deck totals rolled up),
sortable/paged columns,
flag/suspended/marked row accents, and multi-select card actions. Deck and tag filters are
collapsible `::` trees (parent rows include descendants; tag rows show subtree counts)
separated by hairlines. Saved Searches and Today stay pinned at the top of the sidebar;
the Flags, Card State, Decks, Note Types, and Tags titles drag-reorder (Alt+↑/↓ also
moves the focused section), and that order persists in the browser profile. The selected
card loads into an embedded **card editor** pane
(ADR 0039) — the shared `src/noteEditor/NoteEditor` rendered by
`panels/browse/BrowserEditCard.tsx`, open at 60% and docked bottom (full table width) or
right (fields above a stacked Front/Back preview with a horizontal divider), border-
resizable. The pane has no separate header: the editor's top bar is one compact line
(`Note | Card | Deck | New`, labels shortened here), its formatting tools collapse to a
grab bar above the first field, and **Dock right–bottom / Window / Hide / swap** sit at
the bar's right (there is no separate Editor toggle; the browser's top search row owns
that). An always-visible pane toggle there restores the editor after it is hidden, even
with no selection. The blue window icon in that row, or **Window** in the editor bar,
opens the same editor as a floating, movable, resizable in-app window; opening it hides
the embedded pane, and ×/Escape closes it and restores the pane only if it had been open. The pager row appears only past the
100-row page. New/Open labels are
shortened in this embedded editor, and the full Notes pane remains reachable through the
selection bar's Edit action. The
former "Browse & Start" launcher is titled **Start Session** (panel type `browser`
unchanged). The Review pane fills its dock area. With no active session it shows the
**review stream** (ADR 0045): a sessionless queue recomputed on every load, with stream
counts, a scope chip (`All decks` or the deck chosen by Study Now, plus **Show all**), and
one **Resume** action per paused session; an empty queue reads "Nothing is due today" (or
"Nothing is due in <deck>"). The Start Session launcher composes a set from scope, a
filtered universe, optional deck weights, optional ahead, and an optional target; starting
a set pauses the running one, and resuming reconciles satisfied members before activating.
A session header reports remaining cards, not an in-session reviewed count. Its
Preview/card-history pane folds in and out from a Stats toggle
next to Skip. A **Graphics statistics** icon in the fixed
activity bar opens the separate `graphics-statistics` panel (title **Statistics**): a
deck/collection and browser-search scope bar, last-12-months/all-history calendar range,
and an Anki-style grid of Today, Future Due (backlog and cumulative line), Calendar,
Reviews (count/time), Card Counts (with a suspended/buried split), Review Intervals, Card
Stability, Card Difficulty, Card Retrievability (average and estimated total knowledge),
Retention (Young/Mature/All), Hourly Breakdown (counts plus success rate), Answer Buttons,
and Added. Every graph keeps the image's range/checkbox controls and its NO DATA state.
The report comes from the read-only `GET /v1/stats/graphics`, scoped by deck subtree and
the browser search grammar. Settings → Statistics is a checkbox list of the thirteen
graphs with **Show all graphs**; the choice persists in this browser profile under
`fsrs-cards.statistics.visible-graphs.v1`, applies through
`statistics.visibilityChanged`, and never removes data. The graphs are split into six
tabs — Calendar; Workload (Today, Added, Future Due); Collection (Card Counts, Reviews);
Retention (Retention, Review Intervals); Card Memory (Card Stability, Card Difficulty,
Card Retrievability); and Review Habits (Hourly Breakdown, Answer Buttons) — and each
graph can be reordered inside its tab by dragging its ⠿ grip or with Alt+Left/Right. The
active tab and each tab's order persist under
`fsrs-cards.statistics.active-tab.v1` and `fsrs-cards.statistics.graph-order.v1`; the
Settings checkboxes are grouped under the same tab titles. The existing textual Statistics
panel is unchanged. The Decks activity opens the primary sidebar and the `overview` panel
together. The panel is a centered column sized just past the review calendar's natural
width rather than the full pane: the header row (OVERVIEW at the left, **Add** and
**Study Now** at the right) spans the same centered column as the cards, so it stays
aligned with the summary border; **Add** opens the Notes editor in the central workspace on
a new note, preselecting the scoped deck (empty for All Decks); the summary card's border
spans the column while its content keeps the
Deck Summary's 420px layout (New/Learning/Review, Mature/Young, Learned/Unseen, Total with
percentages, Done in/on), and the study widget and Review Heatmap-style one-year grid share
that column width. The study widget shows
today's studied cards and time, cards per minute, estimated minutes remaining,
New/Learn/Reviews/Due/Total, and total and past-week study time; the grid shows the year
with daily average, days learned, and longest/current streaks. Clicking a deck name
re-scopes this same window to that deck (title, counts, study widget, heatmap, done estimate,
and Study Now); **← All Decks** returns to the collection and clears the deck tree's
selection. Summary titles render the path as
a breadcrumb with ` > `, shortening paths deeper than four levels to
`Country > Estate > County > … > Ward`. The read-only
`GET /v1/stats/overview` accepts an optional `deck_id` and supplies the scoped summary
counts and both widgets.

## Governance and document authority

`docs/SDLC-GOVERNANCE.md` is the process authority: it defines how requirements, slices,
tests, releases, risks, and maintenance are managed. `docs/PROJECT-INITIALIZATION-REPORT.md`
is the dated 2026-11-01 baseline audit. Neither restates the product brief or the
architecture.

| Layer | Authority | How it changes |
|---|---|---|
| Product scope | `docs/product/PROJECT_BRIEF.md` | Explicit brief revision; architectural effects need an ADR |
| Technical decisions | `docs/decisions/0001`–`0055` | New ADR; accepted ADRs are not re-litigated |
| Current technical description | `docs/architecture/` | Update when a contract changes |
| Current work | `docs/tasks/slice-roadmap.md` | Update every slice |
| Process | `docs/SDLC-GOVERNANCE.md` | Owner approval |
| Commands and boundaries | this file | Update when commands or invariants change |

If documents conflict, record the conflict in the initialization report or risk register
and resolve it through a brief revision or a new ADR; never silently choose a side. Start
every substantial session by reading this file, the governance document, the initialization
report, the roadmap, and the relevant architecture/ADRs. End it with the governance
completion report: work, files, requirements, commands and outcomes, assumptions, decisions,
docs, and next task.

## Sibling dependencies (read-only)

Both are editable path dependencies from `apps/api`:

- `../../../Kuremo/fsrs-core` — package `fsrs_core`, authoritative FSRS-6 and persistence
  ports.
- `../../../Kuremo/exam_revision` — package `exam_revision`, deadline planning library.

Read before scheduling or planning work:

- `../Kuremo/fsrs-core/CLAUDE.md`, `../Kuremo/fsrs-core/docs/architecture.md`,
  `../Kuremo/fsrs-core/docs/db-contract.md`
- `../Kuremo/exam_revision/CLAUDE.md`, `../Kuremo/exam_revision/docs/architecture.md`,
  `../Kuremo/exam_revision/docs/api.md`

Never modify either sibling from this repository. Never import `learning_api` or
`learning_app`. Dependency direction is one-way:
`fsrs_cards → exam_revision → fsrs_core`.

## Commands

Backend, from `apps/api` (Python 3.11 pinned in `.python-version`, managed with `uv`):

```powershell
uv sync                                             # install backend + both editable siblings
uv sync --group build                               # add PyInstaller for the desktop backend
uv run alembic upgrade head                         # create/upgrade data/library.sqlite
uv run alembic downgrade base                       # migration round-trip (then upgrade again)
uv run pytest                                       # full backend suite
uv run pytest tests/test_health.py                  # one file
uv run pytest tests/test_health.py::test_health_reports_dependency_versions
uv run pytest -k "health or migration"              # keyword selection
uv run pytest tests/integration/postgres            # gated by TEST_POSTGRES_URL
uv run ruff check .
uv run mypy src
uv run uvicorn fsrs_cards_api.main:app --reload --port 8000
```

Hosted/PostgreSQL work:

```powershell
uv sync --extra postgres
$env:TEST_POSTGRES_URL = "postgresql+psycopg://user:pass@127.0.0.1:5432/fsrs_cards_test"
uv run pytest tests/integration/postgres
python ../../scripts/prepare_deploy_context.py      # stage Docker build context
docker compose -f ../../deploy/docker-compose.yml up --build -d
```

`AUTH_MODE=local` is the desktop default; hosted mode uses `AUTH_MODE=bearer`. Hosted users
register when `REGISTRATION_ENABLED=1` or are created with
`apps/api/scripts/create_user.py --email ... --password-stdin`; passwords are recovered with
`reset_password.py`. Login tokens expire after `AUTH_TOKEN_TTL_HOURS` (default 720); the
in-process limiter uses `LOGIN_MAX_ATTEMPTS`/`LOGIN_WINDOW_MINUTES` and
`REGISTER_MAX_ATTEMPTS`/`REGISTER_WINDOW_MINUTES`. `CORS_ORIGINS` and `LOG_JSON` configure
the hosted app. Management tokens remain available through `create_api_token.py`.

Database-backed tests use a temporary SQLite file created by running Alembic by default. A
separate PostgreSQL suite runs only when `TEST_POSTGRES_URL` points at a dedicated database
(it drops/recreates the schema). `data/` is gitignored.

Root orchestration (`pnpm`; pnpm 10 is required because Node 26 does not bundle Corepack):

```powershell
pnpm install
pnpm ci:backend         # local PR gate: ruff + mypy + pytest
pnpm ci:frontend        # local PR gate: client/workbench typecheck + tests + build
pnpm ci:postgres        # gated PostgreSQL suite; needs TEST_POSTGRES_URL
pnpm api:dev            # alembic upgrade head, then uvicorn on 127.0.0.1:8000
pnpm api:test
pnpm api:lint
pnpm api:typecheck
pnpm db:init            # alembic upgrade head
pnpm db:status          # current alembic revision
pnpm db:reset           # downgrade base + upgrade head
pnpm openapi:export     # write docs/contracts/openapi.v1.json
pnpm client:generate    # openapi-typescript -> packages/api-client/src/generated/schema.d.ts
pnpm client:typecheck
pnpm client:test
pnpm workbench:dev      # Vite on 127.0.0.1:5173, /api proxied to 8000
pnpm workbench:test     # Vitest
pnpm workbench:typecheck
pnpm workbench:build
pnpm workbench:e2e      # Playwright local-mode flows; install Chromium once
pnpm workbench:e2e:auth # Playwright hosted register/login against a temp bearer DB
pnpm desktop:dev        # Tauri window (starts the workbench dev server; run the API first)
pnpm desktop:check      # cargo check
pnpm desktop:build      # tauri build --no-bundle (compile check only)
pnpm desktop:backend:build  # PyInstaller one-dir backend under src-tauri/backend-dist
pnpm desktop:smoke      # frozen backend: readiness, token, schema, shutdown
pnpm desktop:bundle     # workbench + backend + unsigned per-user NSIS installer
```

Contract change order: edit the API → `pnpm openapi:export` → `pnpm client:generate` →
`pnpm client:typecheck` → `pnpm client:test`. A backend test fails when the committed
snapshot is stale. Never hand-edit `packages/api-client/src/generated/schema.d.ts`.

The Playwright config starts the API and Vite itself, but the Chromium browser must be
installed once:
`pnpm --filter @fsrs-cards/workbench exec playwright install chromium`.
The local E2E API uses a temporary `DATABASE_URL`/`LIBRARY_PATH` and
`reuseExistingServer: false`, so it never writes to a real library. Stop any running dev
API before `pnpm workbench:e2e`, or set `E2E_API_PORT` and `E2E_WEB_PORT` (for example
`E2E_API_PORT=8010 E2E_WEB_PORT=5180`) to run beside it; the Playwright config points the
Vite proxy at the alternate API port. The hosted auth suite already uses its own temporary
database.

## Repository layout

```text
apps/api/          FastAPI backend
  src/fsrs_cards_api/
    main.py            module-level ASGI app
    app_factory.py     create_app (safe to import without building an app)
    desktop.py         frozen desktop entry: migrate, bind, announce, watch stdin
    composition.py     AppContext, SQLite URL, environment
    shared/            dependencies, error envelope, HTTPBearer principal
    infrastructure/    database; fsrs_adapter; content, session, review, statistics, planning,
                       import_export;
                       identity (users, tokens, Argon2 passwords, rate limiting); backup snapshots
    modules/           health, identity, maintenance, content, sessions, reviews, statistics,
                     planning, import_export
  migrations/          Alembic (0001–0022)
  scripts/             OpenAPI export, user/token/password admin, deploy-context staging
  tests/               unit/integration/architecture/postgres
apps/workbench/    React/Vite/Dockview workbench
  src/app/           App composition, auth gate/login, services
  src/shell/         Workbench, panel registry, events, layout, activity bar, sidebar
  src/noteEditor/    shared NoteEditor (Notes panel + browser embedded editor), dialogs, CSS
  src/panels/        one directory per panel; the Browse editor, transfer helpers, Settings backups
  src/platform/      browser/Tauri adapters, backend resolution, session/backup restore
  public/            popout.html for panes detached into their own window
  src/styles/        tokens.css (authoritative), base.css, dockview theme
apps/desktop/      thin Tauri 2 shell
  backend/           PyInstaller spec and build work directory
  src-tauri/         main.rs, backend.rs lifecycle, tauri.conf.json, icons
  assets/            icon source
packages/api-client/ generated OpenAPI types + hand-written client
docs/              product brief, architecture, ADRs, contracts, slice roadmap
scripts/           export_openapi.py, desktop backend build/smoke, deploy staging
```

Create feature module directories only in the slice that uses them; avoid speculative
boilerplate.

## Target architecture

Modular monolith: one React workbench (browser and Tauri), one FastAPI backend, one
database, `fsrs_core` and `exam_revision` linked as libraries. No microservices, no second
UI implementation, no background worker until a feature needs it.

The desktop shell is thin: Tauri starts and supervises the bundled PyInstaller backend,
owns its lifecycle, and exposes the loopback URL plus a per-launch token to the workbench.
All application logic stays in the FastAPI backend; no scheduling or content logic moves
into Rust. The main Tauri window sets `dragDropEnabled: false`: otherwise Tauri replaces
WebView2's drop handler and HTML5 drag/drop (deck organize, graph reorder, field reorder)
does not work on Windows. Changing `tauri.conf.json` requires restarting `pnpm desktop:dev`
or rebuilding the packaged app.

Backend modules communicate through typed interfaces and application services, never by
reading another module's tables. A module may use
`api.py`, `schemas.py`, `models.py` (frozen dataclasses), `ports.py` (`Protocol`),
`service.py`, and `errors.py`; SQLAlchemy adapters live under `infrastructure/<module>/`.
Small modules skip the ceremony. The composition root assembles engines, adapters, and
services once; endpoints receive `ContextDep`.

API errors use one envelope: `{"error": {"code", "message", "details"}}`. Map storage
errors to fsrs-core errors; map fsrs-core and module errors to 4xx/5xx; never leak
SQL/ORM exceptions.

## Domain invariants

- Vocabulary (ADR 0031): a **note** is authored content holding one value per field;
  a **note type** is the schema (field definitions + one or more templates + options);
  a **template** is a presentation recipe and each template creates one **card type**;
  a **card** is one repetition unit that owns its repetition data. Notes are divided by
  note types; a note type presents content through its templates. "Card type" is never a
  synonym for "template".
- Default note types (ADR 0030): Basic, Basic (and reversed card), Basic (optional
  reversed card), Basic (type in the answer), Cloze, Multiple Choice. Built-in types are
  shared code-seeded rows; each profile stores renames, LaTeX options, and a hidden flag
  in `note_type_user_prefs`. Custom note types are `note_types` rows owned by their
  profile and are created by cloning an existing type. Fields and templates are editable
  (ADRs 0032 and 0033); image occlusion is out of scope.
- Card generation is template-driven: each template's `render.kind` (`basic`, `cloze`,
  `multiple_choice`), optional `requires_field` (for the optional reverse card), and
  optional `answer_mode: "typed"` decide the cards. Never branch on the note-type key.
  A cloze template names its rendered field in `render.field`; a field-based Multiple Choice
  template names its slots and correct field in `render.choice_fields`/`render.correct_field`;
  typed-answer review renders the input (ADR 0049).
- Changing a note's type uses `PATCH /v1/notes/{id}` with `note_type` (ADR 0047, superseding
  ADR 0034's mapping rule): fields map positionally (target field *i* takes source field
  *i*; extra target fields empty, extra source values dropped), the editor stages the change
  locally on Save with per-type drafts, the old card bindings are soft-deleted, and new cards
  are generated from the target templates with fresh FSRS state. New notes switch freely;
  saved non-MC notes may change to MC (warning), but MC notes may not leave the MC family and
  a multi-answer MC note may not become single-answer. A refused/invalid target is a 422 and
  changes nothing.
- The activity bar has a **Note types** item (`noteTypes`, panel `note-types`) that opens
  the Note Types panel: filterable type list with New/Rename/Delete and Fields/Templates/
  Options tabs. It shares `src/noteTypes/` editors with the Notes panel dialogs.
- Card templates (which create card types) are editable through
  `PUT /v1/note-types/{id}/templates` (ADR 0033): the complete ordered list with
  `original_key`, name, front/back text, `requires_field`, and `answer_mode`. Tokens must
  name real fields; the front must not be empty; cloze note types keep exactly one
  template. Adding a template creates its card for every eligible existing note; removing
  one soft-deletes that card type's cards and hides the template; renaming and reordering
  touch no cards. Each template stores its own CSS (`render.css`, ADR 0040) so one card
  type can be styled without affecting others; the Cards window's Styling tab edits it and
  both the scoped preview and the Review card apply it.
- Fields are editable through `PUT /v1/note-types/{id}/fields` (ADR 0032): the full field
  list with `original_name`, metadata, order, and a sort field index. Renames move note
  field keys and rewrite template tokens; deletions strip note values and template
  tokens; additions seed empty values in existing notes. Editing a shared built-in first
  materializes a user-owned copy, moves that user's notes and card bindings to it, and
  hides the built-in. Deleting a cloze template's rendered field is rejected.
- Creating a note creates all its cards atomically. Editing content never touches FSRS
  memory state.
- Deleting a card never deletes its note. Deleting a note deletes all cards generated from
  it. v1 uses soft deletion so review logs stay append-only; deleted cards leave queues,
  reviews, and statistics.
- Multiple Choice is field-based (ADR 0046) and template-driven (ADR 0050): `front`,
  `choice_1`/`choice_2` required, `choice_3..choice_8` optional, a `correct` field, and an
  optional `explanation` field (built-in ordinal 10, rendered on the back below the answer
  line). The
  template marker (`choice_fields`/`correct_field`) drives validation; `note_options` is a
  synchronized one-row-per-slot mirror so presentation FKs and option IDs stay stable.
  `{{choices}}` and `{{correct_answers}}` are virtual, render-time tokens available only in
  field-based MC templates; they are not note fields. The label before the letters is
  template text; the token emits letters only, comma-separated (`c), d)`). The built-in
  type accepts one correct
  answer; a clone may accept several via `allows_multiple_correct`. Review places correct
  options first into random positions, labels positions `a)`, `b)`, `c)` in display order,
  keeps the no-fixed-point rule, and requires an exact set match for a multi-answer card;
  correctness never auto-selects a rating. A front without `{{choices}}` switches to the
  self-graded free-recall mode, where the template label stays and the key rows follow.
  See ADRs 0046, 0048 (CSV), and 0050.
- Decks are content taxonomy, not scheduling buckets. A deck may select a preset and a
  retention override. Deck hierarchy is `parent_id` plus a single-segment `name`; the
  new-deck input and the rename dialog accept `Parent::Child` paths and create missing
  ancestors; renaming to a path moves the deck under them and keeps the last segment as its
  name. Never store `::` in `decks.name`. Moving or reordering a deck changes `parent_id`/sibling positions
  only; enable drag moves only through the Decks ⋯ “Organize deck” toggle (default off) and
  reject self/descendant moves. Notes must belong to a real deck; the tree's Top level is
  grouping only and new notes fall back to the seeded Default deck. Tags may contain `::`
  and are normalized to `lower(trim(name))`; there is no tag parent table. CSV tags split
  on `;` and preserve `::` inside a tag.
- Card priority is app-owned **1–5, default 3**, labels configurable; percentile is a
  computed view. Normal sessions use only the card’s own priority; deck/subdeck priority
  values are not inherited and have no effect outside weighted review.
- Desired retention is the only retention term; there is no forgetting-index column. A
  card-level value always wins. Precedence is card > temporary session > persistent group
  > nearest subdeck > deck > preset; the app resolves it into one scalar before calling
  `ReviewService`. **Implementation status:** the card and nearest subdeck/deck overrides
  are applied today; temporary-session and persistent-group overrides are stored but not
  yet applied (initialization report G-002; `docs/architecture/scheduling.md`).
- Ordinary review is the **sessionless review stream** (ADR 0045): `GET /v1/review/queue`
  recomputes due learning/review/new candidates with the normal queue policy and persists
  nothing; reviews submit with `session_id: null`, write no session item, claim the normal
  daily slot, and report as `normal` in statistics. A **session** is an explicit bounded
  block composed from scope × weights × ahead × target (the `mode` enum is no longer an
  input), settings, and a seed. `filtered` selects the whole matching universe and tags
  its items `filtered`; weights allocate that universe across its first-level deck
  branches. Starting a set **pauses** the running one, and resuming pauses whichever set
  is running; several may be paused. On open and resume, planned items are reconciled
  against current card state (missing/suspended/buried, reviewed-after-snapshot for
  ahead/filtered, no-longer-due otherwise), stored as skipped, and a set with nothing
  pending completes. Progress is reported as remaining, never as an in-session reviewed
  count.
- Every user-owned row and query is `user_id`-scoped. v1 has one local profile, but the
  schema is multi-user-shaped.

## Scheduling and planning boundaries

Memory scheduling (`fsrs-core`):

- Implement its persistence ports against SQLite under `infrastructure/fsrs_adapter/`.
  The adapter must pass `fsrs_core.testing.contracts.run_store_contract()` plus
  SQLite-specific concurrency and round-trip tests.
- Submit reviews only through `fsrs_core.application.ReviewService`; use `StatsService`
  for combined statistics and `QueueService` only where its unfiltered log-count
  semantics are correct. Session queues and the review stream use the app’s
  `SessionQueueService` candidate/ordering functions (`_plan_inputs`, `_due_candidates`,
  `order_candidates`); the stream adds `stream_seed(user, study_day)` and writes nothing.
  Never reimplement FSRS math or call py-fsrs outside the adapter.
- Store UTC instants plus the already-computed `study_day`. Never re-derive timezone or
  day-start rules in SQL or the frontend.
- Review logs are append-only. `Card.version`, `Preset.version`, and `UserSettings.version`
  are compare-and-set locks. One UnitOfWork per review; card + log commit atomically.
- Daily-slot claims must be atomic and keyed by the stored study day. Learning/relearning
  steps bypass daily limits.
- Do not use `fsrs.Card.to_dict`/`from_dict` or `Scheduler.reschedule_card`. Do not
  increment versions by hand.

Sessions, ordering, and daily accounting:

- Build the session queue with the app’s `SessionQueueService` from
  `CardRepository.list_due_cards`/`list_new_cards` and
  `ReviewLogRepository.list_for_user`. Do **not** use `QueueService.get_counts`/`get_queue`
  for session composition: its counts include ahead/filtered logs and its policy cannot
  change caps.
- Default category order is learning/relearning → review → new; priority orders within
  review and new. `priority_first`/`due_first` is configurable. Exact sort keys are in
  ADR 0012.
- Weighted review is an explicit set axis: target count, relative deck weights stored as
  integer tenths, per-preset due allowances, due-then-ahead fill, bounded redistribution.
  NEW cards are excluded; learning cards are shown outside the allocation (ADR 0015). A
  filtered + weighted set allocates over the filtered universe's first-level deck branches
  (the selected decks when deck-only, otherwise each card's top-level ancestor) and reports
  its unallocated remainder.
- Starting a set pauses the running one; resuming pauses any running set. Reconciliation of
  planned items runs when a set is opened or resumed, and a set with no pending item
  completes. Resolved items are stored as skipped so daily accounting and statistics keep
  counting only real reviews.
- Ahead and filtered reviews are real reviews. They are excluded from normal daily
  allowances at the **claim** level, not only in the queue; tag them via
  `review_session_items`. Use a session-scoped `UnitOfWorkFactory` wrapper whose
  `claim_daily_slot` returns true without incrementing, and pre-insert a pending session
  item keyed by the pre-generated `review_log_id` so idempotent retries keep the tag
  (ADR 0018).
- The SQLite adapter’s `claim_daily_slot` counts logs atomically inside `BEGIN IMMEDIATE`
  and excludes `ahead`/`filtered` item kinds for normal/weighted submissions. Keep
  `count_reviews`/`count_new_introduced` faithful to the store contract.
- Randomized order changes only the order of the selected set; it never changes plan
  coverage or daily limits. Store the seed (ADR 0017).
- Ahead/filtered reviews mark an active exam plan stale per ADR 0019; the user chooses
  replan or continue. Never replan silently.

Deadline planning (`exam_revision`):

- Implement `PlanningReader` and `PlanRepository` against SQLite; pass the relevant
  presets to `FsrsRetrievalModel`.
- `generate_plan` is read-only; the caller saves `result.plan`. `replan` returns a new
  version that the caller saves.
- Plans are append-only versions with a reason and diff. Persist the full `PlanRequest` as
  versioned JSON plus normalized rows; the SQL suggested in the library docs is lossy.
- Plans never write cards, `due`, or review logs. Plan adjustments are stored separately;
  actual reviews still go through `ReviewService`.
- Rest days are blackout days with zero capacity. Plan input takes either a start day or
  a number of days before the target; the derived window ends the day before the target
  (unless `include_target_day`). Blackout is a count of trailing no-study days inside that
  window; a count that is not fewer than the window is a 422. Resolve the count to
  concrete `StudyDay`s in the service, and store only the resolved request. The workbench
  keeps the start/days pair in sync through the read-only `POST /v1/plans/window` preview;
  never derive study days in the frontend. Report capacity confidence and feasibility
  honestly; never present the all-good bound as the expected result.

Incremental reading, articles, and extracts are out of scope permanently. This is a
card-only product.

## Storage rules (SQLite desktop, PostgreSQL hosted)

- One local library = one portable `.sqlite` file. Default: `apps/api/data/library.sqlite`
  (`LIBRARY_PATH` overrides it). `DATABASE_URL` selects SQLite or PostgreSQL. The schema is
  a public interoperability contract.
- The packaged desktop app uses
  `%LOCALAPPDATA%\app.fsrscards.workbench\library\library.sqlite`, logs to `logs/api.log`
  beside it, and migrates on startup. It refuses a library newer than
  `EXPECTED_SCHEMA_VERSION` and checkpoints WAL on clean shutdown.
- SQLite connections must set `PRAGMA foreign_keys=ON`, `journal_mode=WAL`, and
  `busy_timeout`. Scheduling write transactions use `BEGIN IMMEDIATE`. On PostgreSQL,
  daily-slot claims lock the user's settings row (`SELECT ... FOR UPDATE`) before counting.
- Use portable SQLAlchemy types only: `Uuid`, `DateTime(timezone=True)`, `String`, `Text`,
  `Integer`, `Float`, `Boolean`, `JSON`. No `JSONB`, arrays, advisory locks, or PG-only
  SQL. Store lists in child tables or versioned JSON.
- All instants are normalized to UTC by `UtcDateTime`; naive datetimes are rejected. SQLite
  stores canonical UTC and returns aware datetimes. `Uuid` is stored as 32-character hex on
  SQLite; document that for external readers.
- Alembic uses batch mode for table rewrites; `users` column changes use direct ALTERs
  because most tables reference it. Every migration is reversible and tested
  (`upgrade → downgrade base → upgrade`). `library_meta.schema_version` is the public
  schema version (currently 22).
- App-owned tables include `card_priorities`, `priority_labels`, `groups`,
  `group_members`, `weight_profiles`, `weight_profile_decks`, `review_sessions`,
  `review_session_items`, `card_flags`, `card_burials`, `retention_options`,
  `review_rating_keys` (per-user rating-to-key bindings for review shortcuts),
  `note_type_user_prefs` (per-user note-type name/LaTeX overrides, hidden flag, and the
  Multiple Choice multi-answer preference), and
  `api_tokens`. Session items are the join point for daily-limit
  exclusion, resume, plan staleness, and statistics breakdowns; a pending item without a
  log is harmless.
- Live SQLite libraries have `-wal` and `-shm` sidecars. The desktop creates online,
  integrity-checked snapshots with `sqlite3.Connection.backup` under `<library_dir>/backups/`
  (`daily`/`pre-migration`/`manual`/`pre-restore`), keeps ten daily snapshots, and restores
  through Rust with a transient rollback copy. Manual/pre-migration/pre-restore snapshots are
  not auto-pruned. Hosted backups remain `pg_dump`/`pg_restore`.
- Hosted authentication: `AUTH_MODE=bearer` resolves SHA-256-hashed `api_tokens` only when
  the token is unrevoked, unexpired, and belongs to an active user. Hosted passwords use
  Argon2id (`infrastructure/identity/passwords.py`), never the token hash. Never store
  plaintext tokens/passwords, log them, or enable local mode on a shared host.
  `CORS_ORIGINS` and `LOG_JSON` are environment-driven; deployment files live under
  `deploy/`.
- Hosted users have a normalized unique email, optional display name, and `is_active`; local
  profiles keep null credentials. Login tokens expire (`AUTH_TOKEN_TTL_HOURS`); logout
  revokes only the current token; `reset_password.py` revokes all of a user's tokens.
  Registration/login rate limiting is in-process and assumes one uvicorn worker.
- The packaged desktop launcher sets `FSRS_API_TOKEN`; local-mode business endpoints then
  require that per-launch bearer token, while `/health` stays unauthenticated. Other local
  processes cannot call the library API without it.

## Contracts and frontend rules

- The committed OpenAPI snapshot is the API contract; the generated TypeScript schema is
  committed and never hand-edited.
- Every major feature is a panel registered in `PANEL_REGISTRY`. Panel instances are typed
  values with stable IDs; the workspace focuses an existing instance of the same type
  rather than opening a duplicate.
- Panels receive `{instance}` and use `useServices()` / `usePlatform()`. Panels never
  import another panel, the registry, Dockview, or Tauri APIs.
- Cross-panel communication uses the typed event bus with IDs, not whole objects.
- Layouts are strict Zod schemas with a version and pure migrations (version 9). They
  contain no note or card content; malformed/future layouts fall back to the default.
- The central workspace has no tab strip: one panel per group, and opening a panel replaces
  the active one. Splits, closing, and detaching a group into its own popout window are
  explicit workspace controls (ADR 0038). Same-type panels are focused rather than
  duplicated.
- The Notes editor lives in `src/noteEditor/NoteEditor.tsx`. `NotesPanel` and the browser's
  `panels/browse/BrowserEditCard.tsx` both render it; put browser-only differences in the
  latter.
- `src/styles/tokens.css` is authoritative. Production UI uses `var(--token)` only, no raw
  colors. Desktop-only APIs stay behind `src/platform/` adapters.
- The platform adapter resolves the backend asynchronously (`resolveBackend`), restarts it,
  reveals paths, owns the browser session token (`canLogin`, `getSessionToken`,
  `setSessionToken`), and exposes desktop-only restore (`canRestoreBackups`,
  `restoreBackup`). The client receives the resulting `baseUrl` and `authToken`; the
  browser keeps `/api` plus the Vite proxy. Panels never learn about sidecars or Tauri.
- The auth gate fetches `/v1/auth/config`, probes `/v1/auth/me`, and only shows
  `LoginScreen` when hosted login is enabled and no usable token exists. Browser sessions
  store only the raw token in localStorage; the desktop uses its launch token and never
  shows login. A session 401 clears the token and returns to login.
- The typed event bus includes `library.changed` (after imports, for panel refresh),
  `decks.changed` (deck tree refresh), `review.requested` (shell focuses/adds Review and
  resets the stream to all decks), `review.scopeRequested` (Study Now scopes the stream to
  a deck and focuses Review),
  `editor.detachRequested` (the browser's embedded card editor asks the shell for its own
  Notes split pane), `statistics.visibilityChanged` (Settings changed the visible graph
  set), `overview.deckRequested` (a deck row was clicked; the shell scopes and focuses
  the Overview panel), `transfer.exportRequested` / `transfer.exportIntent` (a pane asks
  the shell to open or update the Transfer panel at an export scope),
  `browse.selectionChanged` (the Browser's selected note IDs, for the Transfer export
  scope), and `status.hint` (one-line contextual help for the status
  bar; null clears it).
  Panels never open other panels directly.
- Dialogs must not carry Help buttons. Use the shared `HelpButton` (`?`): it emits
  `status.hint` on hover/focus and opens the matching online topic with
  `platform.openExternal`. Help topics live in `docs/help/` and are resolved by
  `src/shell/help.ts`.

## Testing

- Backend: pytest. `tests/` holds health/snapshot/architecture tests; add
  `tests/integration/` for database and HTTP flows and `tests/unit/` for pure logic. The
  fsrs store contract test is the gate for the persistence adapter.
- Identity tests: password hashing/strength, fixed-window rate limiting, email
  normalization, register/login/me/logout, duplicate/weak/inactive/expired/revoked cases,
  rate-limit rollover, reset-password revocation, local-mode rejection, migration 0008, and
  the gated PostgreSQL identity suite.
- Backup/import tests: WAL-inclusive online backups, integrity/schema, naming/listing,
  24-hour daily rule, retention, pre-migration failure aborts, maintenance API/auth,
  CSV-imported cards entering and completing a review, malformed CSV rows whose parsed
  column count differs from the header being reported and skipped, Notes JSON and Library
  JSON restore/merge, GUID and first-field matching, Update/Ignore/Duplicate, JSON
  schema-version validation, client backup methods, import-review and Settings-backup
  Playwright specs, and Rust restore name/path/rollback helpers. The packaged restore drill
  uses WebView2 debugging. Import is idempotent for unchanged content under Update.
- Scoped export tests: JSON by note GUID/ID, Browser search, exact deck, and deck + subdecks
  (including an empty subdeck), scope metadata, dependency closure (note types/prefs, deck
  ancestors, presets/settings, cards/logs, groups/profiles/sessions), unknown/deleted notes
  (422), empty scopes, collection output unchanged, scoped JSON restore/merge, full and simple
  CSV (search, note IDs, note type, delimiter, raw MC values, header-only no-match), and the
  client POST bodies.
- Graphics statistics tests: the report's API contract for every section and scope,
  deck/search filtering, all range parameters, Settings visibility storage, the six tab
  definitions and counts, every graph in its tab, range changes, Alt+Left/Right and
  drag-and-drop reordering, active-tab and per-tab order persistence, empty tabs, reload
  persistence, search narrowing, and Clear.
- Frontend: Vitest for layout, registry, events, commands, backend config, auth precedence,
  session storage, CSV headers, statistics visibility, scoped export helpers and shared
  selection/intent modules, and client token/backup plumbing; Playwright for local-mode
  flows and `pnpm workbench:e2e:auth` for hosted register/login; `cargo check`/`cargo test`,
  `pnpm desktop:smoke`, and manual WebView2 checks for the desktop shell.
  `pnpm desktop:bundle` builds the installer. Playwright is pinned to one worker because
  the suite shares one local profile and library.
- Session tests: exact ordering keys, randomization seed replay, weighted apportionment
  with per-preset caps and redistribution, ahead horizon/DST boundaries, filtered
  selection, retention precedence/conflicts, allowance unchanged by ahead/filtered at the
  claim level, idempotent retry keeps the tag, one-active-session race, and migration
  round-trip with the partial unique index.
- Timezone/DST table tests are high risk; cover IANA zones with DST, 30-minute DST, and
  non-hour offsets when scheduling code changes.
- Run the full verification sequence in `docs/tasks/slice-roadmap.md` before declaring a
  slice complete. Report exactly what was tested and what remains unimplemented.

## Documentation and repository practice

- Follow `docs/SDLC-GOVERNANCE.md` for process, quality gates, releases, risk, and change
  control. It is the authority for how work is managed.
- `docs/product/PROJECT_BRIEF.md` is canonical for requirements. Accepted ADRs in
  `docs/decisions/` (0001–0050) are not re-litigated; a correction is a new ADR. Update
  architecture docs when a contract changes; update the slice roadmap every slice.
- Keep operational guidance in this file and current work in the slice roadmap. Do not
  duplicate the governance or product brief here.
- Do not create commits, tags, or pushes unless the user asks. Never amend or rewrite
  history that already exists.
- Runtime artifacts (`__pycache__`, `.venv`, `node_modules`, `dist`, caches, `data/`) are
  not source. Lockfiles (`uv.lock`, `pnpm-lock.yaml`) are committed and updated only by
  the package managers.
