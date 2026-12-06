---
title: "Whole-Repository Audit Ledger"
summary: "Documentation, code review, and performance audit of fsrs_cards: verified drift fixed, findings with suggested fixes, sibling handouts, and a done/pending/future-attention ledger."
status: "Active"
date: "2026-11-26"
---

# Whole-Repository Audit Ledger

- **Date:** 2026-11-26
- **Baseline HEAD:** `2d86922` (master, clean tree at audit start)
- **Siblings:** `fsrs-full` `418708b`, `fsrs-exam-optimizer` `b29ead2` (both clean, read-only)
- **Policy:** documentation drift is fixed when objective; performance fixes are applied after
  tests; correctness and security findings are reported with a suggested fix and are not
  changed until the user confirms explicitly.

## Scope

Whole repository except generated output, dependencies, build artifacts, `data/`, and
`.perf-analysis/`. Accepted ADR bodies are immutable. No commits, tags, or pushes were made.

## Documentation audit

Mechanical checks: `pnpm docs:generate`, `pnpm docs:check`, and
`uv run pytest tests/architecture/test_documentation.py tests/architecture/test_help_coverage.py -q`
(passed after the edits).

| ID | Finding | Location | Action | Status |
|---|---|---|---|---|
| DOC-01 | Main schema documented as 45/48; code expects 57 | `docs/architecture/database.md:81,561,738` | Corrected to 57 | Done |
| DOC-02 | Scoped matrix cites already-delivered ADRs 0139/0141 as pending | `docs/tasks/ownership.md:95,104` | Removed stale clauses | Done |
| DOC-03 | Module table names a non-existent `fsrs_store` package | `docs/architecture/overview.md:78` | Renamed to `fsrs_adapter` | Done |
| DOC-04 | Layout block omits profiles, media, recycle bin, exam planning, exam compare | `CLAUDE.md:143-146` | Added; file remains 200 lines | Done |
| DOC-05 | Mojibake em-dashes in five ADR titles and bodies | ADRs 0007, 0030, 0032, 0033, 0034 | Encoding repaired; index regenerated | Done |
| DOC-06 | Roadmap front-matter date and two "Current work" headings stale | `docs/tasks/slice-roadmap.md:5,10,182` | Date and headings corrected | Done |
| DOC-07 | Documentation index dated 2026-11-13 despite 2026-11-26 entries | `docs/README.md:5,12` | Bumped to 2026-11-26 | Done |
| DOC-08 | Point-in-time program reports read as current | `docs/archive/parallel-delivery-program-report.md:34`, `ai-assistant-roadmap.md:27`, `docs/archive/optimizer-side-handoff.md:12` | Added "as of" labels; values kept | Done |
| DOC-09 | Handoffs marked Open although the app side shipped | `docs/tasks/handoffs/2026-11-24-importance-tiers-*` | Added status note; still open for sibling acknowledgement | Done |
| DOC-10 | Two ADRs shared number 0204; index said "0001–0207" for 208 files | `docs/decisions/0204-ad-hoc-sessionless-review.md`, `docs/decisions/0208-promote-builtin-note-types.md` | Renumbered the promotion record to 0208 | Done |
| DOC-11 | Promote-builtin delivery record had no `adrs`/`schema`; generated log showed "—" | `docs/tasks/slices/2026-11-26-promote-builtin-note-types.md` | Added `0208` and schema 56 | Done |
| DOC-12 | Grading-styles slice cited ADR 0200, which is Focus/Theater | `docs/tasks/slices/2026-11-26-review-grading-styles.md` | Citation removed | Done |
| DOC-13 | Governance said exam planning is retired; the planner is delivered | `docs/SDLC-GOVERNANCE.md` | Corrected | Done |
| DOC-14 | Overview said content owns "priorities"; ADR 0205 replaced card priority | `docs/architecture/overview.md` | Corrected to importance tiers | Done |
| DOC-15 | `CLAUDE.md` current-state narrative stopped before the latest slices | `CLAUDE.md` | Replaced with roadmap/delivery-log pointer | Done |
| DOC-16 | Command lists were duplicated across testing, governance, and ownership | `docs/testing.md`, `docs/SDLC-GOVERNANCE.md` | Now point to the canonical CLAUDE command list | Done |

No broken relative links, missing front matter, over-length summaries, or help-topic gaps
were found. `HelpTopic` maps 1:1 to 21 help files.

## Code review audit

