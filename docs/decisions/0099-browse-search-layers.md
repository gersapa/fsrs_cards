---
title: "0099 — Browse search layers: grammar and meaning fields"
summary: "Browse used one text box for two jobs: the keyword/grammar query in normal mode and the natural-language description in semantic mode. Semantic mode also made…"
status: "Accepted"
date: "2026-11-09"
---

# 0099 — Browse search layers: grammar and meaning fields

- **Status:** Accepted; amends ADR 0072, ADR 0080, and ADR 0089.
- **Date:** 2026-11-09
- **Related:** ADR 0036 (card browser), ADR 0061 (local semantic retrieval),
  ADR 0072 (browse semantic mode), ADR 0076 (browser search read model),
  ADR 0080 (search settings and Scope), ADR 0089 (pinned live Browse filter),
  `docs/architecture/workbench.md`, `docs/help/browse.md`.

## Context

Browse used one text box for two jobs: the keyword/grammar query in normal mode and the
natural-language description in semantic mode. Semantic mode also made the filter tree
inert, disabled Save search, and exposed a Scope popover that edited a grammar-only pinned
filter. A pinned search could therefore keep grammar only; keeping a meaning required the
mode and could not be combined with a later complex filter. The reader wants two visible
layers combined with AND: grammar and meaning, entered in either order, with the tree live
and no Scope control. The pin should commit the whole current search, not just its grammar.

## Decision

### Two working layers

- The toolbar has a **Search cards** grammar field and a **Search by meaning** field. They
  share one non-wrapping row inside the form; the form wraps the group as a unit on narrow
  panels. The sparkle is a static prefix, not a toggle.
- The split between the two fields is draggable (a 7 px hit area with a line visible only
  on hover/focus) and persisted under `fsrs-cards.browse.search-split.v1` at 30–70%,
  default 50%. Left/Right (Shift for a larger step) and Home/End adjust it from the
  keyboard; double-click resets to even.
- Semantic search runs iff the effective meaning is non-empty and the embedding model is
  available. There is no semantic mode preference and no toggle; an empty meaning field
  makes no retrieval request. The model being unavailable disables the field; a pinned
  meaning falls back to grammar results with a visible banner.
- Submit (Enter or **Go**), **Live**, and **Clear** apply both fields. **Clear** empties
  the working fields only; the pin survives. Each field has its own clear affordance.
- **Match case** applies to the grammar layer only. The meaning layer is embedded and
  case-insensitive.

### Evaluation order

- Grammar always narrows the candidates; the meaning ranks within them and the top-N cut
  happens last. Retrieval receives `filter = effective grammar` and
  `query = effective meaning`; `GET /v1/browser/cards` always receives
  `query = effective grammar` plus the resolved `note_ids`.
- Entry order is free because both orders normalize to this request. The reverse
  evaluation (global semantic top-N, then grammar) is intentionally not offered: it
  truncates before the boolean filters and can lose the best in-scope matches.
- The semantic cache key is the effective meaning plus the effective grammar, the result
  limit, minimum similarity, and library refresh token. The retrieval `matched` count is
  retained and shown as “closest N of M” when the limit truncates the set.

### One meaning per effective search

- The effective search has at most one meaning: `pin.meaning || working.meaning`. While
  the pin carries a meaning, the working meaning field is disabled and shows it; unpin to
  edit. Grammar layers are still freely stackable while pinned.
- Multiple semantic descriptions (`S1 AND S2`) would need multi-query retrieval or staged
  candidate narrowing; that is not Version A and remains a separate decision.

### The pin is the committed search

- `PinnedSearch = { grammar, meaning }`, persisted under
  `fsrs-cards.browse.pinned-search.v2`. A pre-v2 `fsrs-cards.browse.pinned-filter.v1`
  string migrates to `{ grammar: old, meaning: "" }`.
- The pin button snapshots the effective search, clears both working fields, and is
  available whenever either layer is active. Re-pinning replaces the pin with the new
  effective combination, so adding grammar layers and pinning again accumulates in one
  committed slot. Unpin folds both parts back into their fields. The chip shows both
  layers.
- `Scope` is removed. The grammar field and the live filter tree are the scope controls.
  The sidebar remains fully interactive in every search state, and Save search is enabled
  whenever either layer is active.
- A section-title reset clears the pin and both working fields.

### Saved searches and intents

- `SavedSearch` keeps `query` as the grammar string and gains an optional `semantic`.
  Normalization and `addSavedSearch` preserve it but omit the property when empty. Browse
  saves both layers and applying a saved search replaces the whole effective search
  (clears the pin, sets both fields).
- The export API has no semantic scope, so a saved search with a semantic part is
  Browse-only. Transfer lists grammar-only saved searches as export scopes and explains
  that semantic saved searches cannot be exported; it never treats the meaning as grammar.
- `browse.searchIntent` is a complete search state `{ query?, meaning?, focusSearch?,
  focusMeaning? }`. Applying it replaces both fields and clears the pin, so a requested
  search is never silently intersected with stale state. Today, deck, and tag producers
  set `query`; Quick Search sets both.

### Assistant and bulk

- `SelectionScope.note_ids` is authoritative; the backend parses `query` as Browser
  grammar only when the id list is empty. A semantic phrase must therefore never be sent
  as `query` when no ids are available.
- With no row selection, Browse passes the resolved semantic hit note ids as `noteIds`,
  the effective grammar as `query`, and a truthful “Semantic search” label. With a
  selection, the selected ids remain authoritative. Bulk receives the same resolved ids
  and skips its grammar fallback.
- Existing caps remain: assistant `SelectionScope.note_ids` 100, normalized assistant
  context 50, bulk 2000. A truncated assistant context is labelled with its note count.

### Quick Search

- Quick Search uses the same two layers with a stacked compact layout. Its keyword path
  already uses the Browser grammar, and its semantic adapter already accepts `filter`, so
  the composition is `filter = keyword`, `query = meaning`. The semantic toggle and the
  `quick-search.v1` `semantic` preference are removed; the meaning field is disabled when
  retrieval is unavailable.
- **Open in Browser** carries both fields through the intent. The row limit, “Show more”,
  preview, and Review behavior stay keyed on whether a meaning is active.

## Consequences

- Frontend-only: no schema migration, no backend API change, and no FSRS impact. Existing
  retrieval and browser endpoints already provide the composition.
- The profile-local pin moves to a structured v2 key; the old string is migrated on read.
  The semantic mode preference, the Scope popover, and the Quick Search semantic toggle
  disappear.
- Saved searches can capture a meaning but remain grammar-only as export scopes; Transfer
  makes that boundary explicit.
- Match case can make the retrieval candidate set broader than the browser's case-sensitive
  grammar filter, so the semantic limit can truncate a few otherwise valid rows. This is
  documented; passing case sensitivity into retrieval is a separate change.
- The sidebar is always live and no longer dimmed in a semantic state; the active-search
  bar shows the pin and the “closest N of M” cap.
- Tests cover the four empty/non-empty combinations, pin/re-pin/unpin/clear, saved-search
  restoration, Transfer filtering, assistant/bulk id handoff, and Quick Search parity.
