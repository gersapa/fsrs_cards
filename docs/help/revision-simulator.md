---
title: "Exam"
summary: "The Exam activity holds two windows: Revision Simulator and Revision Scheduler. Both are placeholders while the optimizer library is rebuilt; neither runs a simulation or writes your library."
status: "Active"
date: "2026-11-30"
---

# Exam

The **Exam** activity replaces the former Revision simulator icon. Its sidebar lists two
windows:

- **Revision Simulator** — will explore forward and backward revision scenarios against an
  exam date.
- **Revision Scheduler** — will turn a scenario into a dated study plan.

Selecting Exam opens the Simulator window by default. Use the sidebar buttons to switch to
the Scheduler.

## Current status

Both windows are placeholders. The optimizer library was reset to a blank scaffold (ADR
0216), so the previous synthetic simulator backend was retired. Nothing runs yet, and
neither window reads your cards, writes a review, changes a due date, or saves a plan.

The Scheduler's behaviour is still being designed. When the new library API lands, this page
will describe the inputs, the results, and their limits.

## Archived behaviour

The previous Revision Simulator (three priority tiers, the profile's FSRS-6 preset, an exam
window with off days and daily caps, four forward strategies, five backward goals, sampled
card timelines, and 1/4/8 workers) is documented in ADR 0215 and preserved in the library's
`archive/pre-reset-0.3.0` tag. That description is history, not current app behaviour.
