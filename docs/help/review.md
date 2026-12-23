---
title: "Review"
summary: "Review is the study screen: show the answer, rate 1–4, undo, speak words locally, and use flags and card actions for bury, suspend, and reschedule. Importance and retention sit in Card properties."
status: "Active"
date: "2026-11-20"
---

# Review

Review shows one card at a time. Show the answer, rate it, and the next card
follows. The same panel handles the ordinary due stream, a bounded set, and a
saved session.

## Starting a review

- **Decks sidebar:** click a deck's New, Learn, or Due count to start studying
  that queue. Study Mode is **SRS optimized**: FSRS due-based queues with the
  normal preset limits. Exam planning is a separate activity; see
  [Exam](revision-simulator.md). Its windows are placeholders while the optimizer is rebuilt.
- **Overview:** **Study Now** starts the selected deck. On a tag or query
  scope, the **Forced** and **Cram** buttons review the matching cards ad hoc.
- **Browse:** select cards and choose **Review**, then **Standard**,
  **Forced**, or **Cram (practice)**. The same submenu is on each Browser
  filter-tree row and reviews only that row's set. These open a sessionless
  queue; no session appears in Session History.
- **Quick Search:** Enter reviews the selected results with Standard;
  Shift+Enter uses Forced; the context menu offers all three.
- **Command palette:** choose **Open Review**.

## Ad-hoc review

Ad-hoc actions leave a running session untouched. Review shows an **Ad-hoc
review**, **Forced review**, or **Cram** chip; **Exit** returns to the session.

- **Standard** uses today's due queue and the normal daily limits.
- **Forced** also includes all new cards, all learning/relearning not reviewed today, all
  due/overdue review cards, and all review cards not reviewed today, and bypasses the review
  and new limits.
- **Cram** includes every card in scope, even one already reviewed today. Only
  the first Cram grade of a card each study day updates the schedule; later
  grades show **Practice only — schedule unchanged** and cannot be undone.
  **Cram again** restarts the queue.

A session can be **paused** or **ended** from the Review header. Paused and ended
sets are listed in [Session history](history.md). Review opens directly on the
first card; the Overview shows the set's counts, workload, and current session.

## The card

- Review opens on the first card's question side. There is no pre-flight screen.
- **Show answer** reveals the answer. If **Settings → Study → Next card** is on,
  the graded card stays on screen after you rate it — the answer side and its
  statistics — until **Next card** (or Space/Enter) shows the following card.
  There is no blank screen between cards. The answer side shows only what the note
  type's back template renders. The stock Basic back templates repeat the question
  through `{{FrontSide}}`, then show the answer and the note's `source` after a blank
  line; remove `{{FrontSide}}` to show only the answer.
  **Ctrl/Cmd + +**, **Ctrl/Cmd + -**, or **Ctrl/Cmd + wheel** scales the card text
  (25%–400%); **Ctrl/Cmd + 0** resets it. The starting size is also in
  **Settings → Appearance → Card text size** and is remembered per profile. A note
  type with no CSS uses the app default stylesheet (ADR 0247) and starts left aligned, and
  the question and answer first lines share the card origin; the template's own CSS is
  applied after the default and can override that.
- **Typed-answer** cards show an input and compare what you type.
- **Multiple Choice** cards show the options; choose them and select **Show
  answer**.
- **Image Occlusion** cards show the masked image with the active masks hidden.
- **Home** scrolls the card back to its top and **End** scrolls to its bottom;
  **PageUp** and **PageDown** scroll it one page, and **ArrowUp** and
  **ArrowDown** scroll it a few lines, including on a past card in the history
  trail. **Ctrl/Cmd+Left** and **Ctrl/Cmd+Right** move along the history trail.
  A rating key set to an arrow keeps its rating on the live card's answer side.
  A focused text field, media player, menu, or dialog keeps the keys.
