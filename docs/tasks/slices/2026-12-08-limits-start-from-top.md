---
title: "Limits start from top"
summary: "A preset switch makes a subdeck obey every higher-level deck's daily limits, while a selected deck's limits always cap the total gathered from its subdecks."
status: "Delivered"
date: "2026-12-08"
adrs: "—"
schema: "67"
---

# Limits start from top

## Objective

DO-4 of the [deck options slice map](../deck-options-slice-map.md): implement Anki's
**Limits start from top**. A selected deck's daily new/review limits always cap the total
gathered from its subdecks, and with the switch on, a subdeck study also obeys every
higher-level deck's limits. Each subdeck's own limit still caps its share.

## Decisions

- **Anki-faithful parent cap.** The selected deck's limit caps the subtree total even
  with the switch off. This intentionally changes the old per-immediate-deck behavior; the
  user chose full Anki semantics.
- **Option ownership per preset.** The selected deck's preset supplies the switch. All
  higher-level decks contribute their own resolved limits as additional caps.
- **Minimum along the chain.** With the switch on, the effective total is the minimum of
  the selected deck and every ancestor; usage for each cap is today's slots over that
  cap's whole subtree.
- **Single-deck scope only.** Multi-deck, tag, group, query, card-id, RSD, weighted, and
  filtered scopes keep per-deck limits because they have no single top deck.
- **Session policy snapshot.** The resolved policy (selected deck, include subdecks,
  from-top) is stored in `settings_json`; claims reuse it so grading never applies a
  setting the plan did not use. Sessions without the key, including older ones, add no
  pools and cannot be rejected retroactively.
- **Claims enforce pools.** A claim counts the union of its deck and pool subtrees and
  checks every raw pool limit. Claims do not enforce DO-3, matching the queue-time
  contract.
- **Ad hoc fallback.** Session-less grading derives a policy from the card's deck, so
  option-on ancestor caps apply; parent totals are queue-gated because the selected top
  deck is unknown.

## Changes

- `PresetOptions.limits_start_from_top` (default false) with storage, read/write mapping,
  out/update schemas, and API mapping.
- `daily_limits.py` gains `LimitPoolPolicy`, `DailyLimitPool`, `DailyLimitClaim.pools`,
  `descendant_deck_ids`, `ancestor_deck_ids`, `resolve_limit_pools`, and
  `apply_new_review_clamp`; the content service delegates its former private descendant
  walk to the shared helper.
- `SessionService._deck_budgets` returns per-deck budgets plus pool budgets; the
  `_due_candidates` pick loop enforces and decrements both. Weighted study stays per-deck.
- `ContentService.card_deck_options` attaches pools for a supplied policy or an ad hoc
  derived policy; `claim_daily_slot` enforces them in one per-user count query.
- Sessions store the policy in settings schema 4; `ReviewSession.limit_pool_policy`
  exposes it, and both submission paths pass the right policy.
- Deck Options shows **Limits start from top** in Daily Limits → Preset and removes the
  stale disabled deck-tab placeholders.
- Migration `0070_limits_start_from_top`; schema 66 → 67; OpenAPI snapshot and generated
  client regenerated.

## Verification

- `test_limits_start_from_top` covers the parent total cap, subdeck off/on, the ancestor
  minimum, a today-only ancestor limit, review limits, multi-deck scopes,
  `include_subdecks=false`, subtree usage, and claim rejection.
- Preset round-trip covers default false and the on state; migration 0070 covers the
  column, default, schema 67, and downgrade.
- Session, content, migration, maintenance, desktop, transfer, and backup suites pass;
  `ruff check` and `mypy src` pass; workbench typecheck passes with the regenerated
  contract.