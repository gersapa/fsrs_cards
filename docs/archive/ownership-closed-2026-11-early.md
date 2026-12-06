---
title: "Closed Workstreams — Mid-November 2026"
summary: "Closed workstream records from 2026-11-13 through 2026-11-22."
status: "Archived"
date: "2026-11-22"
---

# Closed Workstreams — Mid-November 2026

- **Status:** Archived; historical workstream records, read-only.
- **Date:** 2026-11-22
- **Archived:** 2026-12-05

Moved out of [Workstream Ownership](../tasks/ownership.md) on 2026-12-05. Read
only when tracing an earlier workstream.

### WS-2026-11-22-retire-exam-revision

- **Slice:** Retire exam_revision and the old exam planner (ADR 0172)
- **Owner:** fsrs-cards-28
- **Status:** closed
- **Integrator:** fsrs-cards-28
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/`
  - `apps/api/tests/`
  - `apps/api/migrations/`
  - `apps/api/pyproject.toml`
  - `apps/api/uv.lock`
  - `apps/workbench/src/`
  - `apps/workbench/tests/`
  - `apps/workbench/e2e/`
  - `packages/api-client/`
  - `apps/desktop/backend/fsrs_cards_api.spec`
  - `scripts/`
  - `deploy/Dockerfile`
  - `deploy/README.md`
  - `.github/actions/`
  - `.github/workflows/`
  - `docs/` except generated index regions and slice records
  - `CLAUDE.md`
  - `README.md`
- **Shared files needed (no write):** none (single active workstream; self-integrated)
- **Scoped verification:**
  - `pnpm ci:backend`
  - `pnpm ci:frontend`
  - `pnpm docs:check`
  - `uv run pytest tests/architecture/test_documentation.py tests/architecture/test_help_coverage.py -q`
- **Integration request:** closed 2026-11-22. Backend 1243 passed / 7 skipped; frontend
  gate green; migration round-trip and desktop smoke at schema 48; see
  `docs/tasks/slices/2026-11-22-retire-exam-revision.md`.

### WS-2026-11-22-rsd-retention

- **Slice:** RSD: retention at a specific date (ADR 0170)
- **Owner:** Claude Code (rsd-retention)
- **Status:** closed
- **Integrator:** Claude Code (rsd-retention)
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/content/`
  - `apps/api/src/fsrs_cards_api/infrastructure/content/`
  - `apps/api/src/fsrs_cards_api/infrastructure/fsrs_adapter/repositories.py`
  - `apps/api/src/fsrs_cards_api/modules/sessions/`
  - `apps/api/src/fsrs_cards_api/modules/import_export/`
  - `apps/api/tests/unit/content/`
  - `apps/api/tests/unit/sessions/`
  - `apps/api/tests/integration/content/`
  - `apps/api/tests/integration/sessions/`
  - `apps/api/tests/integration/transfer/`
  - `apps/workbench/src/shell/rsd.ts`
  - `apps/workbench/src/shell/savedSearches.ts`
  - `apps/workbench/src/panels/browse/`
  - `apps/workbench/src/panels/transfer/export/`
  - `apps/workbench/src/panels/transfer/ExportScreen.tsx`
  - `apps/workbench/tests/`
  - `apps/workbench/e2e/browse-element-filter.spec.ts`
  - `packages/api-client/src/client.ts`
  - `packages/api-client/tests/client.test.ts`
  - `docs/architecture/workbench.md`
  - `docs/architecture/scheduling.md`
  - `docs/help/browse.md`
  - `docs/help/transfer.md`
  - `docs/tasks/slices/2026-11-21-rsd-retention-at-specific-date.md`
- **Shared files needed (no write):**
  - `docs/contracts/openapi.v1.json` — integrator: Claude Code (rsd-retention)
  - `packages/api-client/src/generated/schema.d.ts` — integrator: Claude Code (rsd-retention)
  - `docs/tasks/ownership.md` — integrator: Claude Code (rsd-retention)
  - `docs/tasks/slice-roadmap.md` — integrator: Claude Code (rsd-retention)
  - `docs/tasks/delivered-log.md` — integrator: Claude Code (rsd-retention)
  - `docs/README.md` — integrator: Claude Code (rsd-retention)