Nine path-partitioned read-only reviewers. No P0 was confirmed. P1 locations were reopened
and the failure path was re-derived by the main thread; P2/P3 are reported with the
reviewer's evidence. No code was changed for these findings.

| ID | Sev | Area | Location | Finding | Suggested fix | Status |
|---|---|---|---|---|---|---|
| SEC-01 | P1 | Maintenance/backup | `composition.py:279-294`, `maintenance/api.py:236`, `infrastructure/backup/service.py:429-432` | With `AUTH_MODE=bearer` on SQLite, any authenticated user can export the whole library to an arbitrary absolute path with `overwrite=true`, which `shutil.rmtree`s the destination and leaks absolute paths. Confirmed independently by the platform and transfer reviewers. | Reject bearer+SQLite at startup or disable backup service outside local mode; only overwrite a directory carrying a backup marker. | Done — backup service is local-mode only; export writes `.fsrs-backup.json` and refuses to overwrite an unmarked folder |
| SEC-02 | P2 | Test/tool startup | `main.py:9`, `tests/conftest.py:12`, `scripts/export_openapi.py:13` | Importing `fsrs_cards_api.main` builds the app against the real default library (`data/library.sqlite`), runs media-schema DDL, and performs the unreferenced-blob sweep during test collection and contract export. The sweep is DB-referenced (no live-data deletion path found), but the live library is still opened, locked, and rewritten by tooling. | Use `uvicorn --factory`/lazy app; import `create_app` from `app_factory`; pass `defer_media_sweep=True` for any module-level app. | Done — tests and contract export import `app_factory`; only the uvicorn entry builds the module-level app |
| SEC-03 | P2 | Error envelope | `shared/errors.py:197-202` | Validation errors return Pydantic's raw `input`, so a rejected password is echoed in plaintext. | Strip `input`/`ctx` or redact password/token/secret fields. | Done — validation details keep only type/loc/msg; identity test asserts the secret is absent |
| SEC-04 | P2 | Local auth | `composition.py:237`, `shared/dependencies.py:53-60` | Local mode is the default and, with no token, serves unauthenticated with no loopback/Host guard (DNS-rebinding exposure). | Fail closed without an explicit local opt-in; add TrustedHost and reject non-loopback binds. | Done — production local mode needs `FSRS_ALLOW_UNAUTHENTICATED_LOCAL`; local no-token app adds TrustedHost and an Origin guard; tests cover both |
| BUG-01 | P1 | Note identity | `modules/content/service.py:1725-1775`, `infrastructure/content/repositories.py:1356-1369` | Materializing a built-in note type on a template edit moves notes to a new key without recomputing `content_hash`/`revision`; duplicate detection misses and the next field edit spuriously bumps revision. | Recompute hashes/revisions for moved notes, sharing the field-migration path. | Done — template and field materialization rehash once with the new key; tests cover both paths |
| BUG-02 | P2 | Session reviews | `modules/reviews/service.py:126-159,218-258` | Session submission never re-checks card membership, so a card suspended/deleted after session start can still be graded; sessionless and Cram paths do check. | Re-read membership in the commit hook and reject with 409. | Done — the commit hook re-checks the active card definition and suspension; test covers a card suspended after start |
| BUG-03 | P2 | Leech/undo | `modules/reviews/service.py:322,406,708-735` | Retrying an idempotent review re-runs the leech side effect and overwrites the undo snapshot (`tag_present`), so undo cannot remove the tag or re-suspends a card. | Skip leech on retry or key it to one application per log. | Done — session and stream retries skip the leech action; undo test now re-submits before undoing |
| BUG-04 | P2 | Idempotency | `modules/reviews/service.py:143-159,314-321,756-802` | A pre-existing log id on a planned item bypasses the hook; the item stays planned, can produce an unmapped 500, or silently exempts the log from claims. | Treat a log as idempotent only when it equals the item's own log id; otherwise 409. | Done — a supplied log id that already exists on a planned item raises `DuplicateReview`; test covers it |
| BUG-05 | P2 | Session cache | `modules/sessions/service.py:2320-2383,2385-2449` | The state cache stamps the generation after its reads, so a commit landing mid-build is masked and a stale/mixed state can be served as current. | Capture the generation before reads or invalidate from the commit listener. | Done — the state is cached only when the generation is unchanged, and the post-review patch requires exactly one commit |
| BUG-06 | P2 | Browser projection | `infrastructure/content/browser_index.py:464-489`, `modules/content/service.py:916-940` | Template/note-type renames do not dirty or rebuild `browser_cards`, so displayed/sorted names drift indefinitely. | Mark affected notes dirty or read names by join. | Done — template edits and renames rebuild the type's projection |
| BUG-07 | P2 | Browser retention | `infrastructure/content/browser_index.py:441-447` | Browser retention uses only the note's direct deck override; effective retention walks ancestors, and deck edits do not refresh rows. | Resolve the nearest ancestor override and dirty the subtree. | Done — the projection resolves the nearest ancestor override; deck rename/move/retention changes rebuild the user projection |
| BUG-08 | P2 | Browser review stats | `infrastructure/content/browser_index.py:744-751` | Undoing the only review leaves `review_count`/dates/durations populated because the sync returns early when stats are empty. | Write NULL/0 when stats are empty. | Done — the empty-stats path writes NULL/0 columns |
| BUG-09 | P2 | Search index | `infrastructure/content/repositories.py:917-966` | Rebuild recomputes search text but not `notes.tags_text`, so restore/repair leaves tag sorting empty. | Derive `tags_text` from `note_tags` during rebuild. | Done — rebuild writes `tags_text` from the note's tags |
| BUG-10 | P2 | Scale/limits | `infrastructure/content/repositories.py:3237-3264`, `browser_index.py:281-318` | Aggregation inlines every matching card id as ORed IN lists; ~50k cards exceeds SQLite's 32,766 bind limit and returns 500. | Push predicates into the aggregate or use a temp table; chunk ids. | Done — per-card stats and aggregation execute in 400-id chunks and merge |
| BUG-11 | P2 | Scale/locking | `modules/content/service.py:1462-1501` | Note-type edits issue several statements per note inside one write transaction; 50k notes can hold the lock for minutes and exceed the 5s busy timeout. | Batch loads/updates by chunks. | Done — field/template edits walk 500-note keyset chunks with batched tags, definitions, cards, and executemany saves; 520-note tests cover both paths |
| BUG-12 | P2 | Search grammar | `modules/content/search.py:53-55,594-605` | A bare apostrophe is treated as a quote, so `don't` or `patient's` is rejected as an unterminated quote. | Treat apostrophe as a quote only when paired at token start. | Done — apostrophes inside words are literal; quoted string prefixes still work; test covers `don't` and `patient's` |
| BUG-13 | P2 | Idempotent cache | `shared/generation.py:34-45` | Process-wide generation counters use unsynchronized `+=`; concurrent commits can lose a bump and leave caches valid across a write (PostgreSQL/multi-worker). | Guard with a lock or an atomic counter. | Done — both bumps are guarded by a process lock |
| BUG-14 | P3 | Search/tags | `infrastructure/content/repositories.py:1476-1512` | Tag `ensure()` does not canonicalize (NFC/lower) before insert, so bulk-add can create a duplicate decomposed tag. | Canonicalize and validate limits inside `ensure`. | Done — `ensure()` canonicalizes before dedupe and length checks |
| BUG-15 | P3 | Randomization | `modules/sessions/service.py:1253-1259` | Target-count truncation runs after randomized ordering, so the selected set depends on the seed (contrary to ADR 0017). | Truncate before ordering or document a random sample. | Done — the set is truncated before ordering, then randomized within the selection |
| BUG-16 | P3 | Ahead selection | `modules/sessions/service.py:2512,2540,2648-2653` | Ahead allocation does not exclude suspended (and weighted: buried) cards, consuming slots that can never be shown. | Subtract exclusions before allocation. | Done — suspended ids join buried ids in the exclusion set |
| BUG-17 | P3 | Ahead cap | `modules/sessions/service.py:2569-2582` | Repeated `add_ahead` counts only weighted items, so the ahead total can exceed the weighted target. | Include existing ahead items in the consumed count. | Done — the consumed count includes existing ahead and weighted items |
| BUG-18 | P3 | Daily limits | `infrastructure/fsrs_adapter/repositories.py:964-1002` | The deck claim is computed in a separate transaction; a study-day mismatch silently falls back to the preset limit. | Resolve deck limits inside the review transaction or raise on mismatch. | Done — a study-day mismatch raises a 409 `daily_limit_claim_mismatch` instead of falling back |
| BUG-19 | P3 | Auth edge | `shared/dependencies.py:54-57,108-111` | `secrets.compare_digest` on non-ASCII `str` raises `TypeError`, returning 500 instead of 401. | Compare encoded bytes; treat `TypeError` as mismatch. | Done — token comparison encodes to bytes; unit test covers the non-ASCII case |
| BUG-20 | P3 | Desktop guard | `desktop.py:148-172` | The newer-library guard checks only `schema_version`; a data-only migration advances the Alembic head without changing it, so rollback can slip past. | Refuse an unknown revision before backup/migrate. | Done — an Alembic revision outside this build's chain is refused before migration |
| BUG-21 | P3 | Architecture guard | `tests/architecture/test_import_boundaries.py:81-86` | The native-import guard does not catch `from fsrs_core import _native` or submodule imports. | Inspect `ImportFrom` names and match the prefix. | Done — the guard now checks fully-qualified `ImportFrom` targets |
| BUG-22 | P3 | Local profile | `infrastructure/local_profile.py:62-96` | No unique/partial index enforces a single local profile; the IntegrityError fallback is unreachable. | Add a portable partial unique index and a concurrency test. | Done — migration 0060 adds the partial unique index and bumps the schema to 58 |
| SEC-05 | P1 | Split-set import | `modules/import_export/set_import.py:113,179,212,277` | `PurePosixPath(filename).name` does not strip Windows separators; a multipart filename such as `..\\..\\Users\\u\\x` makes `staging / name` escape and `_copy` truncates/overwrites any writable file, with a delete on the failure path. | Ignore the client filename, derive names from the validated parts table, reject separators/`..`, and assert the resolved path stays under staging. | Done — staging names are `partNN`/temporary UUIDs; client filenames are ignored; declared names reject separators and `..`; transfer tests pass |
| SEC-06 | P1 | `.fsz` restore | `infrastructure/import_export/library.py:908-920,1063-1072` | Note-type keys are selected globally; a custom key owned by another user is skipped and the later lookup by key binds the importing user's notes to that other user's note-type row. | Scope the skip and lookup to `user_id == importer OR user_id IS NULL`; generate globally unique keys. | Done — scoped keys; a foreign-owned key gets a new owned type; multi-user restore test passes |
| IMP-01 | P2 | `.fsz` restore | `modules/import_export/archive_import.py:359-446` | Media rows/blobs and reused-row metadata are committed before the empty-library check and the notes transaction, so a refused restore leaves media side effects. | Validate emptiness and the payload before any media write; use `metadata_scope="created"`. | Done — emptiness is checked before media ingestion; reused rows use `metadata_scope="created"` |
| IMP-02 | P2 | `.fsz` restore | `modules/import_export/archive_import.py:670-721,893-925` | The media UUID remap is applied to note fields but not to note-option or presentation-option text, so imported choices can point at the wrong media. | Run `rewrite_media_refs` over option strings. | Done — note options and presentation-option text remap |
| IMP-03 | P2 | Archive safety | `modules/import_export/set_import.py:66-90,143,294-461`, `archive_media.py:107` | Split-set staging bypasses `zip_guard` and reads every entry into memory (including a zero-sha bypass), so a small compressed part can expand to tens of GiB. | Run `open_zip`/`collect_entries` on every staged and combined part; cap total decompressed bytes; reject zero hashes. | Done — parts use `collect_entries`, format caps, 200-part limit, per-entry cap, and real hashes for parts 2..N; part01 keeps its self-referential placeholder |
| RCB-01 | P2 | Recycle bin | `modules/recycle_bin/service.py:286-314`, `infrastructure/recycle_bin/repository.py:449-530` | `empty()` lists ids then purges without locking or re-checking `deleted_at`, unlike the batch purge paths; a concurrent restore can be permanently deleted. | Re-check the deleted predicate in the purge transaction. | Done — purge re-checks `deleted_at` and locks on PostgreSQL before deleting |
| MED-01 | P2 | Media maintenance | `modules/content/media_usage.py:70-77`, `modules/media/service.py:640-787` | "Unused" media ignores soft-deleted notes, so Delete unused + Empty media recycle can delete a blob needed by a note later restored from the content bin. | Protect permanent purges when any note, including soft-deleted, references the media. | Done — permanent deletion uses protected counts that include soft-deleted notes; display counts stay live |
| IMP-04 | P3 | Transfer errors | `set_import.py:132,184`, `fszc.py:511-515`, `archive.py:354` | Malformed set/archive input and CRC failures escape as plain `ValueError`/`BadZipFile`, returning 500 instead of the transfer error envelope. | Wrap in `ImportValidationError`/`ArchiveFormatError`. | Done — split parsing and corrupt media entries are wrapped in transfer errors |
| MIG-01 | P3 | Migration downgrade | `migrations/versions/0058_promote_builtin_note_types.py:259-274` | Downgrade deletes promoted built-in note types while notes may still reference them; SQLite FK enforcement is off, leaving dangling ids. | Reassign or refuse when notes reference the promoted ids. | Done — the downgrade refuses when notes still reference the promoted ids |
| BAK-01 | P3 | Backup identity | `infrastructure/backup/service.py:625-636,846-853` | A NULL `library_meta.library_id` passes the identity check, so an unverifiable legacy/foreign backup can be accepted. | Mark NULL-id backups unverified and require explicit confirmation. | Done — main and media backups without a library identity are rejected as unverifiable |
| SIM-01 | P1 | Simulation scale | `modules/simulation/scoped_uow.py:250-262` | Every in-scope card UUID is bound into one `card_id IN (...)`; a 40k-card library exceeds SQLite's bind limit and returns 500. | Chunk at ~500 or push suspension/burial into one SQL query. | Done — suspension and burial lookups run in 400-id chunks |
| SIM-02 | P2 | Simulation scan | `modules/simulation/scoped_uow.py:116-166` | Page size shrinks to the remaining allowance, so sparse filters issue one-row queries and a 100k-card library can appear hung. | Use a constant scan page and filter allowed ids in SQL. | Done — due/new scans request at least 500 cards per page |
| EXM-01 | P2 | Optimizer result | `infrastructure/exam_optimizer/result.py:150-152` | `predictions.eligible_cards` counts suspended/buried cards while recall denominators exclude them, so the UI overstates eligibility. | Use `snapshot.eligible_card_count` from the scenario. | Done — the displayed count uses the snapshot's eligible count; planning excludes suspended and includes buried |
| EXM-02 | P2 | Exam scope | `infrastructure/exam_optimizer/snapshot.py:50-53`, `modules/exam_planning/service.py:559-566` | Deck subtrees are never expanded even though ADR 0174 requires it, so selecting a parent deck silently drops descendant cards from plans and comparisons. | Expand via `ContentService.scope_card_ids`. | Done — the snapshot adapter expands deck descendants before filtering |
| STAT-01 | P2 | Statistics scale | `infrastructure/statistics/repository.py:54-89` | Graphics and overview pull the entire review-log history into Python and rescan it per section; a 1M-review library stalls or OOMs. | Aggregate in SQL over indexed ranges; bound slices. | Done — graphics and Overview default to the last 12 months; Overview has an explicit all-time action and a generation/day cache. Threshold, SQL aggregation, and projections remain future alternatives |
| EXM-03 | P2 | Optimizer observations | `infrastructure/exam_optimizer/factory.py:58-62`, `observations.py:375-433` | Every plan/replan/compare reads and segments the full review log even when personalized modeling is off and the library returns the generic fallback. | Short-circuit to the fallback when not opted in; add a count-based selector in the sibling. | Done — the generic fallback is selected without reading the review log |
| RET-01 | P2 | Retrieval scale | `infrastructure/retrieval/repositories.py:57-82` | Every search/suggest reloads all stored vectors and recomputes dot products; a 50k-note library reads ~77 MB per request. | Cache vectors per `(user, model, retrieval_generation)` or add a vector index. | Done — the service caches vectors per user/model/generation with a bounded cache |
| STAT-02 | P3 | Statistics contract | `modules/statistics/service.py:93-121` | Graphics accepts an unknown/foreign deck and returns an empty 200, while overview returns 404. | Validate `deck_id` as overview does. | Done — graphics validates the deck like overview |
| RET-02 | P3 | Retrieval errors | `modules/retrieval/service.py:313-346`, `infrastructure/retrieval/onnx.py:273-290` | Embedder load/inference failures surface as 500 instead of the typed 503/422 envelope. | Wrap construction and embedding errors. | Done — embedding failures raise `RetrievalUnavailable` |
| PLAN-01 | P3 | Plan read cost | `modules/exam_planning/service.py:364-370` | Latest/get rebuilds the full scoped snapshot and fingerprint on every call, including menu open and session start. | Add a cheap staleness check before the full build. | Done — evaluations are cached per plan and library generation |
| PLAN-02 | P3 | Grade model upload | `modules/exam_planning/api.py:140-162` | Upload does check-then-insert with no `IntegrityError` handling, so concurrent identical uploads can 500. | Catch and return the existing row. | Done — a concurrent duplicate returns the existing artifact |
| LATENT-01 | P3 | Simulation contract | `modules/simulation/scoped_uow.py:168-206` | Count methods on the scoped card repository are not user-scoped, contradicting the class contract; `ForecastService` does not call them today. | Scope them or remove the latent API. | Done — counts now filter the simulation's allowed card set |
| SEC-07 | P1 | Hosted account switch | `app/App.tsx:300-315`, `shell/profileStorage.ts:79-88`, `shell/assistant.ts:476-499` | Hosted account state is neither scoped nor cleared when one account signs out and another signs in: assistant conversations/API key, saved searches, layout refs, and in-memory scopes can carry over on a shared browser. | Scope hosted keys by user id or purge account state on auth change; add a two-account E2E. | Done — hosted storage is user-scoped; legacy keys are purged on hosted sign-out; overview/review scopes reset. Layout remains device-level by design |
| SEC-08 | P1 | Bundle token | `platform/browser.ts:97-105`, `app/auth.ts:21-26` | `VITE_API_TOKEN` is compiled into the public bundle and selected whenever no stored session exists, even when hosted login is enabled, allowing the token to be extracted and used. | Never ship bearer secrets; honor the token only for loopback local mode; test the hosted case. | Done — the build token is exposed only for a loopback base and ignored when browser login is enabled; tests cover both |
| BUG-23 | P2 | Review retry | `panels/review/ReviewPanel.tsx` (session submit), `packages/api-client/src/client.ts:1683` | Session reviews omit `review_log_id`, so a committed review whose response is lost cannot be retried and the item is no longer planned. | Send a derived log id for sessions too; add a lost-response retry test. | Done — session submissions send the same derived log id; backend retry test covers the path |
| SEC-09 | P2 | Assistant consent | `shell/AssistantChat.tsx:718-739,923-1043`, `shell/assistant.ts:458-499` | Library-read consent is enforced for new tool calls but not for replayed turn contexts or a resumed bulk job, so note/card snapshots can still reach the provider after access is revoked. | Filter/redact historical context at send time and re-check consent on resume. | Done — stored snapshots are stripped at send time; bulk start/resume checks consent; unit test covers stripping |
| PERF-03 | P2 | Desktop export | `platform/tauri.ts:95-118`, `panels/transfer/ExportScreen.tsx:643-666` | Desktop save buffers the entire export and marshals it as a JS number array over IPC, so a media-heavy `.fsz` can freeze or OOM WebView2. | Stream/chunk over a Tauri channel or let Rust write the body; report per-chunk progress. | Done — exports stream in 6 MiB chunks to a `.part` file, report progress, cancel cleanly, and rename atomically; platform tests and `cargo check` pass |
| BUG-24 | P2 | Backend URL | `platform/browser.ts:102`, `packages/api-client/src/client.ts:900-925` | The base URL is concatenated, not joined, so a trailing slash produces `//v1/...` and a relative value can resolve against the page. | Normalize the base URL in `resolveBackend`; add tests. | Done — the client joins a normalized base and path |
| BUG-25 | P3 | Event bus | `shell/events.ts:166-168` | `emit` has no per-handler isolation and ignores returned promises; one throwing listener blocks later subscribers, and async rejections become unhandled. | Per-handler try/catch and `void Promise.resolve(...).catch(...)`; add bus tests. | Done — handlers are isolated and async rejections are caught; bus test covers both |
| A11Y-01 | P3 | Modal focus | `shell/CommandPalette.tsx:42-78`, `shell/ConfirmDialog.tsx:32-85` | Modal surfaces do not trap Tab or restore focus; the palette's Escape only works from its input. | Reuse the existing focus-trap/restore patterns from `ProfileDialog`/`FloatingWindow`. | Done — both modals use the shared focus trap and restore focus |
| SEC-10 | P3 | Error surfacing | `packages/api-client/src/client.ts:994-1009`, `app/auth.ts:39-59` | Unknown backend error codes/5xx messages are surfaced verbatim, including server paths and low-level exception text. | Map known codes; use generic text for 5xx/unknown. | Done — the client returns a generic 5xx error and the auth/profile screens use generic text for 5xx |