- **Inline images:** on the revealed back, a library SVG fills the answer column up to the
  visible card height; raster images keep their normal size. A back-side image — including
  a remote picture that a card link displayed — shows a zoom-in cursor and a small
  magnifier badge on hover; click it (or double-click any inline image) to open the
  floating viewer. The viewer matches the current Review window in Standard, Focus, and
  Theater and re-fits when you switch modes with O/T. Ctrl/Cmd+wheel, Ctrl/Cmd +/−, and the
  toolbar zoom; drag to pan when zoomed; close it with its × button or Ctrl/Cmd+W.
  Clicking outside it or pressing Escape leaves it open.
  Raw image-occlusion
  images, raw remote Markdown images, images inside a media link, video, and audio do not
  open.
- A field named like a **User Note** or **AI Note** renders as a labelled, tinted block
  on the card face: amber **User note**, violet **AI note**. The block appears only when
  the field has content. Front and back text share the same size, and note text is set at
  0.9× that size by the app default stylesheet (Customize it to change the ratio). A table
  too wide for the column scrolls sideways instead of crushing its cells. A fenced
  `mermaid` code block renders as an SVG diagram in the light or dark Mermaid theme
  matching the app; invalid diagram source stays visible as the original code block with a
  short error line, and diagram links open outside the app.
  Renaming the field removes the treatment; Cloze and Image Occlusion cards do not
  add the block.
- Select text on a card and right-click for the **Selection** menu: **Make quick
  note** starts Quick Note with that text in the front field, **Copy** copies just
  the selection, and **Pronounce** appears while pronunciation is enabled. Links
  and form controls keep their normal menu.
- Select text on any card field (question or answer, including cloze text, and on a
  past card in the comparison trail) and
  right-click to open the composed **Selection** menu. Its top section has the format
  controls: **Bold**, *Italic*, <u>Underline</u>, ~~Strikethrough~~, and five highlight
  swatches (red/pink, orange, yellow, green, blue). Below them are **Make quick note**,
  **Pronounce**, and **Copy**. Selecting text alone opens no popup. Clicking a format
  edits that note field and saves it immediately — the card re-renders in place while
  the reveal state, timer, and session stay as they were. On a past card the edit saves
  the same stored note and refreshes the trail entry without leaving the comparison. The selection must stay
  within one paragraph, list item, or table cell and outside links, code, math, and the
  hidden `[…]` placeholder; clicking an already-applied style removes it where exact,
  and crossings that would corrupt the Markdown are ignored. Image Occlusion, choice
  options, and typed answers keep this menu out.
- Click the card, then press **Alt+C** to copy the whole card as plain text:
  the question, then the answer. When the answer repeats the front (the stock
  Basic back does), the repeat is left out, so the front appears once. A
  multiple-choice card includes its options and, after you answer, the correct
  choices. The same works while comparing a past card in the history trail:
  **Alt+C** copies that graded card, whichever side is showing. The status bar
  confirms **Card copied**.
- A preset can show the answer timer. It is informational; the rating remains
  your choice.

## Focus and Theater

The Review header's **Focus** and **Theater** buttons change how much of the
workbench you see. **Focus** fills the app window with Review; the outer shell is
no longer visible, while the Review header stays. **Theater** opens Review in a
borderless floating window: centered, movable by its top grip, resizable from
the corner, with a dark scrim behind it. It starts at the configured maximum
width (60% of the screen by default) and 80% of the height. **Settings →
Appearance → Review theater** sets the backdrop transparency (default 30%) and
the maximum width (default 60%). Standard, Focus, and Theater share the same
card view: the card fills its surface, its note type and template sit at the
top left with the count chip at the top right, the card's state and importance
dock at the bottom left, and the timer docks at the bottom right. Past cards and
the stats sidebar keep the same layout. Neither mode pauses the session or resets
the card, answer side, typed answer, timer, queue, or saved layout.

