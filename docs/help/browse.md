---
title: "Browse"
summary: "Browse is the card browser: every card in the library in one sortable table, with Anki-style search and filters. Select Browse on the activity bar, then choose…"
status: "Active"
date: "2026-11-13"
---

# Browse

**Browse** is the card browser: every card in the library in one sortable table, with
Anki-style search and filters. Select **Browse** on the activity bar, then choose **Open
Browse panel** in the sidebar (the same action is in the command palette).

## Menu

The **☰ Browse** button at the left of the toolbar opens every browser command in one
place. Choose a menu on the left and an action on the right; submenus (Saved Searches,
Sort By, Columns, Editor Layout, Export, Flag, Importance, Retention) open in the same place
with a **‹ Back** row. The menu works the same in a detached window, and the row
right-click menu also stays in that window.

- **Edit** — undo/redo a drag update, select the page or all matching cards, select none,
  invert the selection, clear it, save the current search, move the selected notes to the
  Recycle Bin, close the pane.
- **View** — filter sidebar, collapse or expand all filter sections, Live search, Match
  case, Semantic search and index, saved searches, sort direction and column, columns,
  editor layout (bottom/right), show the editor, open it in a window, detach it to a Notes
  pane, cards/notes mode (soon), full screen (soon), zoom (soon).
- **Notes** — add, edit, edit in the Notes panel, copy, add/remove tags, mark, suspend or
  bury the note, change note type, manage note types, clear unused tags (soon), export,
  find duplicates, find & replace (soon), delete.
- **Cards** — review the set now, change deck (searchable picker with current and Mixed
  marks), reschedule, reset (forget), grade now (soon), reposition (soon), suspend, bury,
  flag, importance, retention, card info.
- **Go** — find, sidebar filter, card list, first/previous/next/last card, quick search.
- **Assistant** — ask, bulk edit, related notes, open the assistant, AI Inbox.
- **Help** — this guide, the keyboard shortcut list, and the command palette.

Actions that Anki has but this browser does not yet implement stay visible but disabled,
marked **soon**, with a tooltip explaining why.

### Shortcut differences

Anki's shortcuts that a web browser reserves are not bound here. Flags are **Ctrl+Alt+1–6**
instead of Ctrl+1–7; mark is **Ctrl+Alt+K**; add/remove tags are **Ctrl+Alt+T** and
**Ctrl+Alt+Shift+T**; change deck is **Ctrl+Alt+D**; suspend is **Ctrl+Alt+J**; bury is
**Ctrl+Alt+B**; card info is **Ctrl+Alt+I**; this guide is **Ctrl+Alt+H**. **Ctrl+F**,
**Ctrl+Shift+F**, **Ctrl+Shift+L**, **Ctrl+A**, **Ctrl+Z**, **Ctrl+Shift+Z**, and **Ctrl+Y**
keep their usual meaning. Ctrl+W, Ctrl+P/N, Ctrl+D/E/J/K, and other browser-reserved keys
are left to the browser; use the menu instead.

Browse is the one pane where **Ctrl/Cmd+F** focuses this pane's search box instead of
opening Quick Find; every other pane uses the chord for Quick Find (ADR 0248). When the
search box already has focus, Browse leaves the chord to the host, so the browser or
desktop shell may show its own Find.

## Search

Type a query in the search box and press Enter (or **Go**). An empty query lists every
card. Terms are combined with AND unless you write `or`; parentheses group, and a leading
`-` negates a term. Quote values that contain spaces.

**Live** (the pulse icon) makes both search fields type-ahead: results update about 200 ms
after you stop typing. It is off by default and remembered in this browser profile. With
Live on, empty fields still list every card, and each automatic search resets paging and
clears the selection just like pressing Enter. Turn Live off to go back to searching only
with Enter or **Go**. **Go**, Clear, Live, and Match case each carry a short tooltip;
Clear empties both working fields. While a new search runs, the previous rows stay visible
but dimmed and the count reads **Searching…**. With Live off, changing a field shows
**Press Enter to search** until you commit it.

There are two fields in the search form. **Search cards** takes the grammar above.
**Search by meaning** (the sparkle) takes a plain-language description. They are combined
with AND: the grammar picks the candidates and the meaning ranks them. You can fill them in
either order. An empty meaning field means no semantic search at all; there is no separate
semantic mode. If the local embedding model is not installed, the meaning field is disabled
with a tooltip. Drag the thin separator between the two fields to choose how much width
each gets; the line appears on hover, and the split is remembered in this browser profile.

**Match case** (`Aa`) is off by default and remembered in this browser profile. Off, text
terms ignore case; on, they match the stored text exactly. It applies to plain terms,
`field:`, `tag:`, `deck:`, and `note:` values, including `*`/`_` wildcards. Sorting stays
case-insensitive, and Quick Search shares the preference. Wildcards match a whole field
value (for example `Par*` matches a field that starts with `Par`), while a plain term is a
substring search.