- **Scoped verification:**
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `cd apps/api && uv run pytest tests/unit/content tests/integration/content tests/unit/sessions tests/integration/sessions tests/integration/transfer tests/architecture tests/test_openapi_snapshot.py -q`
  - `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
  - `pnpm workbench:typecheck && pnpm workbench:test && pnpm workbench:build`
  - `pnpm --filter @fsrs-cards/workbench exec playwright test e2e/browse-element-filter.spec.ts e2e/browse-interaction.spec.ts e2e/transfer.spec.ts`
  - `pnpm docs:generate && pnpm docs:check`
- **Integration request:** Delivered 2026-11-22; evidence in
  `docs/tasks/slices/2026-11-21-rsd-retention-at-specific-date.md`. Single-session slice;
  the integrator is the same session, so the shared contract, client, and process files
  were edited directly. No schema or migration change.

### WS-2026-11-20-profile-sort-order

- **Slice:** Profile list sort order (UI refinement)
- **Owner:** Claude Code (profile-sort-order)
- **Status:** closed
- **Integrator:** Claude Code (profile-sort-order)
- **Owned paths (write):**
  - `apps/workbench/src/shell/profile/profileModel.ts`
  - `apps/workbench/tests/profileModel.test.ts`
  - `docs/tasks/slices/2026-11-20-profile-sort-order.md`
- **Shared files needed (no write):**
  - `docs/tasks/ownership.md` — integrator: Claude Code (profile-sort-order)
  - `docs/tasks/slice-roadmap.md` — integrator: Claude Code (profile-sort-order)
  - `docs/tasks/delivered-log.md` — integrator: Claude Code (profile-sort-order)
  - `docs/README.md` — integrator: Claude Code (profile-sort-order)
- **Scoped verification:**
  - `pnpm --filter @fsrs-cards/workbench exec vitest run tests/profileModel.test.ts`
  - `pnpm workbench:typecheck`
  - `pnpm ci:frontend`
  - `pnpm docs:check`
- **Integration request:** Delivered 2026-11-20; evidence in
  `docs/tasks/slices/2026-11-20-profile-sort-order.md`. `ci:frontend` passed (54 client,
  1,075 workbench, typechecks, build); ownership test 5 passed; `docs:check` current. The
  architecture documentation suite has one unrelated failure: `docs/help/review.md`'s
  summary exceeds 200 characters, owned by the concurrent help-topic workstream.

### WS-2026-11-20-profile-modal-dialogs

- **Slice:** Profile action modal dialogs (UI refinement)
- **Owner:** Claude Code (profile-modal-dialogs)
- **Status:** closed
- **Integrator:** Claude Code (profile-modal-dialogs)
- **Owned paths (write):**
  - `apps/workbench/src/shell/profile/`
  - `apps/workbench/src/panels/settings/ProfileSettingsSection.tsx`
  - `apps/workbench/src/styles/tokens.css`
  - `apps/workbench/tests/profileModel.test.ts`
  - `docs/help/profiles.md`
  - `docs/architecture/workbench.md`
  - `docs/tasks/slices/2026-11-20-profile-modal-dialogs.md`
- **Shared files needed (no write):**
  - `docs/tasks/ownership.md` — integrator: Claude Code (profile-modal-dialogs)
  - `docs/tasks/slice-roadmap.md` — integrator: Claude Code (profile-modal-dialogs)
  - `docs/tasks/delivered-log.md` — integrator: Claude Code (profile-modal-dialogs)
  - `docs/testing.md` — integrator: Claude Code (profile-modal-dialogs)
  - `docs/README.md` — integrator: Claude Code (profile-modal-dialogs)
- **Scoped verification:**
  - `pnpm workbench:typecheck`
  - `pnpm --filter @fsrs-cards/workbench exec vitest run tests/profileModel.test.ts`
  - `pnpm workbench:test`
  - `pnpm workbench:build`
  - `pnpm ci:frontend`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_ownership.py -q`
  - `pnpm docs:check`
- **Integration request:** Delivered 2026-11-20; evidence in
  `docs/tasks/slices/2026-11-20-profile-modal-dialogs.md`. `ci:frontend` passed
  (54 client, 1,074 workbench, typechecks, build); docs/ownership tests passed. Packaged
  manual drill not run.

### WS-2026-11-20-semantic-index-maintenance