Press **O** for Focus and **T** for Theater; press the active key again, the same
header button, or **Review: Exit focus/theater** in the command palette to
return. The modes leave no trace in the saved layout and are not restored after
a reload. Opening the note editor, Browse, or another pane from Review and
returning to it keeps the mode; the child pane itself opens normally. Escape
follows the review steps inside the mode: the answer side returns to the
question side, and the question side or a graded pause shows the Overview
summary in the same Focus surface or Theater window. **Study Now**, **Open
review**, and **Ctrl+L** (Cmd+L on macOS) return to the card without leaving the
mode. Escape on the summary itself closes the mode and leaves the normal Overview. Click the dark area
outside the Theater window, the window's close control, **T**, or the header
button to leave it. A typed answer field, an open menu or dialog, or a rating
key configured as O/T keeps its letter.

## Action bar

The primary action keeps one place and one size: **Next card** after a rating,
**Show answer** on the front, and the four ratings on the
answer side. The rating row is centered in the slim action slot and capped at
four buttons of about 120px each and 38px tall; **Next card** and **Show answer**
match the row's width and height, so the action never jumps between the front
and the back. The card's state and importance dock at the bottom left of the
action slot, and the timer docks at the bottom right. The rating labels and
intervals are centered. Three tools sit beside it:
the **flag**, the **Card properties** sliders, and the **⋯** **Card actions**
menu, in that order. **F** opens the flag palette, **P** the properties menu, **M**
the card actions menu, and **S** toggles the stats sidebar for the card on screen;
hold Alt while a rating key owns the letter on the answer side. **Card properties**
opens importance, retention, note type, card type, and deck for the card; a note
type or deck change asks first because it may take the card out of this review,
then applies immediately.

The rating hues use the style chosen under **Settings → Appearance → Grading
buttons** — **Tinted fill**, **Soft wash** (default), or **Tinted outline**. The
single **Next card** / **Show answer** action follows the same style with the
theme accent, at the same size. The choice is saved in your profile and is
independent of the color theme.

After a rating, the chosen grading button is highlighted briefly before the
next card appears. The review is saved and the next card is prepared during
that time; only showing the next card waits for the delay. Set the duration in
**Settings → Study → Grade confirmation** — default 300 ms, 0 turns the
highlight off and advances immediately, and the maximum is 2000 ms. The choice
is remembered per profile, and only the four ratings use it.

## Rating and undo

The four ratings are **Again**, **Hard**, **Good**, and **Easy**, with the
interval each would produce shown under the button. The default keys are
**1–4**; change them in **Settings → Study → Review shortcuts**. Enter and Space
also choose **Good**.

**Undo grade** (in the card actions menu) reverses the latest rating and returns
to that card. It is available while this Review pane still holds the latest
grade, including after the next card appears, and on a past card in the
comparison trail while that grade is still the card's latest review. The rating
is removed from history, statistics, session counts, and the daily allowance. A
session that the undone rating completed is reopened; a session you ended by
hand refuses the undo. There is no separate undo button; the menu keeps it out
of the way so a rating is a deliberate action.

Escape navigates the Review hierarchy. On the question side it abandons the
attempt without logging it and returns to the Overview for the scope you were
reviewing. On the answer side, Escape cancels the repetition and returns to the
question side; nothing is logged and the card's scheduling does not change; the
typed answer, choices, reminder, and timer reset, and an answered
multiple-choice card gets fresh, shuffled options. After a rating, Escape applies
the grade's queue update and returns to the Overview, just as **Next card** does;
the grade stays written. After the last card Review shows a completion screen
with **Back to Overview**. Menus, dialogs, and floating windows consume Escape
first. The Overview remembers the scope it replaced, so **Back** returns to it.

## Comparing earlier cards

The `‹` and `›` arrow buttons (centered above the sheet on a wide card, otherwise at
the bottom of the card, on both live and past cards), or the **Ctrl/Cmd+Left** and
**Ctrl/Cmd+Right** keys, step through cards you have already graded during this app run.
**Ctrl/Cmd+Left** opens the most recent answered card and moves older; **Ctrl/Cmd+Right**
moves newer and returns to the card you are currently reviewing. The oldest card stops
there. The trail appears once at least one card has been graded.