Conditional findings: `SEC-01` requires a bearer-mode SQLite deployment, which the current
configuration permits but the documented hosted deployment does not use; `SEC-08` requires
`VITE_API_TOKEN` to be set in a hosted build.

## Performance audit

Baseline (disposable 60-note session, 20 submissions, adapted `profile_review_submit`
harness because the original called a removed transfer API):

| Metric | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| Review submit p50 | 21.83 ms | 21.99 ms | 22.43 ms |
| Statements p50 | 42 | 42 | 42 |

Card transition (stream mode, two-card deck, local worker, Playwright rAF sampling of
`article.card`):

| State | Observed sequence | Grade to next card |
|---|---|---|
| Before | t=6 first question + answer → t=89 first question only (reveal reset) → t=124 second question | 158 ms |
| After | t=0 first question + answer → t=141 second question | 184 ms |

The intermediate "old question without its answer" frame is gone. 26 review E2E specs
(`review-stream`, `review-next-card`, `ad-hoc-review`, `review-presentation`) pass.

Applied:

- **PERF-01 (frontend).** Removed the early `setRevealed(false)` from `submit()`; `load()`
  now resets the reveal in the same commit that swaps in the next queue, so the graded card
  stays stable until the next card is ready.
- **PERF-02 (frontend).** `load()` fetches the active-session probe and the queue in parallel,
  removing one sequential round-trip in stream and ad-hoc mode.

