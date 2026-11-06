# Browse

**Browse** is the card browser: every card in the library in one sortable table, with
Anki-style search and filters. Select **Browse** on the activity bar, then choose **Open
Browse panel** in the sidebar (the same action is in the command palette).

## Menu

The **☰ Browse** button at the left of the toolbar opens every browser command in one
place. Choose a menu on the left and an action on the right; submenus (Saved Searches,
Sort By, Columns, Editor Layout, Export, Flag, Priority, Retention) open in the same place
with a **‹ Back** row. The menu works the same in a detached window, and the row
right-click menu also stays in that window.

- **Edit** — undo/redo a drag update, select all or none, invert the selection, clear it,
  save the current search, delete the selected notes, close the pane.
- **View** — filter sidebar, Live search, Match case, Semantic search and index, saved
  searches, sort direction and column, columns, editor layout (bottom/right), show the
  editor, open it in a window, detach it to a Notes pane, cards/notes mode (soon), full
  screen (soon), zoom (soon).
- **Notes** — add, edit, edit in the Notes panel, copy, add/remove tags, mark, suspend or
  bury the note, change note type (soon), manage note types, clear unused tags (soon),
  export, find duplicates (soon), find & replace (soon), delete.
- **Cards** — review the set now, change deck, set due date, reset (forget), grade now
  (soon), reposition (soon), suspend, bury, flag, priority, retention, card info.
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

## Search

Type a query in the search box and press Enter (or **Search**). An empty query lists every
card. Terms are combined with AND unless you write `or`; parentheses group, and a leading
`-` negates a term. Quote values that contain spaces.

**Live** (the pulse icon) makes the search box type-ahead: results update about 200 ms after
you stop typing. It is off by default and remembered in this browser profile. With Live on,
an empty box still lists every card, and each automatic search resets paging and clears the
selection just like pressing Enter. Turn Live off to go back to searching only with Enter
or **Search**. Search, Clear, Live, Match case, and Semantic each carry a short tooltip;
Clear empties the box.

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
| `note:Basic` | Note type name (or key) |
| `tag:geo` | The tag or a child tag such as `geo::europe` |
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
| `prop:priority>=4` | Card priority (1–5) |
| `prop:due<=0` | Due-date difference in study days |

`*` matches any run of characters and `_` matches one character. Examples:
`deck:Spanish tag:verb -is:suspended`, `(is:new or is:learn) added:7`,
`prop:lapses>=3 prop:stability<21`.

## Semantic search

The sparkle icon turns on semantic search. Type what you are looking for in plain words —
the browser finds notes whose meaning is closest and lists all of their cards in the same
table. The closest notes come first by default, and a **Match** column shows each note's
rank and similarity percentage (`#1 · 87%`). The percentage is similarity, not a probability.
Sorting, paging, selection, drag and drop, and the card editor keep working.

Semantic search needs the local embedding model installed in Settings. The icon is
disabled with an "unavailable" tooltip when the model is missing. It is remembered in this
browser profile. Semantic mode also works with **Live**. Note fields marked **exclude from
search** are not embedded, so their text does not affect semantic matches; `field:name` in
keyword mode can still find them explicitly.

**Scope** (next to the sparkle icon) narrows what is searched before ranking: the whole
library, a deck, a tag, a note type, a card state, a flag, or a custom keyword filter using
the same search syntax. A scope chip appears below the toolbar with × to clear it. Narrowing
the scope can improve relevance by excluding unrelated notes; it never increases the number
of results. The number of notes to return (1–100, default 40), the minimum similarity, cards
per page, and the index batch size are in Settings → **Browser search**.

While the icon is on, the left filter sidebar is off: its rows dim and do not change the
query, and **Save search…** is disabled. Use **Scope** or the pinned chip instead. Turn the
icon off to filter, save a keyword search, or use the deck/tag/Today rows again. An **Open
in Browser** action from the Decks sidebar also turns semantic mode off because it carries a
keyword query.

If the semantic index is incomplete, a bar below the toolbar shows
`Semantic index: indexed/total` with **Index now**; it indexes the library in batches until
every note is covered. An empty search box lists every card, as in keyword mode.

## Pinned filter

The pin icon keeps a filter independently of the search box. Click a deck or tag (or type a
query), then press the pin. The filter moves into a **Pinned:** chip and the search box
clears; the rows stay filtered.

While a filter is pinned:

- Typing searches inside the pin.
- Clicking another sidebar filter changes the pinned scope; the search box stays free text.
- **Clear** empties only the search text; the pinned rows stay.
- The pin icon or the chip’s × unpins and returns the filter to the search box, so the rows
  do not jump; a second **Clear** widens to all cards.
- **Semantic search** uses the pinned group as its candidate set. Turn on the sparkle icon
  and type a description, and only notes inside the pin are ranked. Clearing the description
  shows the pinned rows.
- **Scope** edits the same pin, including a custom keyword filter.

The pin is remembered in this browser profile. An **Open in Browser** request from the Decks
sidebar starts fresh and clears the pin so its deck, tag, or Today query is not silently
combined with an old scope.

## Quick Search

The Decks sidebar's **Search** action opens Quick Search, a compact middle-pane list. Its
row count (1–20, default 10) and preview options are in Settings → **Quick search tool**.
In semantic mode each row shows the same rank and similarity badge as the Browser
(`#1 · 87%`) to the left of its text. The panel tells you the exact total ("Showing 10 of
47 matches"); **Show more** expands the list to 20 when you want more without leaving the
panel, and **Open in Browser** opens the full query in the Browser.

## Filters

The left sidebar mirrors the search syntax. Clicking an entry replaces the current query;
Ctrl-click appends it with AND, Shift-click appends it with OR inside parentheses, and
Alt-click appends its negation. The **Filter…** box at the top narrows the sidebar lists by
name; press Enter to open only the sections and collapsed tag/deck parents that hide a
match, shade each matched row like the selected deck, and scroll the first match to the
middle of the sidebar. Other rows keep the collapsed state you left them in. Each filter
row shows how many cards it selects; deck totals include their subdecks.

- **Saved Searches** stores named queries, also available from **Save search…** in the top
  bar. Use **Save current search** inside the section (shown next to the empty message,
  then as a dashed ＋ row) to name the committed query. Saved searches live in this browser
  profile only and can be removed with the × beside each entry.
- **Today** has All due, Due today, Overdue, Added, Edited, and Studied. All due covers
  due today plus overdue; the due buckets leave out new, suspended, and buried cards.
  A review card counts as due for its whole study day, even before its scheduled time, so
  the bucket, the deck's Due count, and the Review screen agree.
- **Flags** lists the six colors (red, orange, green, blue, yellow, white) plus No flag.
- **Card State** lists New, Learning, Review, Suspended, and Buried.
- **Decks**, **Note Types**, and **Tags** list the library's own values. Decks and tags
  are trees: `Parent::Child` names indent one level under their parent, the arrow sits
  just before the row's name and collapses a branch, and choosing a parent includes its
  descendants. Tag rows show how many notes
  carry that tag and everything below it. Hairlines separate the sidebar sections.

Section titles collapse their contents. **Saved Searches** and **Today** are always at
the top; drag any of the other five section titles (Flags, Card State, Decks, Note Types,
Tags) onto another to move it before or after that section. Alt+↑/↓ moves the focused
section too. The order is remembered in this browser profile, and dragging never reorders
the entries inside a section.

## Columns, sorting, and selection

Click a column header to sort by it, and click again to reverse the direction. **Columns ▾**
adds State, Tags, Reps, Lapses, Difficulty, Stability, Priority, Flag, Added, and Edited to
the default Sort Field / Answer / Card / Deck / Due layout; the choice is remembered in this
browser profile.

The Deck column, and the Deck fact in Card info, show the hierarchy as a breadcrumb
(`USMLE › Step1 › Cardiology`) with parent decks dimmed and the current deck bold. Hover
shows the full hierarchy; `Parent::Child` remains the form used by search, deck creation,
and import/export.

Rows carry a colored left edge for their flag, then yellow for suspended cards, then purple
for marked notes, matching Anki's precedence.

Click a row to select it, Ctrl-click (Cmd-click on macOS) to add or remove a separated row,
and Shift-click to extend the selection from the last clicked row to this one. **Select
all** selects the current page. Double-click a row (or press Enter) to load its note into
the card editor pane.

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
| Delete | Delete the selected notes, after confirmation |
| Shift+F10 or the Menu key | Open the row menu for the focused row |

Moving past the last row of a page stops there; use the pager to change pages.

### Right-click menu

Right-click a row to act on it; right-clicking a row that is not selected selects it first,
while right-clicking inside a multi-selection keeps that selection. Every action applies to
the whole selection. Sections:

- **Review set now** studies the selected cards as a bounded filtered set (ADR 0045):
  Review opens with those cards, and the set stays in Review's paused list if you leave it.
  Suspended and buried cards are skipped; a selection made only of them reports that there
  is nothing to review.
- **Edit note** opens the embedded editor; **Edit in Notes panel** opens the full editor
  (one note).
- **Suspend**, **Unsuspend**, **Bury**, and **Unbury** (an action is disabled when it would
  change nothing), **Reset cards…** (confirms first), **Set due date…** (days or a date;
  disabled when every selected card is new), **Flag** (a submenu listing each flag; the
  shared flag is checked, none when the selection is mixed), and **Card info** (read-only
  facts for one card).
- **Mark notes** / **Unmark notes** and **Create copy** (one note).
- **Export** (JSON, CSV full, CSV simple), **Find related notes**, and **Ask assistant**.
- **Delete notes…**, which asks first.

The menu also opens from the keyboard with Shift+F10 or the Menu key, and arrow keys,
Enter, Left, and Right navigate it. Escape, or running an action, returns focus to the row;
clicking elsewhere or scrolling closes it.

## The card editor pane

The browser embeds the same editor as the Notes window. It opens below the table at 60% of
the available height and always stretches to the full width of the table area. Its own top
bar carries the compact **Note | Card | Deck | New** controls, the preview swap icon,
**Dock right / Dock bottom / Hide** at the right, and an open-in-window icon in the free
space before the divider (the show/hide toggle is the pane
icon in the browser's top search row). **Dock right** moves it beside
the table (border drag changes its width); **Dock bottom** returns it below (border drag
changes its height). The selected row's note loads automatically; **New** starts a fresh
note, and **Open** picks another. The formatting tools hide behind the grab bar above the
first field until you hover or focus it. To return after hiding, click the always-visible
**pane toggle icon** in the browser's top search row (next to Columns) — it works even with
no row selected — or choose a row and use **Edit** in the selection bar.

When docked right, the fields stay on top and the **Front of the Card** / **Back of the
Card** preview moves below them, with a draggable horizontal separator. Docked at the
bottom, the preview stays beside the fields. Save before selecting another note: switching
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

The bar below the table acts on every selected card:

- **Edit** reveals the card editor pane with the first selected note loaded.
- **Suspend** and **Unsuspend** remove a card from every queue and bring it back.
- **Bury** hides a card until tomorrow.
- **Flag…** sets one of the six flags (or No flag).
- **Delete** deletes the selected notes and all of their cards, after confirmation.

The card editor below or beside the table edits the first selected card's note, including
its fields, tags, preview, type, deck, retention, and priority.

## Dragging cards

Drag a row that is part of the selection — or any unselected row on its own — onto a
sidebar row to update the whole selection:

- **Flags** sets that flag on every dragged card. Dropping on **No flag** clears it.
- **Decks** moves the affected notes to that exact deck, not its subdecks.
- **Tags** adds that exact tag to every affected note. Notes that already carry it are
  left unchanged, and nothing is removed. A parent row that only groups child tags
  (`Parent::Child`) is not a target.

Flags apply per card; deck and tags belong to the note, so every card of the affected
notes changes too. Dropping on **Today**, **Card State**, **Note Types**, **Saved
Searches**, a section title, or anywhere else does nothing.

By default a deck move asks first when it affects 10 or more cards: **Move 20 cards
(12 notes) to “Embriology”?** Choose **Move cards** to apply or **Cancel** to leave
everything unchanged. The Settings panel's **Drag and drop** section changes which drops
ask (deck moves, tag adds, flag changes) and the minimum number of cards. Drops that would
change nothing are skipped without a request.

Every drag update can be undone. The Browse toolbar's **Undo** and **Redo** buttons sit
next to the search controls, and the message after a drop carries an **Undo** link; after
an undo it carries **Redo**. Ctrl+Z undoes and Ctrl+Shift+Z (or Ctrl+Y) redoes while the
table has focus. The history keeps the last 50 drag updates in memory, so reloading the
window or replacing the panel clears it. It covers drag drops only, not the action bar or
the editor.

## Paging

The browser loads 100 cards per page. **Previous** and **Next** move through the result at
the bottom of the pane; the header shows the total number of matching cards.