| Term | Meaning |
| --- | --- |
| `paris` | Text in any searchable field |
| `front:paris` | Text in the named field |
| `deck:Default` | The deck or any of its subdecks |
| `deckexact:Default` | Exactly that deck path, without subdecks or substrings |
| `note:Basic` | Note type name (or key) |
| `noteexact:Basic` | Exactly that note type name or key, without substrings |
| `tag:geo` | The tag or a child tag such as `geo::europe` |
| `tagexact:heart` | Exactly that tag, without child tags or substring matches |
| `is:new` | New cards |
| `is:learn` | Learning and relearning cards |
| `is:review` | Review cards |
| `is:due` | Cards due now that are not suspended or buried |
| `is:suspended` | Suspended cards |
| `is:buried` | Cards buried for today |
| `is:flagged` | Cards with any flag |
| `is:marked` | Cards whose note carries the `marked` tag |
| `is:young` / `is:mature` | Review stability below / at least 21 days |
| `flag:0` … `flag:6` | A specific flag (0 = no flag) |
| `added:N` | Notes created in the last N study days |
| `edited:N` | Notes edited in the last N study days |
| `rated:N` | Cards reviewed in the last N study days |
| `due:N` | Cards due within N study days (0 = today) |
| `prop:reps>=2` | Property comparison (`=`, `!=`, `<`, `<=`, `>`, `>=`) |
| `prop:lapses>3` | Review lapses |
| `prop:difficulty<5` | FSRS difficulty (1–10) |
| `prop:stability>=21` | FSRS stability in days |
| `prop:importance>=b` | Resolved importance tier (`a`, `b`, or `c`) or its numeric value |
| `prop:due<=0` | Due-date difference in study days |
| `prop:interval>=10` | Scheduled interval in days (due − last review) |
| `prop:retention>=0.85` | Effective desired retention, as a fraction |
| `prop:last_review<=30` | Days since the last review |
| `prop:postpones>=1` | Explicit postponement count |
| `prop:last_day>=2026-01-01` | Last review study day, as an ISO date |
| `prop:due_day<=2026-06-30` | Due study day, as an ISO date |

`*` matches any run of characters and `_` matches one character. Examples:
`deck:Spanish tag:verb -is:suspended`, `(is:new or is:learn) added:7`,
`prop:lapses>=3 prop:stability<21`. Saved searches that still use `prop:priority` keep
working for one release; it is read as importance.

`tag:` looks only at note tags. A bare word or `field:name` searches field text; `tag:`
never does. A tag term matches the tag or one of its child tags (`geo::europe`); it does not
match arbitrary substrings inside a longer tag name. Use `*`/`_` when you want that, for
example `tag:*heart*`, or use `tagexact:heart` for only the exact tag. If no tag matches,
the result is zero even when a card's field contains the text. The Tags sidebar count is a
**note** count, while the Browser table is one row per **card**; a tag on two notes can
therefore show more than two rows when those notes generate several cards.

`due:N` and `prop:due` compare the stored due study day. A new card's stored due is the
day it was added, so add `-is:new` (as the Today buckets do) to leave unstudied cards out.
A new card is never due or overdue.

## Search by meaning

Type a plain-language description in the **Search by meaning** field (the sparkle). The
browser ranks the notes that match the grammar by meaning and lists all of their cards in
the same table. The closest notes come first by default, and a **Match** column shows each
note's rank and similarity percentage (`#1 · 87%`). The percentage is similarity, not a
probability. Sorting, paging, selection, drag and drop, and the card editor keep working.

The two fields combine with AND: the grammar picks the candidates, then the meaning ranks
within them. Fill them in either order; `deck:Biology` in Search cards plus "cardiac valve"
in Search by meaning finds the best Biology notes for that concept. Leaving the grammar
empty searches the whole collection; leaving the meaning empty runs no semantic search.

Semantic search needs the local embedding model installed in Settings. The field is
disabled with an "unavailable" tooltip when the model is missing; if a pinned meaning
exists, the table falls back to the grammar results and a banner explains why. The meaning
field works with **Live**. Note fields marked **exclude from search** are not embedded, so
their text does not affect semantic matches; `field:name` in the grammar can still find
them explicitly.

The number of notes to return (1–100, default 40), the minimum similarity, cards per page
(50/100/200/400/1000, default 400), the row preview delay (200–2000 ms, default 800), and
whether the index updates automatically are in Settings → **Browser search**. When the limit truncates the result, the bar below the toolbar says
“Showing the closest N of M notes”. The left filter tree stays live in every search state
and edits the grammar layer only. Use the grammar field or the tree to narrow the
candidates; the old Scope control is gone.

The index updates in the background while the app is idle and pauses for active reviews.
Saving a note updates it immediately. If the index is incomplete, a bar below the toolbar
shows `Semantic index: indexed/total` with **Manage index…**; the same action is in View →
**Semantic Index…**, and the status-bar chip opens it from anywhere. The dialog shows
coverage, the model, the estimate, and Build/Continue, Stop, Refresh, and Rebuild. A
1,000-note backlog or a changed model needs an explicit Build. An empty search box lists
every card.

## Pinned search

The pin icon keeps the whole current search independently of the two fields. Set a grammar
and/or a meaning, then press the pin. The combination moves into a **Pinned:** chip and both
fields clear; the rows stay filtered.

