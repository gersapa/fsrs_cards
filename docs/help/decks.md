---
title: "Decks"
summary: "The Decks sidebar is the study home: All decks, Browser, Search, Study Mode, New/Learn/Due counts, pinned decks, Today buckets, and the deck actions menu."
status: "Active"
date: "2026-11-20"
---

# Decks

The **Decks** activity is the study home. It shows the deck tree, today's
queues, pinned decks, tags, and the actions that start a review or manage a
deck.

## Top actions

- **All decks** opens the Overview with no deck filter.
- **Browser** opens the full Browser.
- **Search** opens Quick Search, the compact middle-pane search.
- **More** is a placeholder for future actions.

## Study Mode

The label above the deck tree is **SRS optimized**: every queue follows the
FSRS due schedule and the normal preset limits. Exam planning is a separate
[Exam](revision-simulator.md) activity; its windows are placeholders while the optimizer is
rebuilt.

## Deck table

Each deck row shows the deck name and its **New**, **Learn**, and **Due** counts.
The counts include the deck's subdecks. Click a count to start that queue, or
open **Overview → Study Now** for the deck. The deck rows can be reordered and
nested; use **Organize decks** in the top menu to show the drag handles.

The **⋯** menu above the tree holds:

- **Open Overview panel**
- **New deck**
- **Organize decks**
- **Collapse all sections** and **Expand all sections**
- **New column**, **Learn column**, and **Due column** toggles

## Deck actions

Right-click a deck row to open **Actions for &lt;deck&gt;**:

- **Pin deck** / **Unpin deck** — keep the deck in the Pinned section.
- **Rename**
- **Options** — open the deck's preset and limit options.
- **Open in Browser**
- **Open deck summary**
- **Export** and **Import** — deck archives.
- **Delete**
- **Reset deck** — not implemented yet.
- **Help** — this page.

The top menu also has **New deck**. A deck name may use `Parent::Child` to
create a nested deck. The note editor's **Card properties → Deck** and the Browser's
**Cards → Change Deck…** show the same searchable deck picker; its **New deck…** action
creates a deck and returns to the picker with it selected. Closing the editor's picker
returns to **Card properties** on the Deck row.

## Pinned decks and Today

**Pinned** holds the decks you pin from the deck actions menu. **Decks** is the
full tree. **Tags** lists the library's tags.

**Today** has six buckets: **All due**, **Due today**, **Overdue**, **Added**,
**Edited**, and **Studied**. All due is Due today plus Overdue. Added, Edited,
and Studied cover today and the previous study day. Click a bucket to filter the
study scope; right-click one and choose **Open in Browser** to see the matching
cards.

## Deck options

**Options** opens the deck's preset and limit panel. The top bar selects the
preset, saves the preset, and offers **Add preset**, **Clone preset**, **Rename
preset**, **Remove preset**, and **Save to all subdecks**. Presets are shared:
saving a preset updates every deck that uses it. The sections are Daily Limits,
New Cards, Lapses, Display Order, FSRS, Importance, Burying, Timers and Auto
Advance, Advanced, Audio, and Easy Days. The panel's **?** opens this page.

**Timers and Auto Advance** can reveal the answer or rate the card after the question
or answer seconds. **Show Reminder** only displays a reminder and waits: it never
reveals the answer or rates the card, and a multiple-choice card never reveals itself
on a timer.

**Display Order** drives the queue for a review scope with exactly one deck (no tag,
group, explicit cards, query, or RSD). **New card gather order** picks which new cards
enter the daily allowance; **New card sort order** orders that block. **New/review
order** and **Interday learning/review order** place new cards and cards whose learning
step was scheduled on an earlier day before, after, or mixed into reviews. **Review sort
order** orders review cards by due date, deck, interval, difficulty, retrievability,
random, or added order. Importance stays the primary key, so each preset key orders
within importance bands. A multi-deck or filtered set keeps the session's normal
category/importance order. A started session keeps the values resolved when it began.

