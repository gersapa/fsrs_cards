---
title: "Exam planner"
summary: "Build a read-only advisory exam plan from the current library with fsrs-exam-optimizer; plans never change due dates, cards, or review logs."
status: "Active"
date: "2026-11-23"
---

# Exam planner

The **Exam planner** asks `fsrs-exam-optimizer` to propose which cards to review before an
exam. The result is a forecast: it never changes a card's due date, stability, difficulty, or
review log. A fresh plan can also supply the queue for an explicit **Exam optimized** Study
Mode session.

Open it from the **Exam planner** activity, the sidebar's **Exam planner** action, or the
command palette.

## Creating a plan

- **Revision start date** — the first day you can study. The planner window runs from this
  day through the day before the exam and may span at most twelve months. The start is
  prefilled with today and cannot be in the past.
- **Exam date and time** — the exam instant. The study-day boundary follows the saved
  profile calendar; an exam before the saved day-start hour belongs to the previous study
  day.
- **Calendar** — every day in the window is a study day until you mark it off. Click a day
  to toggle it, drag across days to paint, or shift-click to paint a range. The weekday
  buttons on the left toggle every Monday, Tuesday, and so on. **Weekends off**, **Invert**,
  **Clear off days**, and **Undo** cover bulk changes. The first day is outlined in green,
  the exam day is red and cannot be selected, and the summary counts study and off days.
- **Set day caps** — switch the calendar to **Set day caps** and click a day to give it its
  own attempt cap in the inspector below the grid. A dot marks days with a cap; the input is
  disabled for off days, which are skipped.
- **Daily attempt cap** — the default maximum number of review attempts each day. Leave it
  blank for no daily cap.
- **Attempt cap by weekday** — optional caps for Sunday through Saturday. A cap replaces the
  daily cap on that weekday; blank means use the daily cap. A day cap beats both. Setting a
  weekday or day cap requires a daily cap, because the planner must fill the remaining days.
  The planner expands all three into a complete day-to-cap schedule automatically.
- **Total attempt cap** — the maximum number of review attempts across the whole plan. Leave
  it blank for no total cap.
- **Optimizer** — **Greedy** is fast and deterministic; **Monte Carlo** searches more
  possibilities and takes longer.
- **Personalize the grade model** — off by default, which uses the generic FSRS 6.6.2
  simulation profile. When on, the optimizer fits a grade model from your reset-safe review
  history. A sample below the library's sufficiency guardrail is still allowed, but the
  panel marks it **Experimental: small sample** and lists the failed counts. If the history
  is too small to fit at all, the plan falls back to the generic preset and says so. The same
  checkbox applies to **Compare policies**. **Replan** and **Rolling replan** reuse the
  stored choice.
- **Scope** — preset IDs, tags, card IDs, and excluded card IDs narrow the eligible cards.
  Values are comma-separated; leave a field blank to skip that filter.
- **Decks** — limit the plan to selected decks. If none are selected, every active card is
  eligible.

The optimizer never introduces new cards: it only schedules cards that already exist in the
selected scope. The planner always sends `include_new_cards: false`.

Choose **Create plan**. The newest plan is kept as the active advisory plan. **Replan**
rebuilds it from the current card state and marks the previous plan superseded.
**Rolling replan** does the same while subtracting the real reviews you have submitted since
the plan was created; completed reviews are never replayed.

## Reading the result