While a search is pinned:

- Typing in either field searches inside the pin (grammar is ANDed; the pin's meaning is
  the one active meaning).
- Clicking sidebar filters edits the pinned grammar. The tree checks show the pin only;
  the working fields remain separate.
- Clicking a saved search replaces the whole search (pin cleared).
- **Clear** empties the two working fields; the pinned rows stay.
- The pin icon or the chip’s × unpins and returns both layers to their fields, so the rows
  do not jump; a second **Clear** widens to all cards.
- Pressing the pin again while it is active absorbs the current fields into the pin, so you
  can add a grammar layer and re-pin without losing the meaning.
- While the pin carries a meaning, the Search by meaning field is disabled and shows it;
  unpin to edit it. There is one meaning per search.

The pin is remembered in this browser profile. An **Open in Browser** request from the Decks
sidebar starts fresh and clears the pin so its deck, tag, or Today query is not silently
combined with an old search.

## Quick Search

The Decks sidebar's **Search** action opens Quick Search, a compact middle-pane launcher.
It uses the same grammar and **Search by meaning** fields as Browse, side by side, with
**Aa**, **Clear**, and the **?** guide. The two fields combine with AND and there is no
semantic toggle. Quick Search is always live: results update as you type, and Enter opens or
reviews the focused card. It has no filter rows, pin, saved searches, or table chrome;
**Open in Browser** hands the full query and meaning to Browse. Its row count (1–20, default
10) and preview options are in Settings → **Quick search tool**. When a meaning is active,
each row shows the same rank and similarity badge as the Browser (`#1 · 87%`) to the left
of its text. The panel tells you the exact total ("Showing 10 of 47 matches"); **Show more**
expands the list to 20 when more are available. **Open in Browser** is always available when
a search is active, including when every result already fits, and opens both fields in the
Browser. Both result lines use the Browser's clean one-line field text, so a media link
appears as its label and an embedded image as its alt text; search and ranking still use the
stored values.

## Filters

The left sidebar is a multi-select filter builder. A plain click starts over with that row.
Ctrl/Cmd-click toggles a value into the filter; clicking it again removes it. Alt-click
toggles an exclusion, which shows as a struck-through label with a leading `−`. Values in
one section are ORed and different sections are ANDed, so
`(deck:Embryology or deck:Cardiology) (is:Review or is:Learn) -is:Suspended` means either
deck, either state, and not suspended. Shift-click selects the visible range inside the
current section from the last row you clicked; the range may span several deck or tag
branches but not two sections. A Shift-click in another section adds only that row.

The search box stays the source of truth. Typing or pasting a query updates the checks for
the terms the tree can show; anything else (bare words, `prop:` terms, an OR across
sections) stays in the box as text and is ANDed with the selection. A sidebar click
rewrites the query in a normalized order, so it may move or regroup clauses. A group
containing nested groups — such as the one the filter rows write — is kept verbatim as one
opaque clause, so facet clicks do not destroy it.

### Filter rows

The **Filter** button beside the search box shows or hides the docked filter strip. The
chevron on the strip only collapses its rows to the one-line bar; the top Filter button
hides the whole bar. The strip is a draft: it changes the search only when you press
**Apply**. **Clear** removes the active filter group and empties the rows.

Each row is `[Include/Exclude] [term] [values] [×]`. The × removes that row — any row,
including the last one. An empty builder is valid: it keeps **＋ Add row** and means no row
filter, so **Apply** with no rows removes the row-generated filter group and leaves any
typed search text alone. Click the single Include/Exclude pill
to switch polarity. Rows combine with AND; multiple values inside a categorical row are
ORed. **＋ Add row** opens a term picker; blank rows do nothing. The row cap is 10 by
default and configurable from 5 to 20 in Settings → Browser search. Only one value
checklist is open at a time: clicking another row, the search box, or the table collapses
it back to chips, and so does tabbing out of it.

The terms are:

- **Deck** — multi-value chips, a searchable indented picker, the current deck first and
  marked `(current)`, and **Include subdecks**. Every selected deck stays visible as a chip.
- **Tag** — multi-value chips, a searchable indented picker, and **Include child tags**.
  Picking Tag opens the picker automatically. It lists the library's existing tags with
  their note counts, including parent tags synthesized from `::`; with **Include child
  tags** off, only tags that notes actually carry are listed. Turning it off uses
  `tagexact:` for the selected tags; leaving it on uses `tag:`.
- **State** — New, Learning, or Review. Learning includes relearning.
- **Note type** — multi-value chips for the library's note types.
- **Suspended** and **Buried** — separate boolean rows. Buried means buried for today.
- **Importance** — a tier check (a, b, c) or a numeric minimum and maximum compared with
  the global label values.
- **Desired retention** — a percent or `0.x` value, with a `%` / `0.x` unit toggle.
- **Stability** and **Interval** — days, or short forms such as `2w`, `1m`, or `1y`.
- **Difficulty** — 1 to 10.
- **Reps**, **Lapses**, and **Postpones** — integer ranges.
- **Last review** — relative days ago or an absolute study-day range.
- **Due date** — relative days from today (negative means overdue) or an absolute date range.
- **Added** — a relative day count (`1` is today, `7` is the last 7 days) or an absolute
  start and end study-day range for when the card's note was added.