Remaining measured costs (documented, not fixed in this pass):

- Stream mode still needs two backend round-trips (now parallel) plus eight per-card
  metadata GETs; the database serializes them behind `BEGIN IMMEDIATE`.
- Session grade responses carry the entire remaining queue with rendered content.
- `review.submitted` fans out to statistics/graphics/browser/deck counts; graphics and
  overview load all logs and can take seconds on large libraries.
- The session-state cache has a generation-stamp race (BUG-05) and the process caches are
  unbounded.
- Simulation (`SIM-01`), statistics (`STAT-01`), and retrieval (`RET-01`) have scale limits.

The user authorized applying contract/schema performance changes after tests. The
low-risk frontend changes above were applied and verified; the contract-level changes
(slimmer queue payload, batch card-context endpoint, next-card delta, statistics
projections) followed as the performance slice and are recorded in F-10, including the
schema-59 projection and the schema-60 rule-version follow-up.

## Sibling handouts

No sibling-owned defect was confirmed, so no handout was written. The review found:

- `fsrs_core` scheduling/write path: no required API change; `ReviewService` behaved as
  documented, and the app-side idempotency/leech bugs are app responsibilities.
- `fsrs-exam-optimizer`: `select_grade_model` requires observations even when the generic
  fallback is returned (`EXM-03`). The app can short-circuit before calling it, so this is a
  candidate handout only if the optimizer wants to expose a count-based selector.