The plan lists each study day with planned actions, expected attempts, and the daily cap.
The summary shows eligible cards, total planned actions, expected attempts, weighted recall,
and the modeled difference from the no-extra-review baseline. A notice states whether the
**Generic preset** or the **personalized** model produced the forecast, with the model id,
calibration label, and source when available; warnings explain modeling limits and are not
errors. Personalized fitting is opt-in and sample-gated: turn on **Use my review history to
personalize plans** (or the comparison's own checkbox) to request it, and a small sample is
shown as **Experimental: small sample** with the counts that missed the guardrail.

If the card state, presets, settings, or scope changed after the plan was made, the panel
marks it **stale**. Replan or use rolling replan when you want a fresh forecast.

When the plan is fresh, **Next recommended** shows the first planned card for today that is
still eligible and not yet reviewed since the plan was made, plus today's attempt budget.

## Stored grade models

In the local desktop app, **Load calibration export** accepts a
`exam_calibration_observations/1` JSON file written by the calibration/readiness tool. The
planner reads its review rows in memory, fits a personalized model, and keeps only aggregate
model probabilities and counts; the review rows and card ids are not stored. Choose the
saved model in **Stored grade model** to use it for plans and comparisons. A stored model
takes precedence over the history checkbox and is reused without refitting. Loading is
unavailable in hosted/web profiles, and a sample below the guardrail is still shown as
**Experimental: small sample**.

## Comparing policies

Choose **Compare policies** to run the read-only four-policy comparison over the current
library: **No reviews**, **Regular FSRS**, **FSRS + optimized**, and **Fully optimized**. The
table shows each policy's weighted recall, attempts allowed and used, and evaluation time
allowed and used, with the primary **Fully optimized − Regular FSRS** difference and its
uncertainty. Warnings explain modeling limits.

The comparison is simulated and advisory. It is recomputed on demand, is not saved as a plan,
and never changes scheduling state. **Evaluation time** is the optimizer's compute time, not a
study-time budget; the plan's study budget is attempt-based.

## Using a strategy as the active plan

After comparing, choose a strategy and select **Use as active plan**. **No reviews** is not
offered because it has no study schedule. The app re-evaluates the chosen strategy from the
current library and makes it the plan Study Mode follows; the previous plan is superseded.
**Replan** and **Rolling replan** keep the chosen strategy.

For a multi-rollout comparison the daily schedule in the table is the first evaluation
rollout, while attempts are averaged across rollouts. The activated plan is a fresh
evaluation, so it can differ from the comparison if the library changed in between.

## Starting an exam-optimized session

Open **Study Mode** in the Decks sidebar. **Exam optimized** is available when an exam plan
exists. Choosing it starts or resumes a session whose queue is today's plan order.

- On the first start, if the latest plan is stale, has no action for today, or has used its
  attempt budget, the app performs **one rolling replan** and then starts. If you enable
  **Exam queue refresh** in Settings, the app can also refresh the running queue in place; see
  below. Without that setting, nothing refreshes in the background while you review. If the
  refresh fails, the normal due queue starts and the status bar explains why.
- While the session is active, the Study Mode header shows attempts used / allowed, the
  remaining count, and the next planned cards.
- Every attempt counts toward the plan's daily cap, including learning and relearning. The
  normal preset New/Review limits still apply; the plan does not bypass them.
- A card reviewed since the plan was made can make the plan stale. Resume the active session
  rather than starting a new one; if **Exam queue refresh** is enabled, the queue is refreshed
  from your latest reviews without ending the session.
- If the study day changes, the active session is ended and a new session starts from the
  refreshed plan. If a review is submitted right at the boundary, the status bar asks you to
  reopen **Exam optimized** to roll over.

Plans do not write scheduling state. Replanning creates a new app-owned plan snapshot; it
never changes a card's due date, stability, difficulty, or review log.

## Automatic rollover (optional)

Settings → Study → **Exam session rollover** enables automatic handling when a review crosses
the study-day boundary. The app ends the expired exam session, refreshes the plan once when it
is stale or empty for today, and starts today's exam session. It never refreshes just because
the attempt budget is used. The rejected grade is not replayed, so the card stays unreviewed.
When the setting is off, the status bar asks you to reopen **Exam optimized**.

## Automatic queue refresh (optional)

Settings → Study → **Exam queue refresh** keeps an active **Exam optimized** queue aligned
with your latest reviews. Every N attempts (10 by default) or after the current plan is 20
minutes old, the app builds a fresh plan and adopts its card order into the same session.

- The session id, daily attempt cap, and cumulative used count do not change, so the header
  continues to show the same budget window. The refresh never grants extra attempts.
- If the budget is used, the study day changes, the new plan has no usable cards, or another
  plan change wins, the app keeps the current queue and shows a short explanation.
- A refresh never drops the card on screen. Reviewed cards stay reviewed and skipped cards
  stay skipped.
- The setting is profile-local and off by default. Closing the workbench stops refreshes;
  nothing runs in the background.