- **RSD (Recall at date)** — a target study day, then minimum and maximum recall with a
  `%` / `0.x` toggle. It estimates each card's recall on that date assuming no reviews
  between now and then. The date defaults to the active exam plan's date, or today + 30.
  Cards with no estimate (New cards) match only Exclude. There is one RSD row and it
  applies beside the search, not as a search term; the search box never shows it.

**Exclude** is the negation of the row, so for **Stability**, **Difficulty**, **Interval**,
and **Last review** a card with no value matches the exclusion. Those rows say so. The strip
keeps **one Include row per term**: a term that is already included is marked
“(already added)” and cannot be chosen again. Edit the existing row instead. Categorical
values live in one row; a range or date term is one whole interval, so narrow or widen it
by editing its minimum and maximum. An Include row plus an Exclude row on the same range is
still allowed for a “donut.” Suspended and Buried are one row each. An older saved filter
with duplicate Include rows is flagged so you can remove the extra. A cross-term OR needs a
later group builder.

Importance here is the card's resolved tier (card override, then note, then c); the
Importance column can show the note average when a
note has several cards. Desired retention is the effective policy (card, then deck, then
preset), not measured recall. Interval is the scheduled interval, not FSRS stability.

**Saved filters…** opens the manager. **Save filter** stores only the current rows;
**Save search…** in the toolbar stores the search text, meaning, and filter together. The
manager loads, renames, and deletes entries and shows a **Filter** or **Search** badge.
Names are unique and trimmed, and the list stays in this browser profile. Renaming an entry
does not change the query it stores.

If an applied filter matches no cards, the Browser says so and offers the active rows and a
clear action rather than an unexplained empty table.

Drag the thin separator between the filter sidebar and the card table to change the
sidebar width (150–480px; the default 230px and the separator itself look unchanged). The
choice is remembered in this browser profile. With the separator focused, Left/Right adjust
by 10px, Shift+Left/Right by 40px, and Home/End jump to the limits.

**Filter tree…** box at the top narrows the sidebar lists by name; press Enter to open only the
sections and collapsed tag/deck parents that hide a match, shade each matched row like the
selected deck, and scroll the first match to the middle of the sidebar. Other rows keep the
collapsed state you left them in. Each filter row shows how many cards it selects; deck
totals include their subdecks. These filter counts include suspended and buried cards
because they count the query's matches, unlike the Decks sidebar's New, Learn, and Due
workload counts.

- **Saved Searches** stores named queries, also available from **Save search…** in the top
  bar. Use **Save current search** inside the section (shown next to the empty message,
  then as a dashed ＋ row) to name the committed query. Saved searches live in this browser
  profile only and can be removed with the × beside each entry. Clicking a saved search
  replaces the filter with the whole saved query; Ctrl, Alt, and Shift do not merge it.
- **Today** has All due, Due today, Overdue, Added, Edited, and Studied. All due covers
  due today plus overdue; the due buckets leave out new, suspended, and buried cards.
  Added, Edited, and Studied cover today and the previous study day.
  A new card has never been studied, so it is never due or overdue. A review card counts
  as due for its whole study day, even before its scheduled time, so the bucket, the
  deck's Due count, and the Review screen agree. The Decks sidebar's New, Learn, and Due
  counts also leave out suspended and buried cards.
- **Flags** lists the six colors (red, orange, green, blue, yellow, white) plus No flag.
- **Card State** lists New, Learning, Review, Suspended, and Buried.
- **Decks**, **Note Types**, and **Tags** list the library's own values. Decks and tags
  are trees: `Parent::Child` names indent one level under their parent, the arrow sits
  just before the row's name and collapses a branch, and choosing a parent includes its
  descendants. **Untagged** sits at the top of Tags and selects notes with no tags
  (`-tag:*`); it has no count. Tag rows show how many notes carry that tag and everything
  below it. The whole tree is always present, and every branch can be collapsed with its
  arrow; the section stack scrolls as one column. Hairlines separate the sidebar sections.

Click a section header — the chevron or the title — to expand or collapse it. Sections
size to their content; there is one scrollbar for the whole filter stack, below the fixed
Filter tree box, and section headers stay pinned at the top while you browse a long tree. Drag
a reorderable title onto another to move it before or after that section, or use Alt+↑/↓
on the focused title. The order is remembered in this browser profile, and dragging never
reorders the entries inside a section. **Saved Searches** and **Today** stay at the top;
Flags, Card State, Decks, Note Types, and Tags are reorderable.

The `↺` button in a reorderable header clears both the typed search and the pinned filter
and shows the whole collection; it is disabled when there is nothing to clear. The `⊟`/`⊞`
button beside the Filter tree box collapses or expands every section at once, and the View menu
has the same **Collapse All Sections** / **Expand All Sections** commands. Every section
can be collapsed; the sidebar then shows only headers. The collapse state is remembered in
this browser profile. The Tags tree always covers the whole filtered collection, including
tags beyond any previous display limit.

## Columns, sorting, and selection