A past card opens on its answer side. Its top row keeps the kicker on the left and a
**PAST CARD** marker with its own **Front** / **Back** control on the right; the active
side is filled with the accent color, and hovering the control reminds you that
**Space** or **Enter** flips the card. Position, rating, and grading mode are not shown on the past card, and the
review header's queue counts are hidden while you compare. You cannot rate it, so
comparing never adds a review, changes scheduling, or affects the FSRS evaluation. **Escape** returns to the current card, and **Ctrl/Cmd+L** from any pane does the same — it focuses Review and jumps straight to the live card, like pressing **Ctrl/Cmd+Right** until the trail ends. Double-click an inline library
image on a past card to inspect it in the floating viewer; it stays open when you flip
the side. A long note-type name in the card header is shortened with `…`; hover it for
the full name.

The card tools stay available on a past card and target that stored card, not
the one you are reviewing: the flag, **Card properties** (importance, retention,
note type, card type, deck), and **Card actions** menu. **F**, **P**, and **M**
open them for the past card too, and **E** opens the past card's note in the
Notes editor. They behave
exactly as they do on the current card, including the confirmation before a note
type or deck change applies. **Undo grade** is available for that card's latest grade
unless it was Cram practice, a guest-batch grade, or the card was graded again later.
Changes apply immediately, and a note type or deck change returns you to the current
card because the queue reloads.

Time spent comparing is not counted in the current card's answer time, and the
question and answer auto-advance timers wait until you return.

The trail lasts for the whole app run. The trail holds the newest 100 cards and does not
clear when you change the review scope or deck, start or end an ad-hoc review, do
**Cram again**, start or pause a session, close a Review pane, or reset the layout. It
clears when you reload the app or switch profile (which reloads the app). A card
reviewed through a guest batch joins the trail like any other. Undoing a grade
removes that card from the trail.
Opening the Notes editor from Review and closing it returns to the same card with the
trail intact, including a card in a guest batch or ad-hoc queue and a past card you were
comparing. If the card was already graded, its **Next card** pause returns too, so the
queue moves only when you press Next card. Saving a note refreshes the past cards of that
note, so their front and back show the saved fields.

## Quick Find

