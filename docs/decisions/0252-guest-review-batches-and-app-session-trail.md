---
title: "0252 — Guest review batches and an app-session trail"
summary: "Guest review batches run searched cards in the Review pane over a frozen live queue, and one app-session trail records every grade with its review mode."
status: "Accepted"
date: "2026-12-10"
---

# 0252 — Guest review batches and an app-session trail

- **Status:** Accepted
- **Date:** 2026-12-10
- **Amends:** ADR 0248 (Quick Find graded one card inline and appended it to the target
  pane's trail), ADR 0230 (the peek trail was per run, capped at 50, and reset on scope,
  ad-hoc, cram, and session transitions), and ADR 0204 (Forced did not add review cards
  that were not due yet; it now keeps reviews not reviewed today).
- **Related:** ADR 0204 (ad-hoc Standard, Forced, and Cram), ADR 0231 (Review history
  footer and side cue), ADR 0045 (review stream and sets), ADR 0164 (one-step undo).

## Context

During repetitions the reviewer needs cards that are not in the current queue: an earlier
card, a related card, or one from another deck. Quick Find (ADR 0248) searched and graded
exactly one card in isolation and appended it to a trail that reset whenever the scope,
ad-hoc queue, or session changed. The reviewer wants to search and select one or many
cards, review them in the Review pane at the current point, and return to the exact live
card, timer, queue, and scroll. A single card should resolve its mode automatically; a
batch should choose it explicitly. The trail should last for the whole app run and carry
each card's mode.

The sessionless grading endpoints, the search/preview surface, the peek surface, and the
live queue already existed. This decision adds a guest-batch layer over the live queue, a
global trail store, and a selection/preflight handoff from Quick Find.

## Decision

### Mode boundaries and nesting

Within the selected scope (deck/tag/query/group/RSD, with `include_new` respected):

- **A** = active: not deleted, not suspended, not buried.
- **D** = due now: a REVIEW card with `due < next study-day start`, or a
  LEARNING/RELEARNING card whose step is at or before now. NEW is not due.
- **N** = no review for the card in the current stored `study_day`, from any source. A card
  with no `last_review` is N; otherwise the card's last review instant is mapped through the
  stored study-day calendar.

| Mode | Definition | Limits | Writes |
|---|---|---|---|
| Standard | `A ∧ D` plus new cards within the new limit | normal claims | normal log |
| Forced | `A ∧ (D ∨ N)` | none | normal log |
| Cram | `A` | none | first of the day authoritative, later practice-only |

The modes nest: **Standard ⊆ Forced ⊆ Cram**. Cram's exclusive set is "not due and already
reviewed today."

### Forced early reviews are normal reviews

A Forced grade is a normal review, not an ahead review: it carries no `ahead` item tag,
counts in normal statistics, and bypasses the review and new daily limits at the claim
level through `bypass_limits`. It is not excluded from allowances the way ahead/filtered
logs are (ADR 0018).

The backend Forced boundary now also keeps a REVIEW card that is not due yet but was not
reviewed today: `_forced_candidates` takes the REVIEW branch when the card is due, or when
it has no review log in the current `study_day`. LEARNING/RELEARNING and NEW already match
`D ∨ N`. This is a definition change only; the request and response shapes, the OpenAPI
snapshot, and the database schema do not change.

### Single card and batch

- **One card** resolves Standard → Forced → Cram automatically by queue availability in
  the Quick Find preflight, and the resolved mode is recorded on the trail entry.
- **Many cards** require the reviewer to choose Standard, Forced, or Cram explicitly. There
  is no automatic ladder for a batch.

### Guest batch over the held live queue

Quick Find becomes a search-and-select surface. It no longer grades inline; it hands a
card-ID selection and a mode to the target Review pane through an ID-only event.

The pane runs the batch as a **guest layer** over the held live queue:

- The guest cards use the same card surface. Their grades are sessionless: Standard/Forced
  submit `session_id: null` (Forced adds `bypass_limits`), and Cram uses the Cram endpoint.
- The live queue, live state, review stream, and `review_session_items` are never mutated.
  The live clock is frozen for the whole batch; each guest card has its own clock, and
  guest time is excluded from the live card's duration.
- Cards run in the chosen mode's **server queue order**, not the selection order.
- A batch is capped at **100 cards**.
- On finish or exit the guest layer clears and the live card, clock, queue, and scroll are
  restored exactly. If the live pane is empty or completed, the batch returns the reviewer
  there.