**Burying** hides the other cards of the same note after the first grade of a study day.
**Bury new siblings**, **Bury review siblings**, and **Bury interday learning siblings**
each cover one class; all three are off by default. The graded card is never buried,
cards from other notes are untouched, and a buried card returns on the next study day.
Undoing the review that hid the siblings unburies exactly those cards, while a card you
buried yourself stays buried.

**Learning steps** and **Relearning steps** take durations such as `1m`,
`10m`, `1h`, or `1d`, separated by spaces or commas (`10m 2h` and `10m, 2h`
are the same). A blank field means no steps.

**New cards ignore review limit** is on by default: the new and review allowances stay
independent. Turn it off to cap a deck's new cards at its remaining review slots for the
day, so the deck introduces no new cards once that review allowance is used up. The cap
is decided when a session or queue is planned; it never rejects a card already planned.

**Daily Limits** has three scopes. **Preset** edits the shared preset limits and
is saved by **Save preset**. **This deck** sets persistent overrides for just
this deck (blank inherits the preset) and saves this deck's limits together with
its retention override and branch importance through
**Save deck settings**. **Today
only** sets a total cap for the current study day only; it is ignored when the
study day advances, and **Save today's limits** saves or clears it. A limit
resolves today-only → deck → preset and applies to the card's own deck. Studying
a deck that includes its subdecks also caps the whole set at that deck's limits,
while each subdeck's own limit still caps its share.

**Limits start from top** is off by default. Turn it on so studying a subdeck
also obeys every higher-level deck's daily limits (the minimum along the chain),
instead of only the selected subdeck's own limit. It never lowers a deck's own
limit; it adds the higher-level caps on top.

**FSRS** shows desired retention with **Preset** and **This deck** tabs.
**Preset** edits the shared value and is saved by **Save preset**. **This deck**
sets a deck-only override; blank inherits the saved preset, and the override is
saved with the deck's daily limits and branch importance by
**Save deck settings** in Daily Limits. FSRS parameters, optimization, and the
reschedule option remain visible in both scopes.

**Reschedule cards on change** is off by default. When on, saving a new desired
retention or optimizing the preset offers to replay every review card that uses
the preset and update its due date. The confirmation shows how many review cards
are covered and which cards are skipped; the run can be cancelled between
batches and keeps the cards it already finished. Only review-state cards are
replayed: new and learning cards are left alone, and suspended or buried review
cards are skipped. The reschedule writes no review entries and cannot be undone
as a whole; use the per-card Reschedule or Reset actions for individual
corrections.

## Importance

**Branch importance** (1.0–9.9, default 5.0) weights a first-level subdeck among its
sibling branches. The deck you are studying uses its own value only when you study its
parent; cards directly in the studied deck use the neutral 5.0. It composes with a card's
importance value only in a scope with exactly one deck and no tag, group, query, or
explicit-card filter; other scopes and weighted sets use the card value alone. It is
saved with **Save deck settings**. A deck carries no default importance tier: a card with
no card-level tier uses its note's importance, then **c**. See [Settings](settings.md) for
the three global labels and values, [Browse](browse.md) for the bulk note/card action, and
[Review](review.md) for per-card overrides.

## Deck summary

**Open deck summary** opens a compact panel with the deck's New, Learn, Due, and
maturity counts and a **Study Now** action. It reads the same counts as the deck
row and the Today buckets.

## Starting and resuming study

- **New**, **Learn**, and **Due** start the corresponding queue in
  [Review](review.md).
- **Overview → Study Now** starts the selected deck. For a tag or query
  summary, **Study Now**, **Forced**, and **Cram** review the matching cards ad
  hoc without creating a session.
- With the Overview pane active, **Space** or **Enter** runs its **Study Now**
  action. Clicking a deck, tag, or **All decks** row moves focus into the Overview,
  so the key works without clicking the pane first. When the Overview is shown
  as Review's summary inside Focus or Theater, **Study Now** and **Open review**
  resume Review in that same mode; Escape closes the mode and leaves the normal
  Overview.
- **Session history** lists paused and ended sets; open it from the Review
  sidebar to resume or inspect them.

The **?** beside the deck menu opens this page. The deck actions menu also has a
**Help** entry.

Related help: [Review](review.md), [Session history](history.md),
[Browse](browse.md).