- **Slice:** Semantic index auto-maintenance (ADR 0161)
- **Owner:** fsrs-cards-7d
- **Status:** closed
- **Integrator:** fsrs-cards-7d
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/retrieval/`
  - `apps/api/src/fsrs_cards_api/infrastructure/retrieval/`
  - `apps/api/tests/unit/retrieval/`
  - `apps/api/tests/integration/retrieval/`
  - `apps/workbench/src/shell/semanticIndexPolicy.ts`
  - `apps/workbench/src/shell/semanticIndexer.ts`
  - `apps/workbench/src/shell/semanticIndexIntent.ts`
  - `apps/workbench/src/shell/SemanticIndexProvider.tsx`
  - `apps/workbench/src/shell/StatusBar.tsx`
  - `apps/workbench/src/shell/StatusBar.module.css`
  - `apps/workbench/src/shell/events.ts`
  - `apps/workbench/src/shell/searchPreferences.ts`
  - `apps/workbench/src/panels/settings/BrowserSearchSettingsSection.tsx`
  - `apps/workbench/src/panels/browse/`
  - `apps/workbench/src/panels/quickSearch/`
  - `apps/workbench/src/panels/related/`
  - `apps/workbench/src/panels/transfer/import/ImportResult.tsx`
  - `apps/workbench/tests/semanticIndexPolicy.test.ts`
  - `apps/workbench/tests/semanticIndexer.test.ts`
  - `apps/workbench/tests/semanticIndexIntent.test.ts`
  - `apps/workbench/tests/searchPreferences.test.ts`
  - `apps/workbench/tests/quickSearch.test.ts`
  - `apps/workbench/tests/browseMenuModel.test.ts`
  - `apps/workbench/e2e/semantic-index.spec.ts`
  - `apps/workbench/e2e/browse-semantic.spec.ts`
  - `apps/workbench/e2e/quick-search.spec.ts`
  - `docs/decisions/0161-client-driven-semantic-index-maintenance.md`
  - `docs/tasks/slices/2026-11-20-semantic-index-maintenance.md`
  - `docs/architecture/assistant.md`
  - `docs/architecture/workbench.md`
  - `docs/help/browse.md`
  - `docs/help/assistant.md`
- **Shared files needed (no write):**
  - `packages/api-client/src/client.ts` — integrator: fsrs-cards-7d
  - `packages/api-client/src/generated/schema.d.ts` — integrator: fsrs-cards-7d
  - `docs/contracts/openapi.v1.json` — integrator: fsrs-cards-7d
  - `apps/api/src/fsrs_cards_api/shared/errors.py` — integrator: fsrs-cards-7d
  - `apps/workbench/src/app/App.tsx` — integrator: fsrs-cards-7d
  - `apps/workbench/src/shell/Workbench.tsx` — integrator: fsrs-cards-7d
  - `docs/testing.md` — integrator: fsrs-cards-7d
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-7d
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-7d
  - `docs/tasks/delivered-log.md` — integrator: fsrs-cards-7d
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/retrieval tests/integration/retrieval -q`
  - `cd apps/api && uv run ruff check .`
  - `cd apps/api && uv run mypy src`
  - `pnpm openapi:export`
  - `pnpm client:generate`
  - `pnpm client:typecheck`
  - `pnpm client:test`
  - `pnpm workbench:typecheck`
  - `pnpm workbench:test`
  - `pnpm workbench:build`
  - `pnpm docs:generate`
  - `pnpm docs:check`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_ownership.py -q`
- **Integration request:** Single-session slice; the integrator above is the same session, so shared contract, shell, and process files are edited directly. The uncommitted Browse sidebar work must land before Browser integration; backend and shell-controller phases can proceed now. No schema or migration impact.

### WS-2026-11-20-delimited-transfer-grammar

- **Slice:** Tab/Pipe field separators and quoted comma tag lists (ADR 0160)
- **Owner:** fsrs-cards-delimited-transfer
- **Status:** closed
- **Integrator:** fsrs-cards-delimited-transfer
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/import_export/`
  - `apps/api/src/fsrs_cards_api/infrastructure/import_export/`
  - `apps/api/tests/unit/import_export/`
  - `apps/api/tests/integration/transfer/`
  - `apps/api/tests/integration/sessions/test_import_review.py`
  - `apps/workbench/src/`
  - `apps/workbench/tests/`
  - `apps/workbench/e2e/`
  - `packages/api-client/src/client.ts`
  - `packages/api-client/tests/client.test.ts`
  - `docs/help/transfer.md`
  - `docs/architecture/`
  - `docs/product/PROJECT_BRIEF.md`
  - `docs/testing.md`
  - `docs/decisions/0160-delimited-transfer-grammar.md`
  - `docs/tasks/slices/2026-11-20-delimited-transfer-grammar.md`
- **Shared files needed (no write):**
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-delimited-transfer
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-delimited-transfer
  - `docs/tasks/delivered-log.md` — integrator: fsrs-cards-delimited-transfer
  - `docs/README.md` — integrator: fsrs-cards-delimited-transfer
  - `docs/decisions/README.md` — integrator: fsrs-cards-delimited-transfer
  - `docs/contracts/openapi.v1.json` — integrator: fsrs-cards-delimited-transfer
  - `packages/api-client/src/generated/schema.d.ts` — integrator: fsrs-cards-delimited-transfer
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/import_export tests/integration/transfer tests/integration/sessions tests/test_openapi_snapshot.py -q`
  - `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
  - `pnpm workbench:typecheck && pnpm workbench:test && pnpm workbench:build`
  - `cd apps/workbench && pnpm exec playwright test e2e/transfer.spec.ts e2e/transfer-fszd.spec.ts e2e/transfer-report.spec.ts e2e/import-review.spec.ts`
  - `pnpm docs:generate && pnpm docs:check`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_ownership.py -q`
- **Integration request:** Delivered in the working tree on 2026-11-20. Evidence is in
  [the slice record](../tasks/slices/2026-11-20-delimited-transfer-grammar.md). The OpenAPI snapshot
  and generated client were regenerated; there is no schema or migration change.

### WS-2026-11-20-browse-sidebar-stack

- **Slice:** Browse filter sidebar stack and full tree (ADR 0159)
- **Owner:** fsrs-cards-browse-sidebar
- **Status:** closed
- **Integrator:** fsrs-cards-browse-sidebar
- **Owned paths (write):**
  - `apps/workbench/src/panels/browse/`
  - `apps/workbench/src/shell/tagTree.ts`
  - `apps/workbench/src/shell/sidebarStack.ts`
  - `apps/workbench/src/shell/sidebarStackLayout.ts`
  - `apps/workbench/src/shell/sidebar/SidebarStack.tsx`
  - `apps/workbench/tests/tagTree.test.ts`
  - `apps/workbench/tests/browseSectionStack.test.ts`
  - `apps/workbench/tests/sidebarStack.test.ts`
  - `apps/workbench/tests/browseMenuModel.test.ts`
  - `apps/workbench/e2e/browse-filters.spec.ts`
  - `apps/workbench/e2e/decks-sidebar.spec.ts`
  - `docs/help/browse.md`
  - `docs/architecture/workbench.md`
  - `docs/decisions/0159-browse-sidebar-section-stack.md`
  - `docs/tasks/slices/2026-11-20-browse-sidebar-stack.md`
- **Shared files needed (no write):**
  - `apps/workbench/src/shell/ContextualSidebar.tsx` — integrator: fsrs-cards-browse-sidebar
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-browse-sidebar
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-browse-sidebar
  - `docs/tasks/delivered-log.md` — integrator: fsrs-cards-browse-sidebar
  - `docs/README.md` — integrator: fsrs-cards-browse-sidebar
  - `docs/decisions/README.md` — integrator: fsrs-cards-browse-sidebar
- **Scoped verification:**
  - `pnpm workbench:typecheck`
  - `pnpm workbench:test`
  - `pnpm workbench:build`
  - `cd apps/workbench && pnpm exec playwright test e2e/browse-*.spec.ts`
  - `cd apps/workbench && pnpm exec playwright test e2e/decks-sidebar.spec.ts e2e/decks-tree.spec.ts e2e/overview.spec.ts e2e/shell-boot.spec.ts e2e/notes-authoring.spec.ts`
  - `pnpm docs:generate && pnpm docs:check`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_ownership.py -q`