- `RET-01` (vector index) and `PERF-03` (desktop export body writer) are app-side decisions,
  not sibling contracts.

Neither sibling repository was modified; both working trees were clean at the end.

## Verification

| Check | Result |
|---|---|
| `pnpm ci:backend` | Passed on final commit `1f98957` (ruff, mypy, full pytest: 1,479 passed, 7 skipped, 23m48s); after the template-database fixture (F-19) the same gate runs in 7m56s with ruff mypy clean |
| `pnpm ci:frontend` | Passed (client/workbench typecheck, Vitest, build) |
| `pnpm docs:generate` / `pnpm docs:check` | Current |
| Documentation and help architecture tests | 18 passed |
| Review + Overview E2E | 29 passed |
| Hosted auth E2E | 2 passed (single-account and two-account; allocated ports; sealing asserted) |
| Storage-key and sealed storage | Identity 14 passed, workbench seal/unseal 2 passed, client contract 60 passed |
| `pnpm ci:postgres` | Not run — `TEST_POSTGRES_URL` unset |
| Alembic round-trip (upgrade → downgrade base → upgrade) | Passed; head `0062_statistics_rule_version`, schema 60 |
| Statistics projection equivalence, migration 0061/0062 | Passed (stale-version fallback, rebuild stamp, 0062 round-trip) |
| Tauri `cargo check` | Passed with a separate target directory (the default target was locked by a stale desktop process) |
| Sibling working trees | Clean and untouched |
| Commits, tags, pushes | None |

