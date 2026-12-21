---
title: "Keyboard shortcuts"
summary: "Keys that work during review and on the Overview pane, grouped with the card, note, deck, media, and assistant actions that have no binding yet."
status: "Active"
date: "2026-12-14"
---

# Keyboard shortcuts

**Settings → Keyboard shortcuts** lists the keys that work in the Review and Overview
panes and the actions that are waiting for one. The pane is grouped so a new binding
can be added to its section without reorganizing the page. Actions listed as
**Not assigned** currently exist only in the card actions menu.

## During review

| Action | Keys |
|---|---|
| Show answer | Space or Enter |
| Rate Again / Hard / Good / Easy | The rating keys from **Settings → Study → Review shortcuts** (defaults 1, 2, 3, 4) |
| Rate Good | Space or Enter on the answer side |
| Next card after a rating | Space or Enter during the graded-card pause |
| Bury card (question, answer, or the Next card pause) | Alt+B |
| Copy card contents | Alt+C (also on a past card in the history trail; a repeated front is left out) |
| Edit note | E (also on a past card in the history trail; a rating key set to E wins on the live card's answer side) |
| Open the flag palette | F (F again advances while it is open; Alt+F while typing, or when a rating key set to F wins) |
| Open Card properties | P (Alt+P while typing, or when a rating key set to P wins) |
| Open Card actions | M (Alt+M while typing, or when a rating key set to M wins) |
| Focus mode | O (also while the inline image viewer is open) |
| Theater mode | T (also while the inline image viewer is open) |
| Scroll card to top | Home (also on a past card in the history trail) |
| Scroll card to bottom | End (also on a past card in the history trail) |
| Scroll card a page up / down | PageUp / PageDown (also on a past card in the history trail) |
| Scroll card up / down | ArrowUp / ArrowDown (also on a past card in the history trail; a rating key set to an arrow wins on the live card's answer side) |
| Review history for the card on screen | Alt+H (also in Browse, Quick Search, and the note editor) |
| Quick Find (search, preview, and select cards to review) | Ctrl+F (Cmd+F on macOS) from any pane; a modal dialog or Browse keeps the chord |
| Quick Add (Fast Add) | Ctrl+Alt+N (Cmd+Alt+N on macOS) from any pane, preview, or dialog |
| Older graded card (read-only comparison) | Ctrl+Left (Cmd+Left on macOS), or ‹ in the review card footer |
| Newer graded card / return to current | Ctrl+Right (Cmd+Right on macOS), or › in the review card footer |
| Flip a past card | Space or Enter while a past card is showing |
| Review navigation | Escape: past card → current; answer → question; question side or the graded pause → Overview, keeping Focus or Theater; on the presented Overview summary, leave the mode |

Rating keys are single characters and are kept with your profile. Change them
under **Study → Review shortcuts**; the shortcuts pane shows the configured keys.
A rating key set to F, P, or M keeps that rating on the answer side; hold Alt to
reach the card tool instead. A rating key set to O or T keeps its rating too.

Quick Find opens over the current pane without leaving Review. While it is open the
current card's timer and auto-advance wait; closing it returns the clock with the search
time removed, unless a confirmed selection starts a guest batch, which keeps the clock
frozen until that batch ends. Browse is the one pane that keeps Ctrl+F for its own search
box, and an open modal dialog keeps the chord too. A second Ctrl+F focuses Quick Find's
search field.

Quick Add uses the same freeze and adds above any dialog. Its chord is app-scoped and
ignores AltGr, so a layout's Ctrl+Alt character is never stolen; Ctrl+A remains select-all.
While it is open the card clock and auto-advance wait, saves do not move the card or reset
the answer side, and Escape closes only Quick Add. Closing returns focus, selection, and
scroll to where the window was opened. A second Ctrl+Alt+N focuses the question field.
With text selected in a Review card side or an assistant reply, the chord fills an empty
front field; the **Selection** right-click menu offers **Make quick note** with the same
text.

## Card tools

The flag, Card properties, Card actions, and card stats controls in the note editor
(including Browse's docked and floating editors) and Review share one set of keys.
Holding Alt reaches the same control while a text field or the image-occlusion
canvas has the plain key. S toggles the Stats panel during Review and opens Card
info in the editors.

| Action | Keys |
|---|---|
| Open the flag palette | F (F again advances); Alt+F while typing or in the occlusion canvas |
| Open Card properties | P; Alt+P while typing |
| Open Card actions | M; Alt+M while typing |
| Open card stats | S; Alt+S while typing |

Inside the flag palette, Left and Right move between colors and No flag, and F
advances to the next choice. Space or Enter applies the highlighted choice, and
Escape cancels. Right-clicking the flag button clears it without opening the
palette. Only one of the three menus is open at a time: its shortcut switches to
another, and a click outside closes it.

## Saving and closing

| Surface | Keys |
|---|---|
| Note editor (including a card opened from Review or Browse) | Ctrl+S (Cmd+S on macOS) |
| Note type fields, templates, or options | Ctrl+S |
| Profile dialogs | Ctrl+S |
| Fast Add | Ctrl+S (Cmd+S on macOS), saves and stays open |
| Deck options and Settings sections | Their own **Save** buttons |
| Close the focused editor or window | Ctrl+W (Cmd+W on macOS) |

Ctrl+S saves the editor that has focus and never opens the browser's Save Page
dialog. Ctrl+W runs the same close path as the window's close button; an editor
with unsaved changes asks before discarding them. When no editor owns focus,
both chords do nothing instead of closing the browser tab or window.

In the note editor's fields and in the Documents editor, **Ctrl/Cmd+A** selects
all text in the focused field, **Ctrl/Cmd+Z** undoes, and **Ctrl/Cmd+Shift+Z**
or **Ctrl/Cmd+Y** redoes. In the Documents editor the toolbar's Undo and Redo
buttons share that history too. In an active Documents preview, plain **E**
switches to the editor with the caret in the body; in edit mode **E** is
ordinary text. In the Documents editor, **Ctrl/Cmd+W** or **Esc** with focus in
the panel returns to Preview instead of closing the panel and keeps draft edits;
an open menu or dialog consumes the key first.

## Overview

| Action | Keys |
|---|---|
| Start or resume repetitions | Ctrl+L (Cmd+L on macOS) from any pane |
| Study Now | Space or Enter while the Overview pane is active; a focused button or field keeps its own key |

**Start or resume repetitions** first focuses Review when a card is already on screen —
and returns from a past card in the comparison trail to the live card — then resumes a
running set without pausing it. Otherwise it starts the last Overview
scope: a tag or other query opens a Standard ad-hoc review, and a deck or All decks opens
the ordinary stream. When the Overview is shown as Review's summary inside Focus or
Theater, the shortcut resumes Review in that same mode. A paused set is not resumed; use
**Session History** for that. An empty scope opens Review's **Nothing is due** state
rather than a forced review.

Plain Ctrl/Cmd+L belongs to the browser's address bar, so the chord works in the desktop
window. In a browser, run **Start or resume review** from the command palette instead.

The Study Now shortcut starts the same stream or ad-hoc set as the **Study Now** button.
Clicking a deck, tag, or All decks row moves focus into the Overview pane.

## Card actions

**Review history** is bound to **Alt+H** and is also in the review card menu.
With that menu open on its **Card** tab, **U**, **B**, **K**, and **R** run **Undo
grade**, **Bury card**, **Skip…**, and **Reschedule** — the letter is underlined only
while the action is available, and these keys do nothing while the menu is closed.
Reset card to new, Set due date, Suspend card, Forget card, and Delete card have
no shortcut and are listed as placeholders.

## Note actions

**Edit note** is bound to **E** during review. Mark note, Bury note, Suspend
note, Create copy, and Delete note are placeholders.

## Deck and media

Deck options and the audio actions (Replay audio, Pause audio, Audio -5s,
Audio +5s, Record own voice, Replay own voice) are placeholders.

## Assistant

Explain this card and Rewrite for clarity are placeholders.

## See also

- [Review](review.md) — the card, rating, undo, and Escape.
- [Settings](settings.md) — where rating keys and this pane live.