- **Integration request:** Delivered in the working tree on 2026-11-20. Evidence is in
  [the slice record](../tasks/slices/2026-11-20-browse-sidebar-stack.md). No API, OpenAPI,
  generated-client, schema, or migration change.

### WS-2026-11-20-browse-match-selection

- **Slice:** Browse whole-match selection (ADR 0158)
- **Owner:** fsrs-cards-browse-match
- **Status:** closed
- **Integrator:** fsrs-cards-browse-match
- **Owned paths (write):**
  - `apps/workbench/src/panels/browse/`
  - `apps/workbench/tests/browseMenuModel.test.ts`
  - `apps/workbench/e2e/browse-pager.spec.ts`
  - `docs/help/browse.md`
  - `docs/architecture/workbench.md`
  - `docs/decisions/0158-browser-match-set-selection.md`
  - `docs/tasks/slices/2026-11-20-browse-match-selection.md`
- **Shared files needed (no write):**
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-browse-match
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-browse-match
  - `docs/tasks/delivered-log.md` — integrator: fsrs-cards-browse-match
  - `docs/README.md` — integrator: fsrs-cards-browse-match
  - `docs/decisions/README.md` — integrator: fsrs-cards-browse-match
- **Scoped verification:**
  - `pnpm workbench:typecheck`
  - `pnpm --filter @fsrs-cards/workbench exec vitest run tests/browseMenuModel.test.ts`
  - `pnpm workbench:test`
  - `pnpm workbench:build`
  - `cd apps/workbench && pnpm exec playwright test e2e/browse-pager.spec.ts`
  - `pnpm docs:generate && pnpm docs:check`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_ownership.py -q`
- **Integration request:** Delivered in the working tree on 2026-11-20. Workbench
  typecheck, 33 targeted Vitest tests, 966 full workbench tests, the production build, the
  two-test pager Playwright spec, `docs:generate`/`docs:check`, and the 17 documentation
  and ownership architecture tests passed. Evidence is in
  [the slice record](../tasks/slices/2026-11-20-browse-match-selection.md). No API, OpenAPI,
  generated client, schema, or migration change.

### WS-2026-11-19-transfer-redesign

- **Slice:** Import/export redesign, slices 0–12 (ADRs 0156, 0157)
- **Owner:** fsrs-cards-transfer-redesign
- **Status:** closed
- **Integrator:** fsrs-cards-transfer-redesign
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/import_export/`
  - `apps/api/src/fsrs_cards_api/infrastructure/import_export/`
  - `apps/api/src/fsrs_cards_api/modules/content/`
  - `apps/api/tests/unit/import_export/`
  - `apps/api/tests/integration/transfer/`
  - `apps/api/tests/integration/content/`
  - `scripts/split_fszc.py`
  - `scripts/split_fszd.py`
  - `scripts/make_fszc_sample.py`
  - `scripts/make_fszc_set_sample.py`
  - `packages/api-client/src/client.ts`
  - `packages/api-client/tests/client.test.ts`
  - `apps/workbench/src/panels/transfer/`
  - `apps/workbench/src/panels/browse/`
  - `apps/workbench/src/noteEditor/NoteEditor.tsx`
  - `apps/workbench/src/shell/transferExport.ts`
  - `apps/workbench/src/shell/browseNotesIntent.ts`
  - `apps/workbench/src/shell/ExportMenu.tsx`
  - `apps/workbench/src/shell/events.ts`
  - `apps/workbench/src/shell/Workbench.tsx`
  - `apps/workbench/src/shell/deckTree/DeckTreeProvider.tsx`
  - `apps/workbench/src/platform/saveStream.ts`
  - `apps/workbench/src/platform/saveLocation.ts`
  - `apps/workbench/src/platform/types.ts`
  - `apps/workbench/src/platform/browser.ts`
  - `apps/workbench/src/platform/tauri.ts`
  - `apps/workbench/tests/`
  - `apps/workbench/e2e/`
  - `docs/decisions/0156-unified-transfer-surface.md`
  - `docs/decisions/0157-uworld-v2-and-split-sets.md`
  - `docs/tasks/slices/2026-11-19-transfer-redesign*.md`
  - `docs/help/transfer.md`
  - `docs/architecture/database.md`
  - `docs/architecture/workbench.md`
  - `docs/architecture/overview.md`
  - `docs/architecture/synchronization.md`
  - `docs/product/PROJECT_BRIEF.md`
  - `docs/testing.md`
  - `CLAUDE.md`
- **Shared files needed (no write):**
  - `docs/contracts/openapi.v1.json` — integrator: fsrs-cards-transfer-redesign
  - `packages/api-client/src/generated/schema.d.ts` — integrator: fsrs-cards-transfer-redesign
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-transfer-redesign
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-transfer-redesign
  - `docs/tasks/delivered-log.md` — integrator: fsrs-cards-transfer-redesign
  - `docs/README.md` — integrator: fsrs-cards-transfer-redesign
  - `docs/decisions/README.md` — integrator: fsrs-cards-transfer-redesign
  - `apps/api/tests/architecture/` — integrator: fsrs-cards-transfer-redesign
