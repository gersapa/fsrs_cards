---
title: "Audit Decision Register"
summary: "One decision per audit follow-up: plain-language question, options, recommendation, and the user's recorded choice. Implementation starts only after the register is complete or paused."
status: "Active"
date: "2026-11-26"
---

# Audit Decision Register

- **Date:** 2026-11-26
- **Source report:** [Whole-Repository Audit Ledger](2026-11-26-whole-repo-audit-ledger.md)
- **Rule:** no fix is applied until its decision is recorded here. The interview proceeds one
  item at a time; the user may pause at any point. A plan is written for the decided items
  only after the interview ends or is paused.
- **Delivery:** D-01–D-39 are delivered or closed except D-22 (PostgreSQL, deferred).
  Evidence is in the [audit ledger](2026-11-26-whole-repo-audit-ledger.md), the
  [decided-work plan](2026-11-26-audit-decided-work-plan.md), and the
  [post-audit follow-up plan](2026-11-26-post-audit-followup-plan.md).

## Decisions

| ID | Area | Question in plain language | Options | Recommended | Decision |
|---|---|---|---|---|---|
| D-01 | Documentation | Two decision records share number 0204, so the index says 208 records for the range 0001–0207. | Renumber the newer one to 0208 and update links; keep both and reword the index; leave as is. | Renumber to 0208. | **a — renumber the newer (promote-builtin) record to 0208.** |
| D-02 | Documentation | The note-type promotion was delivered under ADR 0204 but its delivery record has no ADR or schema number. | Fill in the renumbered ADR and schema 56; leave blank; add a note only. | Fill after D-01. | **a — fill in ADR 0208 and schema 56.** |
| D-03 | Documentation | The grading-button styles record points to ADR 0200, which is about Focus/Theater, not grading styles. | Remove the citation; write a new ADR; leave as is. | Remove the citation. | **a — remove the citation.** |
| D-04 | Documentation | Two current docs still say exam planning is retired and content owns “priorities”, both outdated. | Correct both; correct governance only; leave. | Correct both. | **a — correct both.** |
| D-05 | Documentation | The “current state” sentence in CLAUDE.md stops before the latest slices and will keep rotting. | Replace the long list with a roadmap pointer; extend the list; leave. | Replace with a pointer. | **a — replace with a pointer to the roadmap and delivery log.** |
| D-06 | Documentation | The same command lists appear in three docs and can drift. | Keep one owning doc and link the others; leave; delete all duplicates. | One owner plus links. | **a — one owning document, link the other two.** |
| D-07 | Security | On a shared server, a signed-in user can make the app erase any folder and replace it with a full library copy. | Disable whole-library backup outside desktop mode; overwrite only a marked backup folder; both. | Disable outside local mode, plus a marker. | **a — disable outside local mode and only overwrite a marked backup folder.** |
| D-08 | Security | A crafted import filename can overwrite/delete files outside the staging area, and compressed sets can expand without limits. | Fix path handling, add size limits, and return proper errors; path only; defer. | All three. | **a — fix all three; limits: match existing format caps, 200-part maximum, streaming reads.** |
| D-09 | Security | A `.fsz` restore in a shared library can attach notes to another user’s note type, and media can change before validation. | Fix ownership scoping, validate before media writes, and remap media in choice text; ownership only; defer. | All three. | **a — fix all three.** |
| D-10 | Security | On a shared browser, signing in as someone else can expose the previous person’s assistant chats, API key, and preferences. | Purge account state on sign-out and scope keys by user; purge only; defer. | Both. | **a — scope by account and purge on account change.** |
| D-11 | Security | A build-time token can be extracted from the public app and used without logging in. | Ignore it when login is enabled and restrict it to local loopback; ignore when login enabled; remove support. | Restrict to loopback local. | **a — loopback local only, ignored when login is enabled.** |
| D-12 | Security | A rejected password can be echoed in the error, and raw server errors can expose paths and exception text. | Redact secrets and use generic 5xx text; redact secrets only; defer. | Both. | **a — redact secrets and generalize 5xx/unknown errors.** |
| D-13 | Security | Local mode without a token trusts any network client unless the host is locked down. | Fail closed unless explicitly enabled and add a host check; host check only; accept the risk. | Both. | **a — explicit opt-in plus host/origin check.** |
| D-14 | Security | After library access is revoked, old chat context and resumed jobs can still send note content. | Filter history at send time and re-check on resume; filter only; defer. | Both. | **a — filter history and re-check on resume.** |
| D-15 | Correctness | Five review bugs: stale note fingerprint after template edits, grading a just-suspended/deleted card, leech effects on retry, false retry acceptance, and lost-response retries. | Fix all five as one review-integrity slice; fix only the stale fingerprint; defer. | All five. | **a — fix all five as one review-integrity slice.** |
| D-16 | Correctness | Browser columns can show stale names, retention, or review stats; large libraries can hit query limits; apostrophes break search; tags can duplicate. | Fix the set; fix scale and search only; defer. | The set, in small commits. | **a — fix the set in small, separately testable commits.** |
| D-17 | Correctness | Session state can be stale, generation bumps can be lost, sampling changes the chosen set, ahead reviews ignore suspension, repeated ahead exceeds the target, and a deck limit can fall back to the preset. | Fix the set; fix cache and limits only; defer. | The set. | **a — fix the whole set.** |
| D-18 | Performance | Very large libraries can make simulation, statistics, retrieval, and exam planning slow or fail. | Fix the four highest-impact items first; fix all; defer. | Simulation bind, statistics aggregation, retrieval cache, plan snapshot. | **a — fix the four highest-impact items first.** |
| D-19 | Hardening | Tooling opens the live library during tests/export, plus smaller auth, URL, event, focus, and local-profile guard issues. | Fix tooling and the small guards; tooling only; defer. | All. | **a — fix the live-library tooling issue and all small guards.** |
| D-20 | Performance | The remaining speed work changes the API: smaller queue payloads, one batch request instead of eight per card, and a next-card delta. | Do all three plus statistics projections; batch context only; slimmer payload only; defer. | All three, statistics later. | **a — all three API changes, statistics projections as a follow-up.** |
| D-21 | Testing | Keep a permanent test that catches the old question reappearing during a card transition. | Add it; skip. | Add it. | **a — add the regression test.** |
| D-22 | Testing | The hosted PostgreSQL suite was not run because no test database is configured. | Run it in CI when available; skip until release. | Run in CI. | **b — skip until a release is being prepared.** |
| D-23 | Correctness | Emptying the recycle bin at the same time as a restore can delete live content; “delete unused media” ignores notes still in the recycle bin, so restoring them later loses their images. | Fix both; fix the recycle race only; fix media usage only; defer. | Both. | **a — fix both.** |
| D-24 | Durability | Downgrading the database can leave notes pointing at deleted note types; a backup with no library identity is accepted as valid. | Fix both; migration only; backup identity only; defer. | Both. | **a — fix both.** |
| D-25 | Performance | Four smaller scale/robustness items remain: sparse simulation paging, graphics deck validation, retrieval error mapping, and plan read cost. | Fix all four; fix a subset; defer. | All four. | **a — fix all four.** |
| D-26 | Accuracy | The exam planner’s eligible-card count includes suspended and buried cards, while its recall calculation excludes them. | Use the planner’s true eligible count; relabel the current count as “all cards”; defer. | Use the true eligible count. | **Custom — planning eligibility excludes suspended cards and includes buried cards; align the displayed count and recall denominator.** |
| D-27 | Accuracy | Selecting a parent deck in the exam planner silently drops all subdeck cards. | Expand the subtree; keep exact-deck behavior and document it; defer. | Expand the subtree. | **a — expand the subtree.** |
| D-28 | Performance | The planner reads and segments the full review history even when personalized grade modeling is off. | Skip the read when off and use the generic fallback; keep the read; defer. | Skip when off. | **a — skip the read when personalized modeling is off.** |
| D-29 | Latent safety | Simulation exposes count helpers that are not user-scoped; they are unused today but could be called later. | Scope or remove them; document as internal/unused; defer. | Scope or remove. | **a — scope or remove the helpers.** |
| D-30 | Performance | Desktop export builds the entire file in memory and hands it to the desktop shell as a giant byte list; a media-heavy export can freeze or exhaust memory. | Stream in chunks or let the desktop shell write the file; reduce the copy only; defer. | Stream or let the shell write it. | **a — stream in 6 MiB chunks to a `.part` file, one chunk in flight, with progress, cancel, and atomic rename; use an in-flight cap rather than a percentage of RAM.** |
| D-31 | Performance | Editing a note type with tens of thousands of notes does many small database reads/writes per note, holding the write lock for minutes. | Batch reads/writes in chunks; optimize only field edits; defer. | Batch in chunks. | **a — batch the reads and writes in chunks.** |
| D-32 | Performance | The Overview panel loads the entire review history on every open; a million-review library can stall. | Time-only 12-month default plus an explicit all-time action; threshold hybrid; exact SQL; precomputed projections. | Time-only default plus explicit all-time, cached. | **Time-only — 12-month default plus an explicit all-time action, cached per generation. Keep the threshold hybrid, SQL aggregation, and precomputed projections as future alternatives.** |
| D-33 | Performance | After grading, the server returns the whole remaining queue with content even though only the next card is needed. | Return the next item plus counts and patch locally; return a short queue window; defer. | Next item plus counts. | **a — next item plus counts; patch the local queue.** |
| D-34 | Performance | Statistics screens recompute from raw review logs; precomputed projections would make them fast at scale. | Add precomputed daily/aggregate projections with a reversible migration; cache per generation; defer. | Projections. | **a — precomputed exact projections with a reversible migration and backfill.** |
| D-35 | Release readiness | Hosted multi-account isolation and bundle-token behavior are fixed and locally tested, but no real hosted multi-account review has been done. | Run a focused two-account hosted review now and sign off; defer to release prep; treat existing tests as sufficient. | Run the review now. | **a — run a focused two-account hosted review now and write a short sign-off.** |
| D-36 | Performance | Emptying a large Recycle Bin rebuilds statistics projections once per purged note that had history. | Rebuild once per empty/purge operation; rebuild only above a size threshold; leave. | Rebuild once per operation. | **a — rebuild once per empty/purge operation.** |
| D-37 | Data correctness | The statistics projections bake in the “mature” threshold and category rules; changing those rules leaves existing rows stale. | Add a projection version and a recompute migration/command on rule changes; rebuild on every startup; document and handle manually. | Versioned recompute. | **a — add a projection version and recompute migration/command when rules change.** |
| D-38 | Direction | The threshold-hybrid and SQL-aggregation alternatives for statistics were listed before exact projections were chosen. | Close them as superseded by projections; keep them as documented fallbacks; revisit only if projection maintenance becomes a problem. | Close as superseded. | **a — close them as superseded by the projections.** |
| D-39 | Tooling | Fixed dev ports and a shared Cargo target let concurrent runs collide; the desktop backend already uses an OS-assigned port. | Collision-proof launcher + per-session Cargo target + two-stack smoke test; tooling only; cleanup only; defer. | Collision-proof tooling. | **a — implement the collision-proof launcher, per-session Cargo target, and two-stack smoke test; stop the stale processes.** |

## Recording format

Each completed decision is written into the `Decision` column with the chosen option and a
one-line rationale when the user gives one. `Undecided` means the item remains open.
