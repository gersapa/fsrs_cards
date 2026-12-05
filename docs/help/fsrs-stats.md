---
title: "FSRS Stats"
summary: "FSRS Stats reports short-term Today and true-retention tables, the FSRS summary, and the Steps Stats recommendation for one preset or the whole collection."
status: "Active"
date: "2026-12-03"
---

# FSRS Stats

**FSRS Stats** reproduces the fsrs4anki-helper report: the **Today** table, the true
**Retention** table, the **FSRS Stats** summary, and the **Steps Stats** table with its
recommendation. It reads the first learning review of each card, follows the next one or
two reviews, and describes how well short delays are remembered.

It is read-only: it never changes cards, presets, or review history. Applying a
recommendation stays a manual edit in Deck Options.

## Opening and enabling it

Open the window from the **Statistics** activity's sidebar or the command palette. On
first use, enable **Settings → Scheduling tools → Steps stats**; the window shows an
enable hint while the setting is off.

## Scope

Choose **This preset** or **All presets (collection)**.

- **This preset** covers every card currently assigned to the selected preset — the
  preset the scheduler reads.
- **All presets (collection)** pools every card. Because the fit needs one forgetting
  curve and one retention target, it uses the **default preset's** FSRS parameters and
  desired retention as the basis, and the desired-retention input starts at that value.
  A collection-wide recommendation applies to no single preset; switch to a preset scope
  before changing learning steps.

The **Steps range** (**Last month**, **Last year**, **All time**) applies to the Steps
Stats table only. The Today, Retention, and FSRS Stats sections have fixed windows
(today, yesterday, last week, last year, or all time) like the original report.

Only reviews written by this app are counted. An imported Anki collection has no native
review history here, so a fresh library shows **N/A** until enough reviews exist.

## Today

Three columns — past day, past week, and past month — show:

- **True retention** — the pass rate on cards in the Review state at least one study day
  after their previous review (elapsed ≥ 1 day here); learning, relearning, and same-day
  reviews are excluded.
- **Supermature rate** — the same, restricted to cards reviewed after 100 days or more.
- **Passed reviews** and **Flunked reviews** — every review in the window, rating Again
  counting as flunked.
- **New cards learned** — cards that graduated from new into review.
- **Cards relearned** — cards that completed a relearning step.

## Retention

Rows are **Today**, **Yesterday**, **Last week**, and **Last year**. Each row splits
reviews of cards in the Review state at least one study day after their previous review
into **Young** (under 21 days), **Mature** (21 days or more), and **Total**, with pass,
fail, and retention for each. Learning, relearning, and same-day reviews are excluded.
**Learned** and **Relearned** count the cards that graduated in that window.

## FSRS Stats summary

- **Studied cards** — cards with an FSRS memory state, excluding suspended cards.
- **Total review time** — time spent reviewing those cards.
- **Knowledge acquisition rate** — cards remembered per hour of review, the ratio of
  estimated current knowledge to review time.

## The Steps table

Rows are grouped by the first rating of the card's first learning review:

- **Again**, **Hard**, and **Good** — the next review's delay and recall.
- **Again Then Good** and **Good Then Again** — the third review's delay and recall.
- **Lapse** — every review-state **Again**, followed by the next review, under
  **Relearning**.

The columns are:

- **R̄1–R̄4** — average recall in each quarter of the samples, sorted by delay.
- **T25 / T50 / T75** — the delay at the 25th, 50th, and 75th percentile.
- **R̄** — overall average recall.
- **Stability** — the forgetting-curve stability fitted to that row's samples.
- **Reviews** — the number of samples.

A row needs at least four samples to show values; otherwise every cell is **N/A**.

## Recommended steps

**Desired retention** starts at the selected preset's own value (or the default preset's
value in collection scope) and can be edited from 0.70 to 0.98. The recommendation is
recalculated on the server for that retention.

- The first learning step is based on **S(Again)**.
- The second learning step uses the minimum of **2 × S(Hard) − S(Again)**, **S(Good)**,
  and **S(Again Then Good)**, clamped to at least **S(Again)**.
- The relearning step is based on **S(Lapse)**.
- A recommendation needs at least 100 samples for its row; below that the window asks you
  to keep the current setting. If no step is useful, it says so.

The add-on's warning applies: at most two learning steps and one relearning step can be
recommended. That does not mean you need that many, or that they are sufficient. If you
already use more steps with FSRS, change them cautiously — reducing steps can lower
retention while FSRS adapts.

## Interpretation

The original report's interpretation still applies:

- The table shows the average time you wait before rating each card next, based on the
  first rating of the day for each card in the scope.
- It also shows how well a card is remembered after each subsequent rating, on average.
- Subsequent ratings are sorted by delay and split into four groups (1 < 2 < 3 < 4); each
  first rating has its own four groups.
- The four retention averages and the overall retention are used to fit that row's
  stability.
- **T_X%** means X% of the cards with that first rating waited this long or less for the
  next rating.
- The recommended steps come from the fitted stabilities and the desired retention.

Related help: [Statistics](statistics.md), [Graphics Statistics](graphics-statistics.md),
[Decks](decks.md), [Review](review.md).