- **Scoped verification:**
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `cd apps/api && uv run pytest tests/unit/import_export tests/integration/transfer tests/integration/content -q`
  - `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
  - `pnpm ci:frontend`
  - `cd apps/workbench && pnpm exec playwright test e2e/transfer.spec.ts e2e/transfer-fsz.spec.ts e2e/transfer-fszd.spec.ts e2e/transfer-fszc.spec.ts e2e/transfer-fszc-set.spec.ts e2e/transfer-report.spec.ts e2e/import-review.spec.ts`
  - `pnpm docs:generate && pnpm docs:check`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/test_openapi_snapshot.py -q`
- **Integration request:** Delivered 2026-11-19 on branch `transfer-redesign`
  (`466b72e..2f947c7`, plus the documentation commit). Evidence and per-slice commits are in
  `docs/tasks/slices/2026-11-19-transfer-redesign.md`.

### WS-2026-11-18-content-recycle-bin

- **Slice:** Slice 32 — Cards and notes Recycle Bin (ADR 0152)
- **Owner:** fsrs-cards-1a
- **Status:** closed
- **Integrator:** fsrs-cards-1a
- **Owned paths (write):**
  - `apps/api/migrations/versions/0047_content_recycle_bin.py`
  - `apps/api/src/fsrs_cards_api/modules/recycle_bin/`
  - `apps/api/src/fsrs_cards_api/infrastructure/recycle_bin/`
  - `apps/api/src/fsrs_cards_api/modules/content/`
  - `apps/api/src/fsrs_cards_api/infrastructure/content/`
  - `apps/api/src/fsrs_cards_api/modules/retrieval/`
  - `apps/api/src/fsrs_cards_api/infrastructure/retrieval/`
  - `apps/api/src/fsrs_cards_api/modules/import_export/`
  - `apps/api/src/fsrs_cards_api/infrastructure/import_export/`
  - `apps/api/src/fsrs_cards_api/modules/assistant/service.py`
  - `apps/api/src/fsrs_cards_api/infrastructure/database/schema.py`
  - `apps/api/src/fsrs_cards_api/app_factory.py`
  - `apps/api/src/fsrs_cards_api/composition.py`
  - `apps/api/src/fsrs_cards_api/shared/errors.py`
  - `apps/api/tests/integration/recycle_bin/`
  - `apps/api/tests/integration/test_migration_0047.py`
  - `apps/workbench/src/panels/recycle-bin/`
  - `apps/workbench/src/shell/ConfirmDialog.tsx`
  - `apps/workbench/src/shell/ConfirmDialog.module.css`
  - `apps/workbench/src/shell/layout/schema.ts`
  - `apps/workbench/src/shell/activities.ts`
  - `apps/workbench/src/shell/ActivityBar.tsx`
  - `apps/workbench/src/shell/Workbench.tsx`
  - `apps/workbench/src/shell/events.ts`
  - `apps/workbench/src/shell/help.ts`
  - `apps/workbench/src/panels/browse/BrowsePanel.tsx`
  - `apps/workbench/tests/recycleBinModel.test.ts`
  - `apps/workbench/e2e/recycle-bin.spec.ts`
  - `apps/workbench/e2e/browse-interaction.spec.ts`
  - `packages/api-client/src/client.ts`
  - `packages/api-client/tests/client.test.ts`
  - `docs/decisions/0152-content-recycle-bin.md`
  - `docs/tasks/slices/2026-11-18-content-recycle-bin.md`
  - `docs/help/recycle-bin.md`
  - `docs/help/browse.md`
  - `docs/help/note-editor.md`
  - `docs/architecture/database.md`
  - `docs/architecture/domain-model.md`
  - `docs/architecture/workbench.md`
  - `docs/architecture/overview.md`
  - `docs/architecture/scheduling.md`
  - `docs/product/PROJECT_BRIEF.md`
- **Shared files needed (no write):**
  - `docs/contracts/openapi.v1.json` — integrator: fsrs-cards-1a
  - `packages/api-client/src/generated/schema.d.ts` — integrator: fsrs-cards-1a
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-1a
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-1a
  - `docs/tasks/delivered-log.md` — integrator: fsrs-cards-1a
  - `docs/README.md` — integrator: fsrs-cards-1a
  - `docs/decisions/README.md` — integrator: fsrs-cards-1a
  - `apps/api/tests/architecture/` — integrator: fsrs-cards-1a
