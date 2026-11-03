# Browse

**Browse** is the card browser: every card in the library in one sortable table, with
Anki-style search and filters. Open it from the magnifier on the activity bar, or with
**Add Browse panel** in the command palette.

## Search

Type a query in the search box and press Enter (or **Search**). An empty query lists every
card. Terms are combined with AND unless you write `or`; parentheses group, and a leading
`-` negates a term. Quote values that contain spaces.

**Live** makes the search box type-ahead: results update about 200 ms after you stop
typing. It is off by default and remembered in this browser profile. With Live on, an
empty box still lists every card, and each automatic search resets paging and clears the
selection just like pressing Enter. Turn Live off to go back to searching only with Enter
or **Search**.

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
- **Today** has Due, Added, Edited, Studied, and Overdue.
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

Rows carry a colored left edge for their flag, then yellow for suspended cards, then purple
for marked notes, matching Anki's precedence.

Click a row to select it, Ctrl-click to add or remove rows, and Shift-click to select a
range. **Select all** selects the current page. Double-click a row (or press Enter) to load
its note into the card editor pane.

## The card editor pane

The browser embeds the same editor as the Notes window. It opens below the table at 60% of
the available height and always stretches to the full width of the table area. Its own top
bar carries the compact **Note | Card | Deck | New** controls, the preview swap icon, and
**Dock right / Dock bottom / Window / Hide** at the right (the show/hide toggle is the pane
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

**Open in a window.** The blue window icon in the browser's top search row, or **Window**
in the editor's own top bar, opens this editor as a floating window over the browser: drag
its title bar to move it, drag the bottom-right corner to resize it, and close it with ×
or Escape to return to the browser. Opening the floating window hides the embedded pane;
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

## Paging

The browser loads 100 cards per page. **Previous** and **Next** move through the result at
the bottom of the pane; the header shows the total number of matching cards.