**Ctrl/Cmd+F** opens Quick Find over any pane (ADR 0248, ADR 0252). Search by keyword or
meaning and preview a card on the right with **Front** / **Back**. Drag the divider between
the results and the preview to widen either side, or focus it and use the arrow keys;
double-click the divider to reset it. Quick Find remembers the divider position and the
window size for the active profile. Quick Find selects cards; it does not grade them.
Select one or many results with the checkbox, Ctrl/Cmd-click, Shift-click, **Space**,
**Select all card results**, or the row context menu, then review
the selection in the Review pane. The row context menu's **Preview** opens a bare floating
Preview window that matches Review's slim surface — the kicker, one white framed sheet,
and a centered **Show answer** or four-rating bar in the profile's grading-button style.
It omits Review's queue counts, card state/importance, timer, and card-tool icons; a
rating only resets the preview. **Edit card** (or double-clicking a card result)
opens its note in the editor. **Delete card** asks for confirmation, soft-deletes the
card (a note's last card takes its note with it), and refreshes the results. Closing
that editor returns to Quick Find with the same search, selection, and preview face.

Before anything is handed over, a preflight loads the chosen mode's queue and shows how many
selected cards can be reviewed and how many are skipped, with the reason (not due, over the
daily limit, reviewed today, suspended, buried, the live card, or missing). A single card
uses the first mode that can serve it — **Standard**, then **Forced**, then **Cram**; a batch
asks you to choose the mode. When Standard would skip cards you may switch to **Forced**,
and when Forced would skip cards reviewed today you may switch to **Cram**; **Review
eligible only** leaves the skipped cards out, and suspended or buried cards can be included
with **Unsuspend/Unbury & include**. **Cancel** closes the window. There is no silent mode
switch: the mode you confirm is the mode recorded.

The batch opens in the Review pane as a guest review over the card you were on. The pane
keeps your live card, queue, stream, and clock frozen, grades each searched card as a
sessionless review, runs them in the queue's server order, takes at most 100 cards, and
returns you to the exact same card, timer, queue, and scroll. **End batch** ends the batch
early. A card that becomes blocked during the batch (for example an auto-buried sibling) is
skipped and listed at the end; the batch continues unless nothing is left. If the daily
limit refuses a real grade mid-batch, Review offers **Continue remaining as Forced** or
**Stop**, and it records Forced for the remaining cards. **Undo grade** removes a guest log
and its trail entry; while the batch is open the card returns to its batch position, and
after the batch closes it does not.

If no Review pane is open, the selection is held and Review opens to take it. The card
already on screen is always skipped, and a deleted card is missing. Preview never writes,
so a suspended or buried card remains readable until you include it. Browse keeps Ctrl+F
for its own search box, and an open dialog keeps the chord too.

## Review history

**Alt+H**, or **Review history** in the card actions menu, opens the repetition
history for the card on screen. While comparing a past card, it opens that card's
history instead. Browse, Quick Search, and the note editor use the same window on
their focused card, so the columns and formatting stay identical. In **Focus** or
**Theater**, the visible card owns the chord, so Alt+H works without clicking the
card first.

The history opens as a floating window above the bottom of the Review pane, about
20px above its lower border. It does not block the card: drag it by its title bar to
move it aside, resize it from the lower edge, and keep reviewing behind it. When the
window overlaps the card, **Escape** closes the history first; a second Escape acts on
the card. Opened from Browse, Quick Search, or the note editor, it instead sits about
20px above the app window's lower border. The window re-opens at that anchored
position every time; a drag lasts for the current open only.

While it is open from Review, the window follows the card on screen: grading refreshes
the repetition you just wrote, **Next card** switches the window to the next card, and
peeking a past card switches it to that card's history. The window does not follow
cards in Browse, Quick Search, or the note editor.

Above the table, a card timeline strip shows the date the note was **Added**, the
date it was last **Edited**, and its **First review** and **Last review** study days.
Values use the same fixed-width `yyyy.mm.dd` form as the date column; a card that has
not been reviewed shows `—` for both review dates. The strip stays in the header while
the table scrolls, and the pairs wrap on a narrow window.

The first row, **Next**, describes the repetition the card is waiting on. Its
**Rep** is the upcoming counter and current lapses (`3:0` after two completed
reviews), **Date Time** is the due date with **Future** in place of the clock
time for New and Review cards — a Learning or Relearning card shows its real
due time because that step is minutes or hours away — **Type** is the state the
repetition will start in, **DR** is the card's current desired retention (the
setting the next review will use, resolved from the card, deck, or preset; hover
to see which one), **Post** counts postponements since the last review,
**Int** is the interval the last review scheduled for this repetition (a
sub-day step reads in minutes or hours; a reschedule changes **Date Time**,
not **Int**),
**Dif**/**S** are the FSRS memory values the review will start from, and **Ret**
is the expected retrievability at the due time. **Grade** reads **Future**, and
**Time** (the answer duration) is empty because that repetition has not
happened. Below it, the reviewed repetitions are newest first and show: **No**
(the one-based repetition number, with `(f)` after a failed review), **Rep**
(the repetition counter and accumulated lapses as `reps:lapses`), **Date Time**
in the timezone stored with that review, **Type** (Learning, Review, or
Relearning), **DR** (the desired retention stored with that review, with its
source on hover; a later setting change never rewrites past rows), **Grade**, **Post**
(postponements since the previous review),
**Int** (the interval the previous review scheduled — the interval the card
was on when this repetition happened; a sub-day step reads in minutes or
hours), **Dif** and **S** (the FSRS difficulty and
stability written by that review), **Ret** (the estimated retrievability just
before the answer), and **Time** (the recorded answer duration). About ten
reviewed rows are visible; older history scrolls beneath the pinned **Next**
row. The dialog is read-only and issues no writes. Dates use the fixed-width
`yyyy.mm.dd` form; the time follows in a lighter tone, separated by a gap rather than
a punctuation mark, and a `Future` placeholder takes the accent. The **Date Time**
header mirrors that two-part cell. Column widths stay the same for every card, and a
narrow window scrolls the table sideways instead of squeezing it. **DR** is a setting
(desired retention); **Ret** is the computed retrievability, so they answer
different questions: one is the target you chose, the other is the estimated
chance you would recall the card.

A dash is real absence, not a loading failure: **Time** is empty on **Next**
because that repetition has not happened, **Ret** is empty for a card's very
first review because there is no prior stability to measure recall from, and
**Int** is empty on **Next** for a card that has never been reviewed and on a
card's first reviewed row, including after a reset, because no earlier review
scheduled an interval for it.

### Forgetting curve

Below the table, the **Forgetting curve** chip expands a chart of the card's
estimated recall. It starts collapsed the first time; after that the dialog
remembers whether you left it open or closed for this profile.
**From start / Up to now** switches the range chips between the first
7 days, 30 days, or 365 days since the first review and the last 7 days,
30 days, or 365 days ending now; **All time** is the same either way, and the
initial range follows the card's age. The line is solid for the past, dashed
for the forecast, and runs from red at the lowest sampled recall through blue
at desired retention to green at 100%. A dashed line marks desired retention,
and a dashed rule shows the due date. The forecast runs to the due date and
then one scheduled interval beyond it — "if you miss it once" — with at least
a day and at most a year; an overdue card starts at today.

Hover a point to read its **Date**, **Elapsed** time since the last review,
**Retrievability**, **Stability**, and **Difficulty**. Retrievability is the
estimate at that instant. Stability and difficulty are the values the last
completed review wrote; they stay constant until the next review. At a
repetition the line jumps back to 100% with that review's new values, and the
table's **Ret** is the pre-grading estimate for the same instant. The curve is
read-only and never changes the card.

## Pronunciation

With **Settings → Study → Pronunciation** enabled, Review can speak card text with an
installed local voice. **Ctrl/Cmd + double-click** a word to hear it. To hear a phrase,
select the text and choose **Pronounce** from the **Selection** right-click menu; the
selection must stay inside one card side and at most 500 characters. Links, rating
buttons, typed-answer fields, choices, and media controls keep their normal behavior.
While the helper is
enabled, Ctrl/Cmd-clicking a link is held back so the double-click can be recognized; use
a plain click to open the link.

Generation happens on this device; nothing is sent to a service. The first word after the
app starts can take a moment while the voice loads, and a word you have already heard
plays from the local cache. **Escape** stops playback, as does showing the next card in the
pane that started it. Review panes share one audio output but own the speech they start:
another pane's card change or Escape does not interrupt yours, and a new pronunciation in
any pane takes over. Speed, language, voice, and the optional pre-playback pause are
profile-local choices. A term in **Settings → Study → Pronunciation → Custom words**
uses your supplied IPA instead of the voice's guess. If no voice is installed, the menu
item is disabled and Settings explains how to add one. See
[Pronunciation](pronunciation.md) for setup, custom words, and troubleshooting.

## Card actions menu

The **⋯** button beside the card opens **Card actions** with four tabs:

| Tab | Actions |
|---|---|
| Card | Undo grade, bury card, skip, reset card to new (review history kept), reschedule, suspend, review history, copy card ID, assistant actions, delete card |
| Note | Edit note, mark or unmark, bury note, suspend note, create a copy, copy note GUID, delete note |
| Deck | Open this card's deck options |
| Media | Audio actions are placeholders until audio playback is available |

**Copy card ID** and **Copy note GUID** copy the current card's identifier and its
note's GUID to the clipboard and report the result in the status hint. Deleting a card
deletes only that card; deleting the last card also deletes the
note. Deleting a note moves it to the Recycle Bin. **Reschedule** is disabled for
new cards because the new-card limit introduces them. While comparing a past
card, the menu targets that card. **Undo grade** is available for that card's
grade unless it was Cram practice, a guest-batch grade, or the card was graded
again later; the server still checks the card's latest review and session rules.

With the menu open, **Up** and **Down** move between enabled entries, skipping
disabled ones and wrapping through the tab strip; the first **Down** from the tabs
reaches the first enabled action. **Left** and **Right** switch tabs when the tab
strip has focus. **Home** returns to the tab strip and **End** goes to the last row;
**Space** or **Enter** runs the focused entry, and **Escape** closes the menu.
closing **Deck options** opened from this menu returns to it on the **Deck** tab.

On the **Card** tab, **U**, **B**, **K**, and **R** run **Undo grade**, **Bury card**,
**Skip…**, and **Reschedule** without arrowing to the row. The letter is underlined
only while the action is available, so a new card offers **B** and **K** but not
**R**, and **Delete card** has no key. These letters do nothing while the menu is
closed; they are the open menu's access keys, not global shortcuts.

**Skip…** asks for a number of other cards to grade first (1–1000, default 10).
The card is not graded and its due date and scheduling do not change; it simply
returns to today's queue after that many other reviews are graded today. If you
do not grade that many today, the card keeps its due date for later. Skip is
disabled in Cram and while comparing a past card.

**Alt+B** buries the current card without opening the menu; it does the same as
**Bury card** and advances the queue. It works on the question side, the answer
side, and the graded **Next card** pause; a text field, an open menu or dialog,
and another panel's focus keep the key. **E** opens the note on screen in the Notes
editor, like **Edit note**, with the caret in the first field; while comparing a
past card it edits that card's note, and if a rating key is set to E, that key
rates the live card on the answer side instead. Closing that editor
returns to Review on the same card, including when the editor was in its own
detached window. See
[Keyboard shortcuts](keyboard-shortcuts.md) for the other keys.

The flag button beside the action bar opens the flag palette on a left click and
clears the flag on a right click; **F** opens it too, and while it is open each
further **F** advances the highlight through the colors and No flag. **Space** or
**Enter** applies the highlighted choice, and **Escape** cancels. Alt+F works
while a rating key owns F. The docked meta line shows the card state and
importance label with its value; the color carries the importance meaning, so
the word "Importance" is omitted. **Card properties** (**P**) holds **Importance** and
**Retention**: Importance offers **a**, **b**, **c**, and **Use note importance**
(which clears the card override so the card inherits its note tier, then **c**),
and the picker shows where the current value comes from. Retention shows
**Inherit** when the card uses its deck or preset value. Importance is
ordering-only: changing it never reschedules the card or edits its FSRS state.

## Weighted review

The **Weighted review** panel starts a session-sized block across several decks.
Choose **Target cards**, optionally a saved profile, the within-deck order, the
randomization mode and exploration percentage, and the ahead horizon. The deck
weights set how the target is divided. Only due review cards are allocated; new
cards are excluded, and learning cards can make the final session longer than
the target. The panel's **?** opens this page.

## Summary and statistics

The Overview is the pre-flight and return point: it shows the scope, counts,
workload, and the current session's limits, target, and coverage, and hosts the
**Review ahead** control. **Study Now** starts the stream; **Open review** returns
to the cards. After a Review return, **Back** restores the previous scope. The
statistics button, or **S**, opens the card's statistics sidebar without leaving
Review; **S** again closes it. The sidebar always shows **Memory**
(retrievability, stability, difficulty, desired retention), **Next** (due and
interval), and **Repetitions** (reviews, lapses, reps, postponed).
**Performance** and **Card** are collapsed by default and remember their state:
Performance shows the correct rate and measured review times, and Card shows the
note type, card type, deck, preset, sort field, and IDs. Reviews count
review-state attempts; learning and relearning attempts are reps but not reviews.
Repetition history is in the **Review history** window (Alt+H), not the sidebar.
While comparing a past card, **S** does nothing: the sidebar and its facts belong
to the live card.

## Keyboard and help

- **Space** or **Enter** shows the answer; after the answer is shown, Enter and
  Space choose **Good**.
- **1–4** rate the card by default; the four keys are configurable.
- **Esc** closes the topmost overlay, then returns the focus to the review
  surface.
- The **?** beside the Review header opens this page. The same **?** is in the
  Card actions menu.

Related help: [Decks](decks.md), [Session history](history.md),
[Browse](browse.md).