- **Scoped verification:**
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `cd apps/api && uv run pytest tests/integration/recycle_bin tests/integration/content tests/integration/sessions tests/integration/transfer tests/integration/maintenance tests/integration/test_migration_0047.py tests/integration/test_migrations.py tests/architecture tests/test_openapi_snapshot.py -q`
  - `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
  - `pnpm workbench:typecheck && pnpm workbench:test && pnpm workbench:build`
  - `pnpm workbench:e2e -- recycle-bin.spec.ts browse-interaction.spec.ts`
  - `pnpm docs:generate && pnpm docs:check`
- **Integration request:** Delivered in the working tree on 2026-11-18. Backend ruff/mypy, the scoped integration suites, 904 workbench tests, the recycle-bin and Browse Playwright specs, and the documentation checks passed.

Archive closed records here, newest first, and remove their active claims. Do not leave a
stale active record.

### WS-2026-11-17-full-collection-export

- **Slice:** Slice 31 — Full collection export/import (`.fsz`), ADR 0151
- **Owner:** fsrs-cards-62
- **Status:** closed
- **Integrator:** fsrs-cards-62
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/modules/import_export/`
  - `apps/api/src/fsrs_cards_api/infrastructure/import_export/`
  - `apps/api/src/fsrs_cards_api/modules/media/`
  - `apps/api/src/fsrs_cards_api/infrastructure/media/`
  - `apps/api/src/fsrs_cards_api/shared/media_references.py`
  - `apps/api/tests/unit/import_export/`
  - `apps/api/tests/integration/transfer/`
  - `apps/api/tests/integration/media/`
  - `apps/workbench/src/panels/transfer/`
  - `apps/workbench/src/panels/media/`
  - `apps/workbench/src/platform/saveStream.ts`
  - `apps/workbench/src/platform/download.ts`
  - `apps/workbench/tests/`
  - `apps/workbench/e2e/transfer-fsz.spec.ts`
  - `apps/workbench/e2e/transfer-fszd.spec.ts`
  - `scripts/split_fszd.py`
  - `docs/decisions/0151-full-collection-archive.md`
  - `docs/tasks/slices/2026-11-17-full-collection-export.md`
  - `docs/architecture/database.md`
  - `docs/architecture/workbench.md`
  - `docs/architecture/overview.md`
  - `docs/help/transfer.md`
  - `docs/help/media.md`
  - `docs/help/backups.md`
  - `docs/product/PROJECT_BRIEF.md`
- **Shared files needed (no write):**
  - `docs/contracts/openapi.v1.json` — integrator: fsrs-cards-62
  - `packages/api-client/src/generated/schema.d.ts` — integrator: fsrs-cards-62
  - `packages/api-client/src/client.ts` — integrator: fsrs-cards-62
  - `docs/tasks/ownership.md` — integrator: fsrs-cards-62
  - `docs/tasks/slice-roadmap.md` — integrator: fsrs-cards-62
  - `docs/tasks/delivered-log.md` — integrator: fsrs-cards-62
  - `docs/README.md` — integrator: fsrs-cards-62
  - `docs/decisions/README.md` — integrator: fsrs-cards-62
  - `docs/testing.md` — integrator: fsrs-cards-62
- **Scoped verification:**
  - `cd apps/api && uv run ruff check . && uv run mypy src`
  - `cd apps/api && uv run pytest tests/unit/import_export tests/integration/transfer tests/integration/media -q`
  - `pnpm openapi:export && pnpm client:generate && pnpm client:typecheck && pnpm client:test`
  - `pnpm workbench:typecheck && pnpm workbench:test && pnpm workbench:build`
  - `pnpm --filter @fsrs-cards/workbench e2e e2e/transfer-fszd.spec.ts`
  - `pnpm docs:generate && pnpm docs:check`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py -q`
- **Integration request:** integrated in the working tree on 2026-11-18. Backend full suite,
  scoped suites, ruff, mypy, OpenAPI/client regeneration, workbench typecheck/tests/build,
  the `.fsz` Playwright spec, and documentation checks passed. Evidence:
  `docs/tasks/slices/2026-11-17-full-collection-export.md`.

### WS-2026-11-17-profile-lifecycle

- **Slice:** Profile lifecycle — never-empty registry and last-profile replacement (ADR 0150)
- **Owner:** Claude Code (profile-lifecycle)
- **Status:** closed
- **Integrator:** Claude Code (profile-lifecycle)
- **Owned paths (write):**
  - `apps/desktop/src-tauri/src/profiles.rs`
  - `apps/desktop/src-tauri/src/backend.rs`
  - `apps/workbench/src/shell/profile/`
  - `apps/workbench/src/panels/settings/ProfileSettingsSection.tsx`
  - `apps/workbench/tests/profileModel.test.ts`
  - `docs/decisions/0150-never-empty-profile-registry.md`
  - `docs/architecture/overview.md`
  - `docs/architecture/database.md`
  - `docs/architecture/workbench.md`
  - `docs/help/profiles.md`
- **Shared files needed (no write):**
  - `docs/tasks/ownership.md` — integrator: Claude Code (profile-lifecycle)
  - `docs/tasks/slice-roadmap.md` — integrator: Claude Code (profile-lifecycle)
  - `docs/tasks/slices/` — integrator: Claude Code (profile-lifecycle)
  - `docs/tasks/delivered-log.md` — integrator: Claude Code (profile-lifecycle)
  - `docs/testing.md` — integrator: Claude Code (profile-lifecycle)
  - `docs/README.md` — integrator: Claude Code (profile-lifecycle)
  - `docs/decisions/README.md` — integrator: Claude Code (profile-lifecycle)
- **Scoped verification:**
  - `cargo fmt --manifest-path apps/desktop/src-tauri/Cargo.toml -- --check`
  - `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml`
  - `pnpm desktop:check`
  - `pnpm workbench:typecheck`
  - `pnpm --filter @fsrs-cards/workbench exec vitest run tests/profileModel.test.ts`
  - `pnpm workbench:build`
  - `cd apps/api && uv run pytest tests/integration/profiles -q`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_ownership.py -q`
  - `pnpm docs:check`