The table starts with the scheduling columns you need most: **Sort Field**, **Decks**,
**Importance** (label and value), **DR** (desired retention), **Due** (next repetition), **Int**
(interval), **NR** (last repetition), **1R** (first repetition), **Rep**, **Rev**,
**Lap**, **Pos** (postponed), **Ret** (retrievability), **Dif**, and **Sta**. Hover a
short header to see its full name and description. Every other column is available from
the column chooser but starts unchecked. Every column, including Sort Field, can be
removed; if none remain the table shows a **Choose columns…** empty state.

Text cells — **Sort Field**, **Back**, and the optional note-field columns — show clean,
one-line text instead of the stored source: a link displays its label, an embedded image
displays its alt text, HTML tags and entities are removed, and runs of whitespace collapse
to one space. A link that touches a word keeps them apart, so a sentence ending in `man`
immediately followed by a link to media reads `man media`. Sorting, filtering, and search
still use the stored values, so cleaning never changes which cards match or how they sort.
Use the hover preview or the editor when you want the rendered media. A note-field column
for a user note or AI note carries the same amber/violet role accent in its header and
cells; its hover preview renders the labelled note block.

Click a column header to sort ascending, again for descending, and a third time to
return to the unsorted collection order. Rows with no value always sort below rows that
have one, in both directions. No value means a dash/NULL metric, a blank text cell, zero
Rep/Rev/Lap/Pos, Flag 0, or no Easyness ratio. Real zeros keep their place: Importance,
Interval below 0.1 d, and 0% retrievability are values. A new card has no scheduled due,
so its Due cell reads — and the Due sort always puts new cards last in both directions.
The **Added** and **Edited** columns show the study day the date filters use, so a
selected date always matches the date in the cell; set the study calendar in Settings.
**RSD (Recall at date)** is available from the column chooser and starts hidden. With no
applied RSD date every cell reads — and the header carries a hint; with a date it shows two
decimal percentage places and an exact tooltip with the target date and the no-reviews
caveat. Its header sorts ascending, descending, then back to the previous order, but only
while a date is applied; clearing the date drops an RSD sort back to the previous order.
The Due value is colored by state: learning yellow, relearning orange, due today light
red/pink, and overdue red; future review cards keep the normal color. It shows one
representation at a time: right-click any header and choose **Due.date** (the default) or
**Due.days** under Due display. Date shows the calendar day; learning and relearning cards
due today show their clock time instead, and the exact date and time for any card is
in the Due cell's hover tooltip. Days shows only the relative offset. The choice is
remembered in this browser profile, and switching modes never changes the column width. Because
ascending no
longer puts never-reviewed cards first, use `is:new`, `flag:0`, or the sidebar filters to
find them. **Ret** is display-only because it changes with
the clock. Drag the thin edge at the right of a header to resize the column;
double-click it to reset, or focus it and use the arrow keys. The table keeps exact
widths, so one column never stretches the others. **Sort Field** fills the remaining
pane width by default (minimum twelve characters plus the cell padding); every other
column is at least as wide as the widest value on the current page, so nothing is
ellipsized. **Tags** and the optional note-field columns start at twenty characters and
still grow when their content is wider. A column cannot be dragged below that measured
minimum; the table scrolls horizontally instead of hiding values. Once you drag Sort
Field it stays fixed; double-click resets it to fill. Widths are remembered in this
browser profile.

Right-click any header to open the column chooser. **Fields** at the top opens a submenu
of every note field in the collection (front, back, pronunciation, and so on); checked
fields become columns immediately after Sort Field and sort by that field. The rest of
the chooser lists every scheduling column in a fixed order. The **☰ Browse** menu's View
→ Columns opens the same fixed list. The old toolbar Columns button is gone.

Two identity columns are available in the same chooser and start unchecked:
**Note GUID** is the note's stable identity and is the same on every card generated from
that note; **Card ID** is unique to the row. Both show the full value and do not sort.
Right-click one row and choose **Copy note GUID** or **Copy card ID**, or use the Copy
buttons beside them in **Card info**.

The chooser's **Pin** section freezes the clicked column and every visible column to its
left. The other columns scroll under the pinned edge, like an Excel freeze pane. **Unpin
columns** restores normal scrolling. The pin is remembered; if the pinned column is
hidden, the visible columns before it stay frozen.

**Due** shows `—` for a card you have not studied yet; otherwise it shows the due date, or
the clock time when a learning/relearning card is due today. The exact date and time
are in the cell's hover tooltip. Card info's Due fact keeps the full date, time, and
relative offset.
**Importance** shows the configured label by default — the card's resolved tier, or the
nearest label for a note average — with each card's tier, value, and source in the hover
title. Right-click any header and choose **Importance.labels** (the default) or
**Importance.values** under Importance display. The choice is remembered in this browser
profile, and the column keeps the label-mode width in both modes. **DR** shows the
effective desired
retention (card, then deck, then preset). **Int** is the days from the last repetition to
the current due date, so a reschedule changes it. **NR** and **1R** are study days. **Rev**
counts review-phase and relearning repetitions (not learning), an estimate from the
review log. **Pos** counts explicit postponements. **Dif** shows the stored FSRS
difficulty on its native 1–10 scale, up to one decimal. **Ret** is the current
retrievability. **ED** (Easyness derived) is an experimental relative score:
`(interval ÷ stability) × 10`, one decimal, no sign. A raw 350% becomes 35 and 150%
becomes 15, so it sits near the difficulty scale. It is off by default; new and
zero-stability cards show "—". Rep, Rev, Lap, Pos, and Flag still show their zero or
no-flag state as a real cell, but sorting treats those values as no value and places them
last.

