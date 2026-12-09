---
title: "Review returns to the Overview"
summary: "Review drops the pre-flight summary; Escape returns to the Overview with one-step Back; the Overview gains a session block and Review ahead; Review ends with a completion screen."
status: "Delivered"
date: "2026-12-08"
adrs: "0241"
schema: ""
---

# Review returns to the Overview

## Objective

Remove the redundant pre-flight summary (image 2) that Study Now opened before the
first card. The Overview already is the scope dashboard, so it becomes the pre-flight
and the return point: Escape in Review leaves for the Overview for the origin scope.
Session limits, target, coverage, and the Review-ahead control move to the Overview so
no information is lost, and Review shows an explicit completion screen after the last
card.

## Decisions

- **No pre-flight summary.** Review opens directly on the first card for the stream,
  deck/query scopes, filtered/weighted sets, resumed sets, and ad-hoc queues.
- **Escape leaves Review.** Answer side → question side; ungraded question side →
  abandon the repetition and return to the Overview; graded pause → apply the held queue
  and return to the Overview. Focus/Theater exit one step first.
- **Origin-scoped Overview.** The Overview is re-scoped to the deck or query and
  remembers the replaced scope for one-step **Back**. Card selections, saved groups,
  several decks, revision targets, and scopes excluding new cards only focus the panel;
  the current-session block carries the details.
- **Current-session block.** The Overview shows the active session's mode/scope, counts,
  limits, target, and weighted coverage, with **Open review** and the **Review ahead**
  form.
- **Completion screen.** After the last card Review shows the finished set's counts and
  **Back to Overview**. A finished set's screen stands until the next study starts.
- **Frontend only.** No API, schema, OpenAPI, or generated-client change. A `card_ids`
  Overview scope is a follow-up slice.

## Verification

- `pnpm ci:frontend` (typecheck, unit tests, build).
- `e2e/review-return-overview.spec.ts`, `overview.spec.ts`, `review-next-card.spec.ts`,
  `review-action-bar.spec.ts`, and `review-presentation.spec.ts`.
- `pnpm docs:generate` and `uv run pytest tests/architecture/test_documentation.py -q`.

## Follow-ups

- Add `card_ids` (or a unified scope descriptor) to the Overview stats so a browser
  selection can be a real temporary Overview scope.
- Consider whether the Overview should own any further session planning data.

## Record

`ReviewSummary`, `ReviewSummary.module.css`, `reviewSummary.ts`, and `reviewResume.ts`
are removed. `shell/sessionMetrics.ts` and `shell/reviewOverviewReturn.ts` are added.
ADR 0241 supersedes the summary clauses of ADRs 0146, 0199, and 0207.