- **Integration request:** Delivered 2026-11-17; evidence in
  `docs/tasks/slices/2026-11-17-last-profile-lifecycle.md`. `cargo test` 35 passed,
  profileModel Vitest 13 passed, `tests/integration/profiles` 10 passed, workbench
  typecheck/build and `desktop:check` passed. Packaged desktop drill not run.

### WS-2026-11-14-adaptive-embedding

- **Slice:** Adaptive embedding provider policy (ADR 0145)
- **Owner:** Claude Code (adaptive-embedding)
- **Status:** closed
- **Integrator:** Claude Code (adaptive-embedding)
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/retrieval/`
  - `apps/api/tests/unit/retrieval/`
  - `apps/api/tests/integration/retrieval/`
  - `apps/api/scripts/benchmark_embedding.py`
  - `apps/api/scripts/simulate_semantic_searches.py`
  - `apps/api/src/fsrs_cards_api/modules/retrieval/ports.py`
  - `apps/api/src/fsrs_cards_api/modules/retrieval/service.py`
  - `apps/api/src/fsrs_cards_api/composition.py`
  - `docs/decisions/0145-adaptive-embedding-provider-policy.md`
  - `docs/tasks/slices/2026-11-14-adaptive-embedding-policy.md`
  - `docs/architecture/assistant.md`
  - `deploy/README.md`
- **Shared files needed (no write):**
  - `docs/tasks/ownership.md` — integrator: Claude Code (adaptive-embedding)
  - `docs/tasks/slice-roadmap.md` — integrator: Claude Code (adaptive-embedding)
  - `docs/testing.md` — integrator: Claude Code (adaptive-embedding)
  - `docs/README.md` — integrator: Claude Code (adaptive-embedding)
  - `docs/decisions/README.md` — integrator: Claude Code (adaptive-embedding)
  - `docs/tasks/delivered-log.md` — integrator: Claude Code (adaptive-embedding)
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/retrieval tests/integration/retrieval -q`
  - `cd apps/api && uv run pytest tests/unit/retrieval/test_policy.py -q`
  - `cd apps/api && uv run ruff check .`
  - `cd apps/api && uv run mypy src`
  - `pnpm docs:check`
- **Integration request:** Delivered 2026-11-14; evidence in
  `docs/tasks/slices/2026-11-14-adaptive-embedding-policy.md`. No schema, migration,
  OpenAPI, or workbench change.

### WS-2026-11-13-gpu-embedding

- **Slice:** GPU embedding execution provider (ADR 0143)
- **Owner:** Claude Code (gpu-embedding)
- **Status:** closed
- **Integrator:** Claude Code (gpu-embedding)
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/retrieval/`
  - `apps/api/tests/unit/retrieval/`
  - `apps/api/tests/integration/retrieval/`
  - `apps/api/scripts/benchmark_embedding.py`
  - `apps/api/pyproject.toml`
  - `apps/api/uv.lock`
  - `apps/desktop/backend/fsrs_cards_api.spec`
  - `scripts/build_desktop_backend.py`
  - `scripts/smoke_desktop_backend.py`
  - `docs/decisions/0143-gpu-embedding-execution-provider.md`
  - `docs/tasks/slices/2026-11-13-gpu-embedding.md`
  - `docs/architecture/assistant.md`
  - `deploy/README.md`
- **Shared files needed (no write):**
  - `docs/tasks/ownership.md` — integrator: Claude Code (gpu-embedding)
  - `docs/tasks/slice-roadmap.md` — integrator: Claude Code (gpu-embedding)
  - `docs/testing.md` — integrator: Claude Code (gpu-embedding)
  - `docs/README.md` — integrator: Claude Code (gpu-embedding)
  - `docs/decisions/README.md` — integrator: Claude Code (gpu-embedding)
  - `docs/tasks/delivered-log.md` — integrator: Claude Code (gpu-embedding)
- **Scoped verification:**
  - `cd apps/api && uv run pytest tests/unit/retrieval tests/integration/retrieval -q`
  - `cd apps/api && uv run pytest tests/unit -q`
  - `pnpm ci:backend`
  - `cd apps/api && uv run ruff check .`
  - `cd apps/api && uv run mypy src`
  - `cd apps/api && uv run pytest tests/architecture tests/test_openapi_snapshot.py -q`
  - `cd apps/api && uv run pytest tests/architecture/test_documentation.py tests/architecture/test_ownership.py -q`
  - `pnpm docs:check`
  - `pnpm desktop:backend:build`; `pnpm desktop:smoke`; `pnpm desktop:bundle`
- **Integration request:** Delivered 2026-11-13; evidence in
  `docs/tasks/slices/2026-11-13-gpu-embedding.md`. No schema, migration, or OpenAPI
  change. `pnpm ci:backend` passed (1,003 passed, 7 skipped) with the concurrently
  delivered review-log slices in the same tree.

### WS-2026-11-13-review-log-id-blob

- **Slice:** Slice 24 — `log_id` as a 16-byte BLOB (ADR 0144)
- **Owner:** Claude Code (review-log compaction)
- **Status:** closed
- **Integrator:** Claude Code (review-log compaction)
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/fsrs_adapter/types.py`
  - `apps/api/src/fsrs_cards_api/infrastructure/fsrs_adapter/models.py`
  - `apps/api/src/fsrs_cards_api/infrastructure/sessions/models.py`
  - `apps/api/src/fsrs_cards_api/infrastructure/reviews/models.py`
  - `apps/api/migrations/versions/0046_review_log_id_blob.py`
  - `apps/api/tests/integration/test_migration_0046.py`
  - `apps/api/tests/integration/test_migrations.py`
  - `apps/api/tests/integration/test_desktop_entry.py`
  - `apps/api/tests/integration/maintenance/test_maintenance_api.py`
  - `apps/api/tests/integration/transfer/test_transfer.py`
  - `apps/api/tests/unit/backup/test_backup_service.py`
  - `docs/architecture/database.md`
  - `docs/testing.md`
  - `docs/decisions/0144-review-log-id-blob.md`
