---
title: "Architecture Decision Records"
summary: "Index of every architecture decision record, numbered 0001–0280."
status: "Active"
date: "2026-12-25"
---

# Architecture Decision Records

- **Status:** 280 accepted records, numbered 0001–0280; this page indexes every ADR.
- **Date:** 2026-12-25

Accepted ADRs are historical. Do not edit an accepted record to change its meaning; write a
new ADR that supersedes or amends it, and update this index. The record itself remains the
authority for its decision, status, and supersession history.

## Index

| ADR | Decision |
|---|---|
| 0001 | [Repository, stack, and monorepo layout](0001-repository-stack-and-monorepo.md) |
| 0002 | [Local profile and user scoping](0002-local-profile-and-user-scoping.md) |
| 0003 | [SQLite-first portable library](0003-sqlite-first-portable-schema.md) |
| 0004 | [Notes, cards, and built-in note types](0004-notes-cards-and-note-types.md) |
| 0005 | [fsrs-core boundary](0005-fsrs-core-boundary.md) |
| 0006 | [exam_revision boundary and persistence](0006-exam-revision-boundary.md) |
| 0007 | [Multiple-choice storage and presentation](0007-multiple-choice-storage-and-presentation.md) |
| 0008 | [OpenAPI snapshot and generated client](0008-openapi-snapshot-and-generated-client.md) |
| 0009 | [Dockview workbench shell and versioned layout](0009-workbench-shell.md) |
| 0010 | [Tauri dev shell and deferred packaging](0010-tauri-dev-shell.md) |
| 0011 | [Import/export scope](0011-import-export-scope.md) |
| 0012 | [Priority model and session ordering](0012-priority-model-and-ordering.md) |
| 0013 | [Desired retention scopes and rescheduling](0013-desired-retention-scopes.md) |
| 0014 | [Sessions, scopes, and persistence](0014-sessions-scopes-and-persistence.md) |
| 0015 | [Weighted review allocation](0015-weighted-review-allocation.md) |
| 0016 | [Review ahead and filtered review](0016-review-ahead-and-filtered-review.md) |
| 0017 | [Session randomization](0017-randomization.md) |
| 0018 | [Daily-limit accounting and the session queue](0018-daily-limit-accounting-and-session-queue.md) |
| 0019 | [Statistics, plan staleness, and notifications](0019-statistics-and-plan-staleness.md) |
| 0020 | [Exam priority versus user priority](0020-exam-priority-versus-user-priority.md) |
| 0021 | [Hosted authentication and PostgreSQL deployment](0021-hosted-auth-and-postgresql.md) |
| 0022 | [Desktop backend sidecar and Windows installer](0022-desktop-sidecar-and-installer.md) |
| 0023 | [Hosted email/password identity](0023-hosted-identity.md) |
| 0024 | [Desktop library backups and in-app restore](0024-desktop-backups-and-restore.md) |
| 0025 | [Deck/subdeck priority weighting](0025-deck-priority-weighting.md) |
| 0026 | [Anki-style display order as preset defaults](0026-anki-display-order-defaults.md) |
| 0027 | [Leeches, suspension, timers, and auto advance](0027-leeches-suspension-timers.md) |
| 0028 | [Review card-actions menu, flags, burials, and note actions](0028-review-card-actions.md) |
| 0029 | [Note editor preview, card options, and note-level card defaults](0029-note-editor-preview-and-card-options.md) |
| 0030 | [Note-type management, default types, and dialog help](0030-note-type-management.md) |
| 0031 | [Terminology: note, note type, template, card type, card](0031-terminology-note-type-template-card.md) |
| 0032 | [Editable note-type fields and copy-on-write built-ins](0032-field-customization.md) |
| 0033 | [Editable card templates (card types)](0033-template-editing.md) |
| 0034 | [Changing a saved note's type, and the Note Types panel](0034-change-note-type.md) |
| 0035 | [Editor toolbar and stacked card preview](0035-editor-toolbar-and-stacked-preview.md) |
| 0036 | [Card browser and its search syntax](0036-card-browser.md) |
| 0037 | [Assistant chat layout and local conversation history](0037-assistant-chat-layout.md) |
| 0038 | [Tab-free central workspace with splits and detached panes](0038-single-pane-workspace.md) |
| 0039 | [Embedded card editor in the browser](0039-browser-card-editor.md) |
| 0040 | [Per-card-type template CSS](0040-per-template-css.md) |
| 0041 | [DeepSeek web search for the assistant](0041-assistant-deepseek-web-search.md) |
| 0042 | [Assistant library read tools](0042-assistant-library-read-tools.md) |
| 0043 | [Six-color flag palette shown inline in the review menu](0043-review-flag-palette.md) |
| 0044 | [Assistant web search across providers](0044-assistant-web-search-all-providers.md) |
| 0045 | [Review stream, sets, and sessions](0045-review-stream-sets-and-sessions.md) |
| 0046 | [Field-based Multiple Choice and multi-select presentations](0046-field-based-multiple-choice.md) |
| 0047 | [Positional note-type conversion and editor draft retention](0047-positional-note-type-conversion.md) |
| 0048 | [Multiple Choice CSV column convention](0048-multiple-choice-csv-convention.md) |
| 0049 | [Typed-answer review and cloze hints](0049-typed-answer-and-cloze-hints.md) |
| 0050 | [Template-driven Multiple Choice virtual fields](0050-template-driven-multiple-choice.md) |
| 0051 | [Deck options entry and audio placeholders in the review menu](0051-review-menu-deck-options-and-audio-placeholders.md) |
| 0052 | [Import formats, positional mapping, and stable note identity](0052-import-formats-and-note-identity.md) |
| 0053 | [Note identity, revisions, and canonical content hashing](0053-note-identity-and-content-hashing.md) |
| 0054 | [Library JSON v2 and positional CSV export](0054-library-json-v2-and-positional-csv-export.md) |
| 0055 | [Scoped export levels and simple CSV](0055-scoped-export-levels.md) |
| 0056 | [Study Mode selector and dormant exam-optimized review](0056-study-mode-selector.md) |
| 0057 | [Query-scoped summaries and filtered sessions](0057-query-scoped-summaries-and-filtered-sessions.md) |
| 0058 | [Markdown and a safe HTML subset for card fields](0058-markdown-and-safe-html-fields.md) |
| 0059 | [Assistant capability broker and proposal approval boundary](0059-assistant-capability-broker-and-proposals.md) |
| 0060 | [AI Inbox and schema-aware note proposals](0060-ai-inbox-and-schema-aware-note-proposals.md) |
| 0061 | [Local semantic retrieval](0061-local-semantic-retrieval.md) |
| 0062 | [External assistant bridge (MCP)](0062-external-assistant-mcp-bridge.md) |
| 0063 | [Browser card drag updates for flags, decks, and tags](0063-browser-card-drag-updates.md) |
| 0064 | [Quick Search panel and card-level review](0064-quick-search-panel.md) |
| 0065 | [Browse drag confirmation, undo, and redo](0065-browse-drag-confirmation-and-history.md) |
| 0066 | [Browser row keyboard navigation and context menu](0066-browser-row-keyboard-and-context-menu.md) |
| 0067 | [Today buckets use query-scoped summaries](0067-today-buckets-use-query-summaries.md) |
| 0068 | [Sidebar row context menus and pin undo/redo](0068-sidebar-row-context-menus-and-pin-undo.md) |
| 0069 | [Quick Search hover preview overlays the result rows](0069-quick-search-preview-overlays-results.md) |
| 0070 | [Multilingual local embedding model](0070-multilingual-embedding-model.md) |
| 0071 | [Activity icons toggle the sidebar only](0071-sidebar-only-activity-bar.md) |
| 0072 | [Semantic mode in the card browser](0072-browse-semantic-mode.md) |
| 0073 | [Fast Add note capture](0073-fast-add-note-capture.md) |
| 0074 | [Optional answer on the basic note types](0074-optional-basic-answer.md) |
| 0075 | [Local semantic suggestions in Fast Add](0075-fast-add-semantic-suggestions.md) |
| 0076 | [Browser search query plan, maintained read model, and Match case](0076-browser-search-read-model.md) |
| 0077 | [One-row-per-card browser projection](0077-browser-card-projection.md) |
| 0078 | [Browse menu bar and detached-pane overlays](0078-browse-menu-bar.md) |
| 0079 | [Today due buckets partition active cards by study day](0079-today-due-buckets-by-study-day.md) |
| 0080 | [Search settings, semantic ranking display, and scope](0080-search-settings-and-semantic-ranking.md) |
| 0081 | [Session recycle bin, soft delete, and permanent purge](0081-session-recycle-bin.md) |
| 0082 | [Quick note types and cloze capture in Fast Add](0082-quick-note-types-and-cloze-capture.md) |
| 0083 | [Exclude-from-search fields are excluded from semantic indexing](0083-exclude-from-search-semantic.md) |
| 0084 | [Quick Search totals and expansion; semantic default 40](0084-quick-search-totals-and-expansion.md) |
| 0085 | [Ctrl/Cmd+N opens Fast Add](0085-ctrl-n-fast-add.md) |
| 0086 | [Fast Add uses Ctrl/Cmd+Alt+N](0086-fast-add-shortcut.md) |
| 0087 | [Review cards are due for their whole study day](0087-review-due-for-whole-study-day.md) |
| 0088 | [Suggestion neighbourhood, seven tags, and the advisory deck hint](0088-suggestion-neighbourhood-and-diagnostics.md) |
| 0089 | [Pinned live Browse filter and unified semantic scope](0089-pinned-browse-filter.md) |
| 0090 | [Configurable Fast Add suggestion caps and minimum similarity](0090-configurable-fast-add-suggestions.md) |
| 0091 | [Browser column model, derived metrics, and postpone](0091-browser-column-model-and-metrics.md) |
| 0092 | [Per-user Browser editor default](0092-per-user-browser-editor-default.md) |
| 0093 | [Unified Reschedule action](0093-unified-reschedule.md) |
| 0094 | [Browse sidebar section-title reset and Untagged filter](0094-browse-sidebar-title-reset.md) |
| 0095 | [Mercy capacity rebalancing](0095-mercy-capacity-rebalancing.md) |
| 0096 | [Browse sidebar multi-select facets](0096-browse-sidebar-multi-select.md) |
| 0097 | [Use fsrs-full for scheduling and preset optimization](0097-fsrs-full-single-library.md) |
| 0098 | [Browser rows with no value sort last](0098-browser-sort-missing-last.md) |
| 0099 | [Browse search layers: grammar and meaning fields](0099-browse-search-layers.md) |
| 0100 | [Shared card-flag button across Review and both editors](0100-shared-card-flag-button.md) |
| 0101 | [Editor tag suggestions as click-to-add chips](0101-editor-tag-suggestions.md) |
| 0102 | [Decks sidebar section order](0102-decks-sidebar-section-order.md) |
| 0103 | [Virtual All decks row in the Decks section](0103-virtual-all-decks-row.md) |
| 0104 | [Tabbed Review card actions and a floating Deck Options window](0104-tabbed-review-actions-and-floating-deck-options.md) |
| 0105 | [Image media library, companion store, and `media:` references](0105-image-media-library.md) |
| 0106 | [Cloze Back Extra field](0106-cloze-back-extra.md) |
| 0107 | [Image paste and drop in Fast Add](0107-fast-add-image-paste-drop.md) |
| 0108 | [Image Occlusion note type](0108-image-occlusion-note-type.md) |
| 0109 | [Read-only simulation and workload forecasting](0109-read-only-simulation.md) |
| 0110 | [Media Library browser](0110-media-library-browser.md) |
| 0111 | [Image Occlusion toolbar, mask-editor toggle, and reset](0111-image-occlusion-toolbar-and-mask-toggle.md) |
| 0112 | [Image Occlusion editor parity with Anki 26.09.4](0112-image-occlusion-anki-parity.md) |
| 0113 | [Tabbed note-editor card preview](0113-tabbed-note-editor-preview.md) |
| 0114 | [Explain refused note-type changes in the picker](0114-explain-refused-note-type-changes.md) |
| 0115 | [Backup folder, retention, and portable copies](0115-backup-folder-retention-and-portable-copies.md) |
| 0116 | [Content-addressed media and incremental media backups](0116-content-addressed-media-and-incremental-backups.md) |
| 0117 | [Tiered automatic backups](0117-tiered-automatic-backups.md) |
| 0118 | [Desktop local profiles as separate libraries](0118-desktop-local-profiles.md) |
| 0119 | [External backup reminders](0119-external-backup-reminders.md) |
| 0120 | [Desktop startup ordering and the schema fast path](0120-desktop-startup-ordering-and-schema-fast-path.md) |
| 0121 | [Media links in card fields and the floating image viewer](0121-media-links-in-card-fields.md) |
| 0122 | [Field-text undo/redo in the note editor](0122-field-edit-undo-redo.md) |
| 0123 | [Media Library maintenance: columns, thumbnails, rename, tags, and search](0123-media-library-maintenance.md) |
| 0124 | [Media delete confirmation, keyboard delete, and the Recycle Bin](0124-media-recycle-bin.md) |
| 0125 | [FSZC container import for the UWorld note type](0125-fszc-container-import.md) |
| 0126 | [Markdown field editor with live-preview links](0126-markdown-field-link-live-preview.md) |
| 0127 | [Preview windows close on a single Escape](0127-preview-windows-close-on-escape.md) |
| 0128 | [Multiple Choice choices by field name (1–12)](0128-multiple-choice-choice-fields.md) |
| 0129 | [Video and audio media types](0129-video-and-audio-media.md) |
| 0130 | [Media tag suggestions from image and note context](0130-media-tag-suggestions.md) |
| 0131 | [Media tag suggestion settings](0131-media-tag-suggestion-settings.md) |
| 0132 | [FSZC multi-volume sets](0132-fszc-multi-volume-sets.md) |
| 0133 | [Real-size floating Note Editor Preview](0133-real-size-floating-note-editor-preview.md) |
| 0134 | [Standalone note type export and import](0134-note-type-export-import.md) |
| 0135 | [Anki template special fields, conditionals, and filters](0135-anki-template-special-fields.md) |
| 0136 | [Long nested note tags](0136-long-note-tags.md) |
| 0137 | [FSZC source fill and omitted-field preservation](0137-fszc-source-fill.md) |
| 0138 | [Workstream parallel delivery](0138-workstream-parallel-delivery.md) |
| 0139 | [E2E worker isolation](0139-e2e-worker-isolation.md) |
| 0140 | [Panel self-registration](0140-panel-self-registration.md) |
| 0141 | [Generated documentation](0141-generated-documentation.md) |
| 0142 | [Review-log storage compaction](0142-review-log-compaction.md) |
| 0143 | [GPU embedding execution provider](0143-gpu-embedding-execution-provider.md) |
| 0144 | [Review-log identifier BLOBs](0144-review-log-id-blob.md) |
| 0145 | [Adaptive embedding provider policy](0145-adaptive-embedding-provider-policy.md) |
| 0146 | [Review summary page and layered Escape](0146-review-summary-and-layered-escape.md) |
| 0147 | [Raise the FSZC record and entry caps](0147-fszc-record-and-entry-caps.md) |
| 0148 | [FSZC import progress and cooperative cancel](0148-fszc-import-progress.md) |
| 0149 | [Zoomable image viewer](0149-image-zoom-and-pan.md) |
| 0150 | [Never-empty profile registry](0150-never-empty-profile-registry.md) |
| 0151 | [Full collection archive (.fsz)](0151-full-collection-archive.md) |
| 0152 | [Cards and notes recycle bin with user-initiated history purge](0152-content-recycle-bin.md) |
| 0153 | [Q&A delimited import/export and file headers](0153-qa-delimited-import-export.md) |
| 0154 | [Retire Notes JSON and full-metadata CSV](0154-retire-notes-json-and-full-metadata-csv.md) |
| 0155 | [Deck archive (.fszd) and split sets](0155-deck-archive-fszd.md) |
| 0156 | [Unified transfer surface, mixed CSV, import reports, and table exports](0156-unified-transfer-surface.md) |
| 0157 | [UWorld .fszc v2, app export, standard split sets, and atomic set import](0157-uworld-v2-and-split-sets.md) |
| 0158 | [Browser whole-match selection](0158-browser-match-set-selection.md) |
| 0159 | [Browse filter sidebar single-scroll accordion and full tag tree](0159-browse-sidebar-section-stack.md) |
| 0160 | [Tab/Pipe field separators and quoted comma tag lists](0160-delimited-transfer-grammar.md) |
| 0161 | [Client-driven semantic index maintenance](0161-client-driven-semantic-index-maintenance.md) |
| 0162 | [Note GUID and card ID columns in the Browser](0162-browser-identifier-columns.md) |
| 0163 | [Capture shortcuts for Fast Add and the note editor](0163-capture-shortcuts.md) |
| 0164 | [One-step undo of the latest review](0164-one-step-review-undo.md) |
| 0165 | [Browser bulk Change Note Type](0165-browser-bulk-change-note-type.md) |
| 0166 | [Browse element filter dialog](0166-browse-element-filter.md) |
| 0167 | [Browse filter row builder](0167-browse-filter-row-builder.md) |
| 0168 | [Shared search fields and the launcher model](0168-shared-search-fields.md) |
| 0169 | [Exact tag filter semantics](0169-exact-tag-filter.md) |
| 0170 | [RSD: retention at a specific date](0170-rsd-retention-at-specific-date.md) |
| 0171 | [Due column: date-only cells with an exact-time tooltip](0171-due-column-date-time-tooltip.md) |
| 0172 | [Retire the exam_revision integration and the old planner](0172-retire-exam-revision-planning.md) |
| 0173 | [Profiles panel instead of a floating profile manager](0173-profiles-panel.md) |
| 0174 | [Read-only adapter for fsrs-exam-optimizer](0174-exam-optimizer-read-only-adapter.md) |
| 0175 | [App-owned advisory exam plan store and pane](0175-advisory-exam-plan-store.md) |
| 0176 | [Manual rolling replan from the real review ledger](0176-manual-rolling-replan.md) |
| 0177 | [Advisory plan staleness from the app source fingerprint](0177-advisory-plan-staleness.md) |
| 0178 | [Advisory exam-plan mode](0178-advisory-exam-plan-mode.md) |
| 0179 | [Explicit optimizer session](0179-explicit-optimizer-session.md) |
| 0180 | [Reset-safe review-log sequences](0180-reset-safe-review-sequences.md) |
| 0181 | [Optimizer cadence, day rollover, and session budget visibility](0181-optimizer-cadence-and-rollover.md) |
| 0182 | [Planner scenario controls and the time-cap boundary](0182-planner-scenario-controls-and-time-cap-boundary.md) |
| 0183 | [Read-only four-policy comparison surface](0183-four-policy-comparison-surface.md) |
| 0184 | [Read-only calibration readiness report](0184-read-only-calibration-readiness.md) |
| 0185 | [Strategy-to-active exam plan](0185-strategy-to-active-exam-plan.md) |
| 0186 | [Opt-in mid-review optimizer rollover](0186-opt-in-mid-review-rollover.md) |
| 0187 | [Calibration observations export](0187-calibration-observations-export.md) |
| 0188 | [App-side personalized grade-model opt-in](0188-personalized-grade-model-optin.md) |
| 0189 | [Graded-card pause instead of a hidden-front gate](0189-graded-card-pause.md) |
| 0190 | [Persisted grade-model provenance](0190-persisted-grade-model-provenance.md) |
| 0191 | [Load calibration exports and store fitted grade models](0191-calibration-export-model-store.md) |
| 0192 | [Exam planner revision calendar and twelve-month horizon](0192-exam-planner-revision-calendar.md) |
| 0193 | [Greedy v2, last_rating, and the optimizer re-pin](0193-greedy-v2-last-rating-repin.md) |
| 0194 | [Escape cancels an unrated repetition](0194-escape-cancels-unrated-repetition.md) |
| 0195 | [Reactive optimizer replanning in an active session](0195-live-optimizer-replan.md) |
| 0196 | [Per-deck daily limits and today-only overrides](0196-deck-daily-limits.md) |
| 0197 | [The back face is template-driven](0197-template-driven-back-face.md) |
| 0198 | [Card text size preference](0198-card-text-size-preference.md) |
| 0199 | [Escape on the question side returns to the Review summary](0199-escape-front-to-summary.md) |
| 0200 | [Review Focus and Theater presentation modes](0200-review-focus-theater-modes.md) |
| 0201 | [Added date filter row](0201-added-date-filter-row.md) |
| 0202 | [Added and Edited columns show the study day](0202-added-study-day-columns.md) |
| 0203 | [Default card face alignment](0203-default-card-face-alignment.md) |
| 0204 | [Ad-hoc Standard, Forced, and Cram review](0204-ad-hoc-sessionless-review.md) |
| 0205 | [Importance tiers replacing card priority](0205-importance-tiers.md) |
| 0206 | [Remove the deck/subtree default importance tier](0206-remove-deck-default-importance.md) |
| 0207 | [Escape after a grade returns to the Review summary](0207-escape-after-grade-summary.md) |
| 0208 | [Promote the current note types to built-in formats](0208-promote-builtin-note-types.md) |
| 0209 | [Exact precomputed statistics projections](0209-statistics-projections.md) |
| 0210 | [Statistics projection rule version and recompute](0210-statistics-rule-version.md) |
| 0211 | [Seal hosted browser storage on sign-out](0211-sealed-browser-storage.md) |
| 0212 | [Active-only uniqueness for card bindings](0212-active-only-card-binding-uniqueness.md) |
| 0213 | [Every built-in note type carries and shows source](0213-source-field-after-back.md) |
| 0214 | [A drag applies the whole-match selection](0214-drag-whole-match-selection.md) |
| 0215 | [Replace the Exam planner with the Revision Simulator](0215-revision-simulator-replaces-exam-planner.md) |
| 0216 | [Larger Browser pages, match sets, and drag confirmation thresholds](0216-browser-page-and-selection-caps.md) |
| 0217 | [Statistics count history through the note, not the card binding](0217-statistics-history-across-card-regeneration.md) |
| 0218 | [Change Note Type keeps matched card scheduling](0218-note-type-change-preserves-scheduling.md) |
| 0219 | [Repair reviewed bindings reset by a legacy conversion](0219-legacy-reviewed-binding-repair.md) |
| 0220 | [Windowed rows in the Browser table](0220-browser-table-virtualization.md) |
| 0221 | [Browser hover preview shows the answer side with a configurable delay](0221-browser-hover-preview-answer-side.md) |
| 0222 | [Assistant reads the on-screen review card on demand](0222-assistant-current-card-tool.md) |
| 0223 | [Reset the optimizer and add the Exam activity shell](0223-exam-activity-and-scheduler-shell.md) |
| 0224 | [Assistant reads the open note in the Notes editor on demand](0224-assistant-editor-note-tool.md) |
| 0225 | [Revision Simulator on Revision Planner 0.1.0](0225-revision-simulator-profile-and-synthetic.md) |
| 0226 | [Revision Simulator saved defaults](0226-revision-simulator-saved-defaults.md) |
| 0227 | [Tier C protection derives in the Simulator adapter](0227-revision-simulator-tier-c-protection-home.md) |
| 0229 | [Find Duplicates in the Browser](0229-in-collection-duplicate-search.md) |
| 0230 | [Review history peek is in-memory and read-only](0230-review-history-peek.md) |
| 0231 | [Review history lives in the card footer](0231-review-history-footer-and-side-cue.md) |
| 0232 | [Forward Planning assumes regular study before the revision window](0232-forward-planning-assumes-regular-study.md) |
| 0233 | [One shared study-before-revision choice for Forward and Backward](0233-shared-study-before-revision.md) |
| 0234 | [Local-only Pronunciation Helper in Review](0234-pronunciation-helper-local-tts.md) |
| 0235 | [FSRS Stats: the fsrs4anki-helper report](0235-fsrs-stats-steps-report.md) |
| 0236 | [Pronunciation custom words and stress-boundary spacing](0236-pronunciation-custom-words.md) |
| 0237 | [Revision Simulator follow-up scoring depth](0237-revision-simulator-follow-up-scoring-depth.md) |
| 0238 | [Staged progress contracts and simulator cancellation](0238-staged-progress-and-simulator-cancel.md) |
| 0239 | [Review presentation mode survives child panes](0239-review-presentation-survives-children.md) |
| 0240 | [SVG diagrams are media, never inline field markup](0240-svg-diagrams-as-media.md) |
| 0241 | [Review returns to the Overview instead of a pre-flight summary](0241-review-overview-return.md) |
| 0242 | [LaTeX math in card fields](0242-latex-math-in-card-fields.md) |
| 0243 | [Preset reschedule on change replays review cards without new logs](0243-preset-reschedule-on-change.md) |
| 0244 | [Ctrl/Cmd+L starts or resumes repetitions](0244-ctrl-l-start-resume.md) |
| 0245 | [Review inline image zoom](0245-review-inline-image-zoom.md) |
| 0246 | [Review back-image sizing and surface-sized viewer](0246-review-back-image-sizing.md) |
| 0247 | [App default card stylesheet](0247-app-default-card-stylesheet.md) |
| 0248 | [Quick Find during Review](0248-quick-find.md) |
| 0249 | [Review card statistics come from the card context](0249-review-card-stats-context.md) |
| 0250 | [Auto-render links that point at a picture](0250-auto-render-image-links.md) |
| 0251 | [Zoom pictures rendered from card links in Review](0251-review-remote-link-image-zoom.md) |
| 0252 | [Guest review batches and an app-session trail](0252-guest-review-batches-and-app-session-trail.md) |
| 0253 | [Review card-action access keys](0253-review-card-actions-access-keys.md) |
| 0254 | [Review history forgetting curve](0254-review-history-forgetting-curve.md) |
| 0255 | [Review history as a movable floating window](0255-review-history-floating-window.md) |
| 0256 | [Global Quick Add and a Review-safe capture overlay](0256-global-quick-add-and-review-freeze.md) |
| 0257 | [Clipboard formatting and Quick Note's full-editor handoff](0257-clipboard-formatting-and-quick-note-handoff.md) |
| 0258 | [Selection capture for Quick Note](0258-selection-capture-for-quick-note.md) |
| 0259 | [Ad hoc Documents panel](0259-ad-hoc-documents-panel.md) |
| 0260 | [Document metadata fields](0260-document-metadata.md) |
| 0261 | [Document folders and Documents activity](0261-document-folders-and-documents-activity.md) |
| 0262 | [Same-day Skip card](0262-same-day-card-skip.md) |
| 0263 | [Assistant DeepSeek Flash only with DeepSeek web tools](0263-assistant-deepseek-flash-only.md) |
| 0264 | [DeepSeek thinking mode when assistant client tools are declared](0264-assistant-deepseek-thinking-with-client-tools.md) |
| 0265 | [Inline selection formatting over rendered card and document text](0265-inline-selection-formatting.md) |
| 0266 | [Assistant chat renders remote Markdown images](0266-assistant-chat-remote-images.md) |
| 0267 | [Remove the workspace dock bar](0267-remove-dock-bar.md) |
| 0268 | [Review history arrows without the jump list](0268-remove-review-history-jump-list.md) |
| 0269 | [Past-card header without the peek banner](0269-review-card-header-and-note-type-cap.md) |
| 0270 | [Document editor parity with the note field editor](0270-document-editor-parity.md) |
| 0271 | [Selection toolbar superscript, subscript, and study symbols](0271-inline-symbols-and-superscript.md) |
| 0272 | [Click caret and symbol insertion in rendered text](0272-click-caret-symbol-insertion.md) |
| 0273 | [Caret Backspace/Delete and Escape in rendered text](0273-caret-backspace-delete-escape.md) |
| 0273 | [Mid-line display math renders as a block](0273-midline-display-math.md) |
| 0274 | [Caret simple text edits, word deletion, and inline undo/redo](0274-caret-text-edits-and-undo.md) |
| 0275 | [Overview summary keeps Review's Focus and Theater mode](0275-summary-keeps-review-presentation.md) |
| 0276 | [Mermaid diagrams in rendered Markdown](0276-mermaid-diagrams-in-rendered-markdown.md) |
| 0277 | [Fast Add saves with Ctrl/Cmd+S](0277-fast-add-ctrl-s-saves.md) |
| 0278 | [Ctrl/Cmd+Left and Ctrl/Cmd+Right walk Review history](0278-review-history-ctrl-arrows.md) |
| 0279 | [Image viewer closes only through its button or Ctrl/Cmd+W](0279-image-viewer-explicit-close.md) |
| 0280 | [Document comments in a floating reading window](0280-document-comments.md) |

## Adding a decision

1. Copy the structure of a recent ADR: H1 `# NNNN — Title`, `**Status:**`, `**Date:**`,
   then `## Context`, `## Decision`, and `## Consequences`, with the same front matter.
2. Use the next four-digit number and a kebab-case filename.
3. Run `pnpm docs:generate` to add the index row.
4. Run `cd apps/api && uv run pytest tests/architecture/test_documentation.py`.
