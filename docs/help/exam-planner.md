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

- **Exam date and time** — the exam instant. The study-day boundary follows the saved
  profile calendar.
- **Daily attempt cap** — the maximum number of review attempts the plan may use each day.
  Leave it blank for no daily cap.
- **Optimizer** — **Greedy** is fast and deterministic; **Monte Carlo** searches more
  possibilities and takes longer.
- **Decks** — limit the plan to selected decks. If none are selected, every active card is
  eligible.

Choose **Create plan**. The newest plan is kept as the active advisory plan. **Replan**
rebuilds it from the current card state and marks the previous plan superseded.
**Rolling replan** does the same while subtracting the real reviews you have submitted since
the plan was created; completed reviews are never replayed.

## Reading the result

The plan lists each study day with planned actions, expected attempts, and the daily cap.
The summary shows eligible cards, total planned actions, expected attempts, weighted recall,
and the modeled difference from the no-extra-review baseline. Warnings explain modeling
limits; they are not errors.

If the card state, presets, settings, or scope changed after the plan was made, the panel
marks it **stale**. Replan or use rolling replan when you want a fresh forecast.

When the plan is fresh, **Next recommended** shows the first planned card for today that is
still eligible and not yet reviewed since the plan was made, plus today's attempt budget.

## Starting an exam-optimized session

Open **Study Mode** in the Decks sidebar. **Exam optimized** is available when the latest
plan is fresh and has an action for today, or when an exam session is already active.
Choosing it starts or resumes a session whose queue is today's plan order.

- Every attempt counts toward the plan's daily cap, including learning and relearning. The
  normal preset New/Review limits still apply; the plan does not bypass them.
- A card reviewed since the plan was made can make the plan stale. Resume the active session
  rather than starting a new one; replan when you want a fresh forecast.
- If the plan is stale, has no actions today, or its budget is used, the normal due queue
  starts instead and the status bar explains why.

Plans do not write scheduling state. If something changes later, replan explicitly; the app
never replans silently.