- **Shared files needed (no write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/database/schema.py` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/slice-roadmap.md` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/ownership.md` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/delivered-log.md` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/slices/` — integrator: Claude Code (review-log compaction)
  - `docs/README.md` — integrator: Claude Code (review-log compaction)
  - `docs/decisions/README.md` — integrator: Claude Code (review-log compaction)
- **Scoped verification:**
  - `cd apps/api && uv run ruff check .`
  - `cd apps/api && uv run mypy src`
  - `cd apps/api && uv run pytest tests/architecture tests/integration/test_migrations.py tests/integration/test_migration_0046.py tests/integration/fsrs_store tests/integration/test_desktop_entry.py tests/integration/maintenance tests/integration/transfer tests/unit/backup -q`
  - `pnpm docs:check`
  - `pnpm openapi:export` with an empty generated diff
  - `pnpm ci:postgres` when `TEST_POSTGRES_URL` is set
- **Integration request:** Delivered 2026-11-13; evidence in
  `docs/tasks/slices/2026-11-13-review-log-id-blob.md`. The compaction program is complete.

### WS-2026-11-13-review-log-compact

- **Slice:** Slice 23 — Lossless local encodings and merged index (ADR 0142)
- **Owner:** Claude Code (review-log compaction)
- **Status:** closed
- **Integrator:** Claude Code (review-log compaction)
- **Owned paths (write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/fsrs_adapter/`
  - `apps/api/src/fsrs_cards_api/infrastructure/content/browser_index.py`
  - `apps/api/migrations/versions/0045_review_log_compact.py`
  - `apps/api/tests/integration/test_migration_0045.py`
  - `apps/api/tests/integration/test_migrations.py`
  - `apps/api/tests/integration/fsrs_store/`
  - `apps/api/tests/integration/postgres/test_postgres_store.py`
  - `apps/api/tests/integration/test_desktop_entry.py`
  - `apps/api/tests/integration/maintenance/test_maintenance_api.py`
  - `apps/api/tests/integration/transfer/test_transfer.py`
  - `apps/api/tests/unit/backup/test_backup_service.py`
  - `apps/api/tests/integration/content/search_corpus.py`
  - `docs/architecture/database.md`
  - `docs/testing.md`
  - `docs/decisions/0142-review-log-compaction.md`
- **Shared files needed (no write):**
  - `apps/api/src/fsrs_cards_api/infrastructure/database/schema.py` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/slice-roadmap.md` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/ownership.md` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/delivered-log.md` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/slices/` — integrator: Claude Code (review-log compaction)
  - `docs/README.md` — integrator: Claude Code (review-log compaction)
  - `docs/decisions/README.md` — integrator: Claude Code (review-log compaction)
- **Scoped verification:**
  - `cd apps/api && uv run ruff check .`
  - `cd apps/api && uv run mypy src`
  - `cd apps/api && uv run pytest tests/architecture tests/integration/test_migrations.py tests/integration/test_migration_0045.py tests/integration/fsrs_store tests/integration/test_desktop_entry.py tests/integration/maintenance tests/integration/transfer tests/unit/backup -q`
  - `pnpm docs:check`
  - `pnpm openapi:export` with an empty generated diff
  - `pnpm ci:postgres` when `TEST_POSTGRES_URL` is set
- **Integration request:** Delivered 2026-11-13; evidence in
  `docs/tasks/slices/2026-11-13-review-log-compact.md`. Slice 24 is not started.

### WS-2026-11-13-review-log-benchmark

- **Slice:** Slice 22 — Review-log benchmark harness (ADR 0142 program)
- **Owner:** Claude Code (review-log compaction)
- **Status:** closed
- **Integrator:** Claude Code (review-log compaction)
- **Owned paths (write):**
  - `apps/api/scripts/benchmark_review_logs.py`
  - `apps/api/tests/integration/test_review_log_benchmark.py`
- **Shared files needed (no write):**
  - `docs/tasks/slice-roadmap.md` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/ownership.md` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/delivered-log.md` — integrator: Claude Code (review-log compaction)
  - `docs/tasks/slices/` — integrator: Claude Code (review-log compaction)
  - `docs/README.md` — integrator: Claude Code (review-log compaction)
  - `docs/testing.md` — integrator: Claude Code (review-log compaction)
- **Scoped verification:**
  - `cd apps/api && uv run ruff check scripts/benchmark_review_logs.py tests/integration/test_review_log_benchmark.py`
  - `cd apps/api && uv run mypy src`
  - `cd apps/api && uv run pytest tests/integration/test_review_log_benchmark.py -q`
  - `cd apps/api && uv run pytest tests/architecture/test_ownership.py -q`
  - `pnpm docs:check`
- **Integration request:** Delivered 2026-11-13; evidence in
  `docs/tasks/slices/2026-11-13-review-log-benchmark.md`. Slice 23 is not started.
