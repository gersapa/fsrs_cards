---
title: "0235 — FSRS Stats: the fsrs4anki-helper report"
summary: "A read-only FSRS Stats window reproduces fsrs4anki-helper's Today, true-retention, FSRS summary, and Steps Stats sections for one preset or the whole collection."
status: "Accepted"
date: "2026-12-03"
---

# 0235 — FSRS Stats: the fsrs4anki-helper report

- **Status:** Accepted
- **Date:** 2026-12-03
- **Related:** ADR 0003 (portable storage), ADR 0019 (statistics), ADR 0059 (no direct
  assistant writes), ADR 0209 (statistics projections), ADR 0217 (statistics history via
  the note)

## Context

`fsrs4anki-helper` includes **Steps Stats**, which quantifies short-term memory from the
first learning reviews and recommends learning and relearning steps. `fsrs_cards` already
stores everything the report needs in `review_logs`: rating, `review_time`, `study_day`,
`state_before`, `card_id`, and the active `preset_id`. Presets already expose
`desired_retention`, `parameters`, `learning_steps`, and `relearning_steps`.

The add-on's stats page also shows a **Today** table, a true-retention table, and an
**FSRS Stats** summary (studied cards, review time, knowledge acquisition rate). This app
already has related graphs in Graphics Statistics, but not those exact sections; they are
now part of the FSRS Stats window. A later slice may consolidate them with the existing
statistics panels.

The add-on offers two scopes: deck (which expands to all decks sharing the deck's preset)
and whole collection. In this app, scheduling resolves the preset from `card.preset_id`
(`ContentService.resolve_card_retention`); changing a deck's preset does not rewrite its
existing cards. Preset scope therefore uses `cards.preset_id`, and collection scope pools
every card.

The add-on fits its forgetting curve with decay `-0.2` but converts stability to steps
with `-0.5`. The app uses the selected preset's FSRS-6 decay (`-w[20]`) for both, matching
the scheduler that will use the recommended steps.

## Decision

1. Add a read-only `GET /v1/stats/steps?scope=preset|collection&preset_id=&range=1m|1y|all&desired_retention=`
   endpoint and an **FSRS Stats** workbench window. It never writes cards, presets,
   settings, or review logs; applying a recommendation remains a Deck Options edit.
2. Preset scope follows the card's current `preset_id`, not `decks.preset_id` or the
   review-time `review_logs.preset_id`. Collection scope removes the preset filter and
   pools every live card. Because the fit needs one curve, collection scope uses the
   **default preset's** parameters and desired retention as its basis (reported as
   `basis_preset_name`); the desired-retention input still starts there and stays
   editable. Preset scope remains the default, because only it produces a recommendation
   that applies to one preset.
3. The Steps range applies to the anchor review: the first learning review for learning
   rows, or the failing review for relearning rows. The Today, Retention, and FSRS Stats
   summary sections use fixed windows, as in the add-on.
4. Reproduce the add-on's six sample groups: first learning Again/Hard/Good → next
   review; first learning Again→Good and Good→Again → third review; and every
   review-state Again → next review. A learning review is `state_before` in
   `(NEW, LEARNING)`; relearning anchors use `state_before == REVIEW` and rating Again.
   The repository extracts them with portable `ROW_NUMBER()` SQL; the add-on's
   `MIN(id)` bare-column query is not valid on PostgreSQL.
5. Compute the add-on's quartiles, four retention bins, and stability fit. The only FSRS
   call is the public
   `PlanningMath.retrievability_at_seconds(stability_days, seconds_elapsed, decay)`;
   the fit is a ternary search over that primitive. The recommendation inverse is a
   binary search over the same primitive, so no FSRS formula is reimplemented.
6. Compute recommendations on the server for the requested desired retention (the
   basis preset's value by default). The fitted analysis is cached per user, scope,
   preset, range, study day, and library generation; only the inverse search reruns for a
   retention edit. The Today/Retention/Summary context has its own cache key because it
   does not depend on the Steps range.
7. Implement the add-on's intended 0%/100% retention guard (suppress the recommendation)
   even though the upstream check compares a formatted percentage string to a number and
   never fires. For table rows with fewer than four samples, show N/A and use a 1-day
   stability internally, matching the add-on.
8. Add the add-on's **Today**, **Retention**, and **FSRS Stats summary** sections:
   - True retention counts review-state logs whose elapsed gap is at least one day. The
     review log stores the elapsed gap, not the prior interval, so this uses the same
     elapsed-day approximation as the existing Retention graph.
   - Supermature means an elapsed gap of at least 100 days; the threshold is returned in
     the response so the window can label it.
   - New cards learned counts distinct cards that moved from NEW to REVIEW; cards
     relearned counts distinct cards that moved from RELEARNING to REVIEW.
   - The summary excludes suspended cards, sums review time for studied live cards, and
     computes the knowledge acquisition rate as estimated current knowledge per review
     hour through the same public retrievability primitive.
9. Gate the window with the existing Settings → Scheduling tools → **Steps stats**
   toggle, which was previously a planned placeholder.

## Consequences

- No schema or migration change; the existing
  `(user_id, card_id, review_time)` review-log index and `(user_id, preset_id, …)` card
  index cover the queries.
- Only reviews written by this app count. Imported Anki history is absent, so a fresh
  library shows N/A until enough learning reviews accumulate.
- A preset reassignment moves a card's whole history into its new preset; a note-type
  change keeps history through the live note. Both follow the app's existing history
  model.
- Collection scope mixes presets, so its recommendation is diagnostic, not applicable to
  any single preset; the window says so and preset scope stays the default.
- The recommended steps are advisory and may differ slightly from the add-on because the
  decay is the preset's rather than the add-on's fixed `-0.2`/`-0.5` pair.
- True retention here uses elapsed days rather than the previous interval. The two agree
  for on-time reviews and may differ for early or late reviews; the existing Retention
  graph uses the same approximation.
