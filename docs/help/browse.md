# Browse

**Browse** is the card browser: every card in the library in one sortable table, with
Anki-style search and filters. Open it from the magnifier on the activity bar, or with
**Add Browse panel** in the command palette.

## Search

Type a query in the search box and press Enter (or **Search**). An empty query lists every
card. Terms are combined with AND unless you write `or`; parentheses group, and a leading
`-` negates a term. Quote values that contain spaces.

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
| `flag:0` … `flag:7` | A specific flag (0 = no flag) |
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
name.

- **Saved Searches** stores queries you name with **Save search…**. They live in this
  browser profile only.
- **Today** has Due, Added, Edited, Studied, and Overdue.
- **Flags** lists the seven colors plus No flag.
- **Card State** lists New, Learning, Review, Suspended, and Buried.
- **Decks**, **Note Types**, and **Tags** list the library's own values. Decks and tags
  are trees: `Parent::Child` names indent under their parent, the arrow collapses a
  branch, and choosing a parent includes its descendants. Tag rows show how many notes
  carry that tag and everything below it. Hairlines separate the sidebar sections.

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
**Editor / Dock right / Dock bottom / Hide** at the right. **Dock right** moves it beside
the table (border drag changes its width); **Dock bottom** returns it below (border drag
changes its height). The selected row's note loads automatically; **New** starts a fresh
note, and **Open** picks another. The formatting tools hide behind the grab bar above the
first field until you hover or focus it. To return after hiding, choose a row and use
**Edit** in the selection bar.

When docked right, the fields stay on top and the **Front of the Card** / **Back of the
Card** preview moves below them, with a draggable horizontal separator. Docked at the
bottom, the preview stays beside the fields. Save before selecting another note: switching
discards unsaved edits.

## Actions

The bar below the table acts on every selected card:

- **Edit** reveals the card editor pane with the first selected note loaded.
- **Suspend** and **Unsuspend** remove a card from every queue and bring it back.
- **Bury** hides a card until tomorrow.
- **Flag…** sets one of the seven flags (or No flag).
- **Delete** deletes the selected notes and all of their cards, after confirmation.

The card editor below or beside the table edits the first selected card's note, including
its fields, tags, preview, type, deck, retention, and priority.

## Paging

The browser loads 100 cards per page. **Previous** and **Next** move through the result at
the bottom of the pane; the header shows the total number of matching cards.