Hover a row for the configured delay (200–2000 ms, default 800; Settings → **Browser
search** → **Row preview delay**) to see a 450 px-wide thumbnail of the card's answer
side, 20 px to the right of the pointer. The frame shrinks to the card's content
and is never taller than a 4:3 frame (337.5 px at full width), so short cards get a
compact window and taller content is truncated at the bottom. The deck path sits inside
the frame above the back face; the front is not repeated as a separate block, although
stock Basic templates include `{{FrontSide}}` in the back, so the question can still
appear there. If the right side of the window
has no room, the thumbnail moves below the pointer, then to its left; it never opens
above the pointer. It disappears immediately when the pointer leaves, when the card is
deleted, or when the page, a click, Escape, or the editor changes. Only one thumbnail is
ever on screen, and it never blocks the pointer.

### Reschedule

**Reschedule…** is in the right-click menu for one or several selected cards, the Cards
menu, and the Review card menu. It moves each selected non-new card to a new due day: type a
short duration from today (`1d`, `3w`, `4m`, `2.5m`, `1y`, `2y 3m`; a bare number is days,
so `3` and `3d` are the same; months are 30 days and years 365) or click a day on the
calendar. The dialog opens with the empty duration box focused; Enter applies and Escape
cancels. The `?` button explains the format and shows the selected card's current status.

Each card is classified against its own due day: a later target is **postponed**, an
earlier target is **advanced**, and the same day is unchanged. Only `due` changes; the FSRS
memory state is untouched. New cards are skipped. The **Pos** column counts postponements
only; advances are logged but not counted. Choose **Spread** to distribute a multi-card
selection evenly across an inclusive range, highest importance first. Spread is
disabled unless more than one non-new card is selected.

The **Deck** column, and the Deck fact in Card info, show the hierarchy as a breadcrumb
(`USMLE › Step1 › Cardiology`) with parent decks dimmed and the current deck bold. Hover
shows the full hierarchy; `Parent::Child` remains the form used by search, deck creation,
and import/export.

Rows carry a colored left edge for their flag, then yellow for suspended cards, then purple
for marked notes, matching Anki's precedence.

Click a row to select it, Ctrl-click (Cmd-click on macOS) to add or remove a separated row,
and Shift-click to extend the selection from the last clicked row to this one. **Select
all** selects the current page. When the result spans more than one page, **Select all N
matching** selects every matching card (up to 5,000) without changing the table's page; the
result remains one page, but every action applies to the whole selection and the pager keeps
it while moving, and the top bar's result count adds **· all N selected**. **Select none**
clears either kind. Changing the search, clearing it, or refreshing the table drops a
whole-match selection. Actions that need one visible row — edit, card info, importance, and
retention — stay disabled for a whole-match selection; flag, tags, deck, mark, suspend,
bury, reset, reschedule, delete, review, export, and change note type apply to every
selected card. Double-click a row (or press Enter) to load its note into the card editor
pane.

**Change deck** opens a searchable list of deck paths. When the action targets one card,
the picker marks that card's current deck; when the selection spans decks it shows
**Mixed decks** and marks none. The filter matches any part of a path. **New deck…**
creates a `Parent::Child` deck and reopens the picker with it selected; **Move** then
applies the change to every selected note and its cards.

### Keyboard

The table is one tab stop: Tab focuses the last focused row (or the first one), and the
arrow keys move from there.

| Key | Result |
| --- | --- |
| Up / Down | Move focus and select that row |
| Shift+Up / Shift+Down | Extend the selection from the anchor row |
| Ctrl+Up / Ctrl+Down (Cmd on macOS) | Move focus without changing the selection |
| Home / End | First / last row |
| Page Up / Page Down | Move by a visible page, one row overlapping |
| Space | Toggle the focused row |
| Enter | Open the focused row in the card editor pane |
| Escape | Clear the selection (focus stays) |
| Ctrl+A / Cmd+A | Select every card on the page |
| Delete | Move the selected notes and their cards to the Recycle Bin, after confirmation |
| Shift+F10 or the Menu key | Open the row menu for the focused row |

Moving past the last row of a page stops there; use the pager to change pages.

### Right-click menu

Right-click a row to act on it; right-clicking a row that is not selected selects it first,
and right-clicking inside a multi-selection keeps that selection. A whole-match selection is
kept too: bulk actions apply to every matching card, while single-row items such as **Edit**
and **Card info** use the clicked row or stay disabled. Sections:

- **Review** opens a submenu with **Standard**, **Forced**, and **Cram (practice)**.
  Standard opens the selected cards in the normal due queue without creating a session.
  Forced also includes every new card, every learning/relearning card not reviewed today,
  every due/overdue review card, and every review card not reviewed today, ignoring the
  daily limits. Cram includes every selected card regardless of due date; only the first
  grade of a card each study day changes its schedule, and repeats are practice only.
  Suspended and buried cards are skipped; an empty selection or scope reports that there is
  nothing to review. Leave Review with **Exit**; there is no session to resume.
- The same **Review** submenu is on every row of the Browser filter tree — Saved Searches,
  Today, Flags, Card State, Decks, Note Types, and Tags. It reviews only that row's set, not
  the current search, meaning, pin, or RSD. A saved search uses its grammar and its stored
  RSD date. Suspended and Buried state rows are disabled because the queue skips them.
- **Edit note** opens the embedded editor; **Edit in Notes panel** opens the full editor
  (one note).
- **Suspend**, **Unsuspend**, **Bury**, and **Unbury** (an action is disabled when it would
  change nothing), **Reset cards…** (confirms first), **Reschedule…** (one day or a spread
  range; disabled when every selected card is new), **Flag** (a submenu listing each flag;
  the shared flag is checked, none when the selection is mixed), and **Card info**
  (read-only facts for one card; its Due fact reads New for an unstudied card).
- **Mark notes** / **Unmark notes** and **Create copy** (one note).
- **Export** (notes table or cards table) opens the Import/Export panel with the selection as
  the scope, **Find related notes**, and **Ask assistant**. The panel owns the options, save
  dialog, and result banner. Export is note-scoped: it carries the selected notes, so the
  cards table includes every card of those notes, including sibling cards that did not match
  the filter.
- **Delete notes…**, which moves them to the Recycle Bin after an in-panel confirmation.

The menu also opens from the keyboard with Shift+F10 or the Menu key, and arrow keys,
Enter, Left, and Right navigate it. Escape, or running an action, returns focus to the row;
clicking elsewhere or scrolling closes it.

## The card editor pane