Guards: a batch cannot start while the graded Next-card pause is active (finish it first);
peek exits before a batch starts; live queue reloads are blocked while the guest layer is
active. The guest batch is memory-only and does not survive pane or app close.

### Preflight, mode offers, and blocked cards

The preflight runs in Quick Find before it closes: it loads the chosen mode's queue for the
selection and shows eligible versus skipped counts with reasons (`not due`, `over limit`,
`reviewed today`, `suspended`, `buried`, `live card`, `missing`). The card currently on
screen is always skipped.

- When Standard skips cards, Quick Find offers **Forced**; when Forced skips cards reviewed
  today, it offers **Cram**. It also offers **Review eligible only**.
- Suspended and buried cards can be included through **Unsuspend/Unbury & include**, which
  writes the state change, re-queries the queue, and adds the newly eligible cards.
- The reviewer may **Cancel**. No handoff happens until the preflight is confirmed.
- There is **no silent fallback**: the mode on the trail is the mode the reviewer confirmed.

Cards that become blocked mid-batch (auto-bury of a same-note sibling, deletion) are
skipped and summarized; the batch does not abort unless nothing is left. A submit refused
because the card is blocked is skipped with a reason rather than resubmitted in another
mode.

### Mid-batch daily limit and undo

A `409 daily_limit_exceeded` mid-batch pauses the batch with **Continue remaining as
Forced** or **Stop**. Continuing switches the remaining cards to Forced and records Forced
for them; the already-graded cards keep their recorded mode. There is no automatic mode
switch.

Undo follows the batch state:

- **While the batch is open:** revert the log, remove the trail entry, and reinsert the
  card at its batch position.
- **After the batch closes:** revert the log and remove the trail entry, with no reinsert.
- **Cram practice-only grades** write no log and have no undo.

### App-session trail

- One **app-session** in-memory trail is shared by every Review pane and Quick Find.
- It does **not** reset on scope or deck changes, ad-hoc review, session start/pause/end,
  Cram again, pane removal, or layout reset. It clears on app close, a profile switch
  (which reloads the workbench), or the manual **Clear history** action.
- The cap is **100 entries**. The footer's `‹`/`›` arrows remain; the footer counter opens
  a **jump list** popover listing newest first with the card label, rating, mode, and time,
  plus **Current card** to return to the live card and **Clear history**.
- Every entry carries `mode: "standard" | "forced" | "cram" | null`, shown as a small chip
  in the peek banner and the jump list. The register is: session grade `null`; stream
  `standard`; ad-hoc Standard/Forced that mode; ad-hoc Cram `cram`; guest the resolved
  mode.
- The mode register is **trail-only**. A durable mode on review logs, statistics, the
  optimizer, or the planner is out of scope: it would need a column, migration, API
  contract, and consumer decisions. No schema or API change is made here.
- One global trail although two Review panes can exist is intentional: the app already
  assumes one live Review surface.

### Quick Find becomes a selector

Quick Find keeps search, preview, the card chooser, Front/Back, focus capture, and the
opened/closed pause contract. It removes the inline grade section and the trail append, and
gains multi-select, a row context menu, and the preflight. After the preflight is
confirmed, it hands a card-ID selection and mode to the target Review pane. With no target
pane it stores a pending request and emits `review.focusRequested`, so Review opens and
takes the batch. New events `review.guestBatchRequested` (`{ panelId, cardIds, mode,
label? }`) and `review.guestBatchEnded` (`{ panelId }`) carry the handoff; the former
`review.quickFindGraded` event is removed.

ADR 0059 (the assistant's human-approved write boundary) does not apply here: every guest
grade is a human review submitted through the normal review path.

## Consequences

- Removing Quick Find's inline grade changes its tests and help: Quick Find is now
  search-and-select, and the Review pane owns every grade.
- Browse and Quick Search keep their queue-replacement ad-hoc flow, but their Forced mode
  inherits the new backend boundary (a future REVIEW card not reviewed today is included).
- Auto-bury can block a same-note sibling mid-batch; the per-card re-check and skip summary
  are required.
- A guest batch is memory-only and does not survive pane or app close.
- The global trail is shared by all Review panes and Quick Find; replacing the panel or
  resetting the layout does not lose it, but reloading the app does.
- Undoing a guest grade after the batch closes changes the log and the trail but does not
  reinsert the card into the live queue.