## Follow-up ledger

Every row is `Done`, `Pending`, or `Needs future attention`.

| ID | Item | Status | Owner | Evidence / next action |
|---|---|---|---|---|
| F-01 | Documentation objective drift fixed | Done | app | `pnpm docs:check`; docs/help tests pass |
| F-02 | Duplicate ADR 0204 numbering | Done | app | Renumbered the promotion record to 0208 and updated its delivery record |
| F-03 | Correctness/security fixes | Done | app | All decided SEC/BUG fixes are delivered; partial scale items remain tracked in their own rows |
| F-04 | Performance baseline and fixes | Done | app | PERF-01/02/03 delivered; F-10 covers the remaining API delta/projections |
| F-05 | Sibling handouts | Done | app | No sibling-owned defect confirmed; candidates recorded in the handouts section |
| F-06 | Full final gate | Done | app | `pnpm ci:backend` passed on final commit `1f98957` (1,479 passed, 7 skipped) and `pnpm ci:frontend` passed (1,290 tests + build); docs current; 27 review E2E + 2 auth E2E passed; Alembic round-trip and Tauri check passed |
| F-07 | Hosted deployment review | Done | app | Two-account review and sign-off in [Hosted Deployment Review](2026-11-26-hosted-deployment-review.md); scoped-browser-key residual is a product decision |
| F-08 | Review transition flicker | Done | app | PERF-01/02 applied; before/after samples and 26 review E2E specs pass |
| F-09 | Regression test for the transition | Done | app | `apps/workbench/e2e/review-transition.spec.ts` passes and fails if the graded front reappears without its answer |
| F-10 | Contract-level performance work | Done | app | Batch card-context, stream queue limit, next-card delta, Overview all-time, and exact statistics projections delivered; both slices passed the gates |
| F-11 | PostgreSQL gate (D-22) | Needs future attention | CI | Future job that needs revision: before the first hosted release, re-confirm scope, set `TEST_POSTGRES_URL`, wire `pnpm ci:postgres` into CI, and run it |
| F-12 | Statistics lifecycle (D-36, D-37) | Done | app | One rebuild per purge; deleted history subtracted at read time; schema 60 adds `users.statistics_rule_version`, stale reads fall back to the raw log, and `scripts/recompute_statistics.py` rebuilds (ADR 0210) |
| F-13 | Collision-proof dev tooling (D-39) | Done | app | Launcher allocates every port, Cargo targets are per worktree, Playwright ports are dynamic, two concurrent stacks passed `scripts/smoke_dev_stacks.py`, and a real `pnpm desktop:dev` launch opened the **FSRS Cards** window and reached the API; D-43 added job-object auto-reap, `doctor --clean`, and removed the 5.8 GB old target |
| F-14 | Scoped browser keys after hosted sign-out | Done | app | D-40/ADR 0211: hosted sign-out seals scoped data into an AES-GCM blob with a server-derived key; sign-in restores it. Hosted auth E2E (2 specs), the seal/unseal unit test, the 1,292-test workbench suite, and the frontend build pass |
| F-15 | Large-bin deleted-history subtraction | Done | app | D-41 measured 100,000 deleted logs at ~1.54 s added to Overview; D-42 grouped the deletion complement in SQL and cut it to ~86 ms (392 ms vs 307 ms) with identical buckets |
| F-16 | Frozen desktop backend migration discovery | Done | app | `_known_revisions` now uses `migrations_dir()`, which finds `backend-dist/_internal/migrations`; desktop dev forces the Vite proxy instead of spawning a stale bundled backend (D-40 verification) |
| F-17 | Command palette reopens after Enter | Done | app | The focus trap restored focus to the Commands trigger during the Enter keydown; the input now prevents that default action. Regression: `e2e/command-palette.spec.ts` |
| F-18 | Search equivalence test duration | Done | app | Replaced the 74×28×2 cross-product with every query × six representative sorts and every sort × six representative queries; 50.2s → 11.2s, all queries/sorts still covered |
| F-19 | Per-test Alembic setup cost | Done | app | `tests/conftest.py` migrates one session-scoped template and copies it with SQLite `backup()` per test (~14 ms vs ~1.55 s). Full `pnpm ci:backend` gate: 1,479 passed, 7 skipped in 7m56s vs 23m48s baseline |
| F-20 | Hosted `STORAGE_KEY_SECRET` verification | Done | app | Compose and `.env.example` pass the secret through; bearer-mode startup warns when it is missing; `/v1/auth/storage-key` returns 503 without it. Setting the value on the live host remains an ops step. Fixing the warning exposed Alembic's `fileConfig` disabling app loggers during in-process desktop migrations; `migrations/env.py` now passes `disable_existing_loggers=False` |
| F-21 | Final full release sequence | Needs future attention | app | Registered for later review on 2026-11-28 at the user's request. Run before the next release: Alembic upgrade/downgrade/upgrade round-trip, `pnpm ci:backend`, `pnpm ci:frontend`, `pnpm docs:generate && pnpm docs:check`, 27 review E2E + auth E2E, `pnpm desktop:check`, `pnpm desktop:smoke`, `pnpm desktop:bundle`, and the Rust tests |