The browser embeds the same editor as the Notes window. It starts hidden when the Browser
opens; use the pane toggle in the top search row (or **Edit** in the selection bar) to show
it. To have it open with the Browser every time, turn on **Open the card editor when the
Browser opens** in Settings → **Browser editor**. That choice is kept with your account, so
it applies wherever you sign in, and hiding or showing the pane also records it. It opens
below the table at 60% of the available height and always stretches to the full width of
the table area. Its own top
bar carries the compact **Note | Card | Deck | New** controls, the preview swap icon,
**Dock right / Dock bottom / Hide** at the right, and an open-in-window icon in the free
space before the divider (the show/hide toggle is the pane
icon in the browser's top search row). **Dock right** moves it beside
the table (border drag changes its width); **Dock bottom** returns it below (border drag
changes its height). The selected row's note loads automatically; **New** starts a fresh
note, and **Open** picks another. Opening the pane focuses the first field, while later row
selections keep keyboard focus in the table. Opening the pane from a row selects that
row's card, not just its note: the **Card type** control and the flag button start on the
card you clicked.
Changing **Card type** moves the flag target to the newly previewed card. The editor's
footer carries the flag, the **Card properties** sliders, and the **⋮** **Card actions**
menu. A left click opens the six-color palette plus No flag, and a right click clears the
flag. **F** opens the palette and advances it while open (Alt+F while typing), **P**
opens Card properties, and **M** opens Card actions (Alt+P and Alt+M while typing);
**S** opens the previewed card's **Card info** (Alt+S while typing). In the palette,
Left and Right move, **Space** or **Enter** applies the highlighted choice, and
**Escape** cancels. A new note or an unsaved card shows the flag disabled. Card actions
opens the same tabbed menu as Review (Card, Note, Deck, and Media) for the previewed card,
including bury, suspend, reset, reschedule, review history, assistant, copy card ID, the
note actions, copy note GUID, and delete. The formatting tools hide behind the grab bar above the
first field until you hover or focus it. To return after hiding, click the always-visible
**pane toggle icon** in the browser's top search row (next to Columns) — it works even with
no row selected — or choose a row and use **Edit** in the selection bar.

While the pane is open, the selection/action bar below the table is hidden so the table and
pane keep its space; hide the pane (its **Hide** button or the top-bar pane toggle) and the
bar returns with the selection intact.

When docked right, the fields stay on top and the preview moves below them, with a
draggable horizontal separator; its **Front** and **Back** tabs show one face at a time.
Docked at the bottom, the preview stays beside the fields. Save before selecting another note: switching
discards unsaved edits.

**Open in a window.** The open-in-window icon in the editor's own top bar, or the blue
window icon in the browser's top search row, opens this editor as a floating window over
the browser: drag
its title bar to move it, drag the bottom-right corner to resize it, and close it with ×
or Escape to return to the browser at the same card, with its row focused and in view.
The editor's own windows — fields, card types, choose note type, preview, new deck, and
open note — open on top of the editor; the fields and card types windows cover the whole
floating window. Escape closes the topmost one first, and × or Escape ask before
discarding unsaved edits.
Opening the floating window hides the embedded pane;
closing it restores that pane if it had been open. The browser stays usable behind the
floating window.

## Actions

The bar below the table acts on every selected card. It is hidden while the card editor
pane is open and returns when the pane is hidden:

- **Edit** reveals the card editor pane with the first selected note loaded.
- **Suspend** and **Unsuspend** remove a card from every queue and bring it back.
- **Bury** hides a card until tomorrow.
- **Flag…** sets one of the six flags (or No flag).
- **Importance** offers **Set note importance** (tier a, b, or c, inherited by all sibling
  cards) and **Set card importance** (tier a, b, or c as a per-card override, the
  direct/default action), and clears an override so the card falls back to its note tier,
  then **c**.
- **Delete** moves the selected notes and all of their cards to the Recycle Bin, after confirmation. Restore or purge them from the Recycle Bin activity.

**Change Note Type…** in the row menu, or in the Notes menu, converts every selected note
to one target type. Values map by position (field 1 to field 1, and so on); the dialog
lists values that will be dropped and refuses Image Occlusion or Multiple Choice changes
the target forbids. Cards that match a target template keep their due date, FSRS state,
suspension, and review history; only card types the target adds start fresh. A card type
that drops out and later comes back — a round-trip conversion, or a template whose
conditional starts generating its card again — also restores its previous scheduling. This
is the fastest way to move a whole imported set from a duplicate type (such as “Uworld
Qbank (imported 2)”) to the type you want.

**Find Duplicates…** scans notes already in the collection for the same value in one
field. Choose a note type (it starts on the focused row's type) and a field (it starts on
the type's first field, such as `question_id` for Uworld Qbank). Values match after
Unicode normalization, whitespace collapse, and case folding; empty values are ignored.
Pick a field that should be unique per note — a shared field such as `source` groups the
whole type.

The result lists each duplicate value with its notes in columns: **Note** (the first
field, deck, cards, and tags), **Added** (the note's creation date), **Reps** (its review
count), and **Recent grades** (the last six ratings oldest to newest, such as
`3.4.2.2.3.3`, with the last grade's study day below; 1 Again, 2 Hard, 3 Good, 4 Easy).
The most-reviewed note is selected as the keeper by default, ties go to the oldest, and a
**Most studied** badge marks a strict winner. A single radio selects the version to keep;
every other copy is deleted. **Delete N duplicate copies** opens the usual delete
confirmation for exactly those notes. There is no automatic deletion and no merge of
fields or review history. Soft-deleted notes are excluded from the scan; suspended notes
are included. A long result says when only the first groups or per-group notes are shown.

The card editor below or beside the table edits the first selected card's note, including
its fields, tags, preview, type, deck, retention, and importance. Its **Card properties**
footer menu also opens searchable note type and deck pickers and a card type chooser, and
returns to the menu on the same row when they close.

## Dragging cards

Drag a row that is part of the selection — or any unselected row on its own — onto a
sidebar row to update the whole selection. A whole-match selection drags every matching
card, including rows on other pages; large drops are sent in parts of 500 ids.

- **Flags** sets that flag on every dragged card. Dropping on **No flag** clears it.
- **Decks** moves the affected notes to that exact deck, not its subdecks.
- **Tags** adds that exact tag to every affected note. Notes that already carry it are
  left unchanged, and nothing is removed. A parent row that only groups child tags
  (`Parent::Child`) is not a target.

Flags apply per card; deck and tags belong to the note, so every card of the affected
notes changes too. Dropping on **Today**, **Card State**, **Note Types**, **Saved
Searches**, a section title, or anywhere else does nothing.

By default a deck move asks first when it affects 50 or more cards: **Move 60 cards
(12 notes) to “Embriology”?** Choose **Move cards** to apply or **Cancel** to leave
everything unchanged. The Settings panel's **Drag and drop** section changes which drops
ask (deck moves, tag adds, flag changes) and the minimum number of cards (1–2,000). Drops
that would change nothing are skipped without a request.

Every drag update can be undone. The Browse toolbar's **Undo** and **Redo** buttons sit
next to the search controls, and the message after a drop carries an **Undo** link; after
an undo it carries **Redo**. Ctrl+Z undoes and Ctrl+Shift+Z (or Ctrl+Y) redoes while the
table has focus. The history keeps the last 50 drag updates in memory, so reloading the
window or replacing the panel clears it. It covers drag drops only, not the action bar or
the editor.

## Paging

The browser shows one page at a time: **50**, **100**, **200**, **400**, or **1000** cards,
chosen in Settings → **Browser search** → **Cards per page** (default 400). When a result
has more than one page, the top bar's result count reads a range such as **1–400 of 1,240**,
and **Previous** and **Next** beside it move through the result. With a single page the
count shows the total, such as **372 cards**. The pager keeps a whole-match selection
intact, and the table still shows one page. **Select all matching** is capped at 5,000
cards; for a larger set, use Transfer → Export → **Search** scope, which resolves the whole
result without loading it into the table. Only the rows visible in the table are drawn at a
time, so a large page stays responsive; scrolling draws the next rows. Keyboard movement,
selection, drag, and the hover preview work the same, and changing the page, sort, or
search returns the table to the top.
