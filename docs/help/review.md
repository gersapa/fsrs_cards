---
title: "Review"
summary: "Review is the card-by-card study screen: show the answer, rate with 1–4, undo a grade, and use the card actions menu for flags, bury, suspend, reschedule, priority, and retention."
status: "Active"
date: "2026-11-20"
---

# Review

Review shows one card at a time. Show the answer, rate it, and the next card
follows. The same panel handles the ordinary due stream, a bounded set, and a
saved session.

## Starting a review

- **Decks sidebar:** click a deck's New, Learn, or Due count to start studying
  that queue. The sidebar's Study Mode control offers **SRS optimized** and, when
  an exam plan exists, **Exam optimized**. The first start refreshes a stale or
  empty plan once and then begins; the exam mode builds its queue from today's
  plan and counts every attempt toward the plan's daily cap; the normal preset
  limits still apply. While it is active, the header shows used / allowed
  attempts and the next planned cards. With **Exam queue refresh** enabled in
  Settings, the queue adopts a fresh plan every N attempts without ending the
  session or resetting its budget (see [Exam planner](exam-planner.md)).
- **Overview:** **Study Now** starts the selected deck.
- **Browse:** select cards and choose **Review set now**. The set can be resumed
  later from Session History.
- **Command palette:** choose **Open Review**.

If an exam-optimized session crosses the study-day boundary, a grade returns a
day-change message; reopen **Exam optimized** in the Decks sidebar to roll over
into the new day's plan.

A session can be **paused** or **ended** from the Review header. Paused and ended
sets are listed in [Session history](history.md). The full review summary shows
the counts and a **Next card** button before the first card.

## The card

- **Show answer** reveals the answer. If **Settings → Study → Next card** is on,
  the graded card stays on screen after you rate it — the answer side and its
  statistics — until **Next card** (or Space/Enter) shows the following card.
  There is no blank screen between cards. The answer side shows only what the note
  type's back template renders. The stock Basic back templates repeat the question
  through `{{FrontSide}}`; remove it from the template to show only the answer.
  **Ctrl/Cmd + +**, **Ctrl/Cmd + -**, or **Ctrl/Cmd + wheel** scales the card text
  (25%–400%); **Ctrl/Cmd + 0** resets it. The starting size is also in
  **Settings → Appearance → Card text size** and is remembered per profile.
- **Typed-answer** cards show an input and compare what you type.
- **Multiple Choice** cards show the options; choose them and select **Show
  answer**.
- **Image Occlusion** cards show the masked image with the active masks hidden.
- A preset can show the answer timer. It is informational; the rating remains
  your choice.

## Rating and undo

The four ratings are **Again**, **Hard**, **Good**, and **Easy**, with the
interval each would produce shown under the button. The default keys are
**1–4**; change them in **Settings → Study → Review shortcuts**. Enter and Space
also choose **Good**.

**Undo grade** (in the card actions menu) reverses the latest rating and returns
to that card. It is available while this Review pane still holds the latest
grade, including after the next card appears. The rating is removed from
history, statistics, session counts, and the daily allowance. A session that the
undone rating completed is reopened; a session you ended by hand refuses the
undo. There is no separate undo button; the menu keeps it out of the way so a
rating is a deliberate action.

Escape navigates the Review hierarchy. On the question side it returns to the
pre-flight summary; the attempt is abandoned and nothing is logged. **Next card**
on that summary opens a fresh front for the same card. On the answer side,
Escape cancels the repetition and returns to the question side; nothing is
logged and the card's scheduling does not change; the typed answer, choices,
reminder, and timer reset, and an answered multiple-choice card gets fresh,
shuffled options. Escape on the summary and after a rating (the graded pause)
does nothing. Menus, dialogs, and floating windows consume Escape first.

## Card actions menu

The **⋯** button beside the card opens **Card actions** with four tabs:

| Tab | Actions |
|---|---|
| Card | Flag, undo grade, bury card, reset card to new (review history kept), reschedule, suspend, card info, previous card info, priority, retention, assistant actions, delete card |
| Note | Edit note, mark or unmark, bury note, suspend note, create a copy, delete note |
| Deck | Open this card's deck options |
| Media | Audio actions are placeholders until audio playback is available |

Deleting a card deletes only that card; deleting the last card also deletes the
note. Deleting a note moves it to the Recycle Bin. **Reschedule** is disabled for
new cards because the new-card limit introduces them.

**Alt+B** buries the current card without opening the menu; it does the same as
**Bury card** and advances the queue. **E** opens the current note in the Notes
editor, like **Edit note**; if a rating key is set to E, that key rates the card
on the answer side instead. See [Keyboard shortcuts](keyboard-shortcuts.md) for
the other keys.

The flag button in the card footer sets a flag directly. **Priority** and
**Retention** open their pickers inside the menu; retention shows **Inherit**
when the card uses its deck or preset value.

## Weighted review

The **Weighted review** panel starts a session-sized block across several decks.
Choose **Target cards**, optionally a saved profile, the within-deck order, the
randomization mode and exploration percentage, and the ahead horizon. The deck
weights set how the target is divided. Only due review cards are allocated; new
cards are excluded, and learning cards can make the final session longer than
the target. The panel's **?** opens this page.

## Summary and statistics

The summary card shows what is in scope and how much remains. **Next card**
starts or resumes the queue. The statistics button opens the session's side
panel without leaving Review.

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
