---
title: "Slice Roadmap and Handoff"
summary: "Current work, resume instructions, planned slices, guardrails, and the link to the delivered-history archive."
status: "Active"
date: "2026-11-28"
---

# Slice Roadmap and Handoff

## Current work — Assistant context, Revision Simulator, Pronunciation, and optimizer follow-ups
- **2026-12-20 — Overview summary keeps Focus and Theater (ADR 0275).** Escape from Review in Focus or Theater shows the full Overview summary in the same surface; Study Now and Open review resume Review in that mode, and Escape on the summary exits to the normal Overview. Frontend-only. [Record](slices/2026-12-20-summary-keeps-presentation.md).
- **2026-12-18 — Click caret, simple text edits, and undo (ADRs 0272–0274).** A plain click in visible rendered Review (live card or trail peek) or Documents preview text places only a caret; right-clicking that bare caret opens a symbols-only palette whose symbols insert at the mapped raw source offset and save in place. While active: typing (including Space), Backspace/Delete, Ctrl+Backspace/Delete word deletion, Escape dismissal, and Ctrl/Cmd+Z / Ctrl/Cmd+Shift+Z / Ctrl/Cmd+Y multi-step undo/redo for all inline edits (typing, deletion, symbols, selection formatting/replacement) work through optimistic drafts and coalesced saves. Frontend-only; history is session-only and selection editing/IME/paste remain deferred. [Record](slices/2026-12-18-caret-symbol-insertion.md), [Record](slices/2026-12-19-caret-delete-and-escape.md), [Record](slices/2026-12-19-caret-text-edits-and-undo.md).
- **2026-12-18 — Selection menu superscript, subscript, and study symbols (ADR 0271).** The right-click selection toolbar adds Superscript (`x²`)/Subscript (`x₂`) toggles and a grid of 18 study symbols (`↑ ↓ → ← ± × ÷ ≈ ≠ ≤ ≥ ° µ Δ α β ✓ ✗`) below the highlight swatches in Review and Documents preview; symbol clicks replace the selection and save in place. Notes and Document editor toolbars also gain Superscript/Subscript. Frontend-only. [Record](slices/2026-12-18-selection-symbols-and-sup-sub.md).
- **2026-12-17 — Document editor parity (ADR 0270).** Documents gain CodeMirror undo/redo/select-all, the note editor's clipboard/SVG diagram/media pipeline, formatting toolbar for body and summary via undoable transactions, plain **E** from Preview to the focused editor, and Ctrl/Cmd+W/Esc back to Preview keeping drafts; note-type-only tools stay excluded. Frontend-only. [Record](slices/2026-12-17-document-editor-parity.md).
- **2026-12-16 — Inline selection formatting (ADR 0265).** Right-clicking selected rendered text in Review or Documents preview opens a format menu (top of Review's right-click menu); it wraps fields/body (cloze slots included) in safe inline tags and saves in place without review/FSRS changes. [Record](slices/2026-12-16-inline-text-formatting.md).
- **2026-12-15 — Same-day Skip card (ADR 0262).** Review Card actions gains **Skip…** (**K**): a 1–1000 count defers the card in today's queue until that many other reviews are graded today, without grading it or changing its due date; schema 72 (`0075_card_skips`). [Record](slices/2026-12-15-card-skip.md).
- **2026-12-14 — Document metadata fields (ADR 0260).** Ad hoc documents gain context,
  collapsible Markdown summary, source, and document-owned tags with note suggestions and
  picker filtering; an empty title fills once from the body. Schema 70 (`0073_document_details`).
  [Record](slices/2026-12-14-document-metadata.md).
- **2026-12-14 — Ad hoc Documents panel (ADR 0259).** Standalone user-scoped Markdown
  documents (`documents`, schema 69) open one per tab with explicit Save, Preview, and
  Recycle Bin soft delete; no scheduling, search, or export. [Record](slices/2026-12-14-ad-hoc-documents-panel.md).
- **2026-12-14 — Quick Note from selected study text (ADR 0258).** The Review and
  assistant **Selection** menus add **Make quick note**; Ctrl/Cmd+Alt+N prefills an empty
  front and never replaces a draft. [Record](slices/2026-12-14-selection-capture-quick-note.md).
- **2026-12-11 — Quick Note paste formatting and full-editor handoff (ADR 0257).** Quick
  Note keeps basic ChatGPT/Obsidian formatting; a footer chip carries the draft into the
  full Notes editor. `$...$` math is normalized on paste only. [Record](slices/2026-12-11-quick-note-paste-and-editor-handoff.md).
- **2026-12-11 — Global Quick Add with a Review-safe freeze (ADR 0256).** Ctrl/Cmd+Alt+N
  opens Fast Add from any surface; Review freezes and returns the same card, answer,
  selection, scroll, and focus. [Record](slices/2026-12-11-global-quick-add.md).
- **2026-12-11 — Review history as a movable floating window (ADR 0255).** Alt+H opens the
  history as a non-modal draggable window above Review, following the displayed card.
  [Record](slices/2026-12-11-review-history-floating-window.md).
- **2026-12-10 — Review history forgetting curve (ADR 0254).** The Review history dialog
  gains a collapsed engine-sampled recall curve with past/forecast, desired retention, due
  marker, and a hover readout; read-only, no migration.
  [Record](slices/2026-12-10-review-history-forgetting-curve.md).
- **2026-12-10 — Card actions access keys (ADR 0253).** With the Review Card actions menu
  open on its Card tab, **U**, **B**, and **R** run Undo grade, Bury card, and Reschedule;
  a row underlines its letter only while the action is available, and Delete has no key.
  [Record](slices/2026-12-10-card-actions-access-keys.md).
- **2026-12-10 — Guest review batches and an app-session trail (ADR 0252).** Quick Find is
  now search-and-select: it preflights a card-ID selection and hands it to Review, which
  runs a bounded guest batch over the frozen live queue and returns exactly. The modes nest
  Standard ⊆ Forced ⊆ Cram, with the new Forced boundary and a single-card ladder. One
  app-session trail holds 100 entries with a jump list and a trail-only mode register.
  [Record](slices/2026-12-10-guest-review-batches.md).
- **2026-12-10 — Review zoom for pictures rendered from links (ADR 0251).** A remote
  picture that `CardMarkdown` renders from an `https:` link is now an inline zoom target
  in Review and its history peek: double-click either side, back-side frame and badge with
  a single-click open, and the same surface-sized floating viewer and gestures. The viewer
  loads the `https:` URL directly; no media-store, schema, or API change.
  [Record](slices/2026-12-10-review-remote-link-image-zoom.md).
- **2026-12-09 — Auto-render links that point at a picture (ADR 0250).** A card link to a
  remote image — including the `images.openai.com` links a copied chat answer produces —
  renders as the picture, with the original link restored when it cannot load. Safe
  anchors survive clipboard HTML conversion. HTTPS-only; no schema or API change.
  [Record](slices/2026-12-09-auto-render-image-links.md).
- **2026-12-09 — Remote images from clipboard HTML.** Pasting a copied answer keeps its
  pictures: remote `https:` images become `![alt](https://example.com/image.png)` Markdown in place, so Review
  renders them, while inline SVG and `data:` images still upload as media. HTTPS-only,
  no schema or API change. [Record](slices/2026-12-09-remote-images-from-clipboard.md).
- **2026-12-09 — Card frame dates in Review history.** The history header shows Added,
  Edited, First review, and Last review study days; the next-review payload carries a
  nested `frame` read model. No migration. [Record](slices/2026-12-09-review-history-card-frame.md).
- **2026-12-09 — Review stats sidebar (ADR 0249).** Memory, Next, and Repetitions plus remembered Performance/Card collapsibles; the review context gains review-state counts, postponements, interval, and measured timing; history stays in its dialog. [Record](slices/2026-12-09-review-stats-sidebar.md).
- **2026-12-09 — Quick Find during Review (ADR 0248).** Ctrl/Cmd+F opens a shell-owned
  modal window that searches and previews cards and grades one in isolation (a real
  sessionless review when Standard serves it, else Cram with a daily-limit fallback). It
  freezes the card clock and auto-advance and appends graded cards to the Review trail;
  Browse keeps Ctrl+F. Frontend-only. [Record](slices/2026-12-09-quick-find.md).
- **2026-12-08 — Review back-image sizing and surface-sized viewer (ADR 0246).**
  Back-side SVGs fill the answer column to the measured height; images gain the hover
  cue and click; the viewer matches the Review surface and re-fits on a mode change.
  [Record](slices/2026-12-08-review-image-sizing-surface-viewer.md).
- **2026-12-08 — Inline image zoom in Review (ADR 0245).** Double-clicking an inline
  library image opens the viewer at natural size, capped at 90% of the window and floored
  at 320×240; raw occlusion images are excluded.
  [Record](slices/2026-12-08-review-inline-image-zoom.md).
- **2026-12-08 — Ctrl/Cmd+L starts or resumes repetitions (ADR 0244).** A global chord
  focuses a card already on screen, resumes an active session without pausing it, and
  otherwise starts the last Overview scope: a query/tag as a Standard ad-hoc review, a
  deck or All decks as the sessionless stream. It never resumes a paused set or creates a
  session; an empty scope opens Review's empty state. The command palette's **Start or
  resume review** covers the browser, which reserves Ctrl/Cmd+L for its address bar.
  Frontend-only: no schema or API change. Record:
  [2026-12-08-ctrl-l-start-resume](slices/2026-12-08-ctrl-l-start-resume.md).
- **2026-12-08 — Preset reschedule on change (DO-5, ADR 0243).** Optional **Reschedule
  cards on change** replays active review cards matching the preset on save/optimize in
  guarded 100-card batches with one run per user; migration `0071`, schema 67 → 68.
  Record: [2026-12-08-preset-reschedule](slices/2026-12-08-preset-reschedule.md).

- **2026-12-08 — LaTeX math in card fields (ADR 0242).** Card text now renders ChatGPT-style
  LaTeX: `\(...\)` inline, `\[...\]` display on its own block, and `$$...$$` through KaTeX
  in Review, choice rows, previews, templates and occlusion cards. A single `$` never
  becomes math, so prices stay text. The sanitizer still runs before KaTeX; `trust: false`
  and expansion/size caps bound formulas, and malformed TeX shows in place. The assistant
  chat, a toolbar math insert, the note-type LaTeX header/footer, and single-dollar math
  remain out of scope. Frontend-only: no schema or API change. Record:
  [2026-12-08-latex-math-in-card-fields](slices/2026-12-08-latex-math-in-card-fields.md).

- **2026-12-08 — Review returns to the Overview (ADR 0241).** Review no longer opens on a
  pre-flight summary: it opens directly on the first card for the stream, deck/query
  scopes, sessions, and ad-hoc queues. Escape on an ungraded front abandons the repetition
  and returns to the Overview for the origin scope; after a rating it applies the held
  queue and returns there too, and Focus/Theater exit one step first. The Overview
  re-scopes to the deck or query, remembers the replaced scope for one-step **Back**, and
  gains a current-session block with counts, limits, target, coverage, **Open review**, and
  the **Review ahead** control. Review shows a completion screen after the last card. The
  change is frontend-only; a `card_ids` Overview scope is a follow-up. Record:
  [2026-12-08-review-overview-return](slices/2026-12-08-review-overview-return.md).

- **2026-12-08 — Limits start from top (DO-4).** A selected deck's daily limits now cap
  the total gathered from its subdecks, and the new preset switch makes a subdeck study
  obey every higher-level deck's limits (the minimum along the chain). Pools count usage
  across the whole subtree and are enforced by both the queue and commit claims; sessions
  snapshot the policy, so grading uses the plan's policy. Multi-deck, filtered, and
  weighted scopes keep per-deck limits, and old sessions add no pools. Migration `0070`,
  schema 66 → 67; OpenAPI snapshot and generated client regenerated. Record:
  [2026-12-08-limits-start-from-top](slices/2026-12-08-limits-start-from-top.md).

- **2026-12-08 — New cards ignore review limit (DO-3).** The deck preset gains Anki's
  switch, default on, which keeps the new and review allowances independent. When a
  preset turns it off, each deck caps its new-card allowance at its remaining review
  slots for the study day, after the normal today-only → deck → preset resolution. The
  cap is applied when a session or queue is planned, so grading never rejects a planned
  card. Migration `0069`, schema 65 → 66; OpenAPI snapshot and generated client
  regenerated. Record:
  [2026-12-08-new-cards-review-limit](slices/2026-12-08-new-cards-review-limit.md).

- **2026-12-08 — SVG diagrams from clipboard HTML (ADR 0240).** Pasted diagrams keep
  their vector form: the note editor and Fast Add read clipboard `text/html`, capture an
  inline `<svg>` or `data:` image, strip active markup, normalize dimensions and a white
  background, upload it as `image/svg+xml` media, and insert the normal
  `![alt](media:<uuid>)` reference. SVG is rendered only through `<img>` and never
  inlined into a field; the content endpoint adds a script-blocking CSP. The media
  companion schema moves 6 → 7 for the MIME check, with no main schema or Alembic
  migration; the OpenAPI snapshot and generated client are regenerated. Record:
  [2026-12-08-svg-clipboard-diagrams](slices/2026-12-08-svg-clipboard-diagrams.md).

- **2026-12-08 — Auto sibling burying behavior (DO-2).** The first grade of a card in the
  study day now buries that note's other active cards of the matching class: `NEW`,
  `REVIEW`, or interday learning, according to the three preset switches. Cram's first
  authoritative grade triggers it too, later grades bury nothing, and undo removes
  exactly the automatic burials its review created while manual burials stay. The deck
  Options checkboxes are enabled with scope help. No schema, migration, OpenAPI, or
  client-contract change. Record:
  [2026-12-08-sibling-burying-behavior](slices/2026-12-08-sibling-burying-behavior.md).

- **2026-12-08 — Auto sibling burying storage (DO-1).** The deck preset now stores the
  three sibling-burying switches, all off by default. `card_burials` records `manual` vs
  `auto` provenance and, for automatic rows, the review log that caused the burial;
  deleting that review cascades away exactly its automatic burials, while manual burials
  survive and are never replaced by an automatic one. Migration `0068`, schema 64 → 65;
  OpenAPI snapshot and generated client regenerated. No queue or review behavior changes
  yet; the three checkboxes remain disabled until DO-2. Record:
  [2026-12-08-burying-storage](slices/2026-12-08-burying-storage.md).

- **2026-12-07 — Review presentation survives child panes.** Focus and Theater are now
  remembered per Review pane for the session and restored after the Notes editor, Browse,
  or another child pane replaces Review; the child itself opens normally. An inactive
  Review renders normally and reapplies the mode when active again, replacing ADR 0200's
  reset-on-inactive rule. Session-only; no layout, profile-storage, API, schema, or
  scheduler change. Record:
  [2026-12-07-review-presentation-round-trip](slices/2026-12-07-review-presentation-round-trip.md).

- **2026-12-07 — Deck options accuracy cleanup (DO-10).** The optimizer status now
  distinguishes `waiting` from “Optimized recently” and says “Not optimized yet” when no
  status row exists. `Save preset` refuses to start when the preset-options payload has not
  loaded or belongs to the previous preset, so it can no longer save preset fields and
  silently skip the options PATCH. Branch-importance, Display Order, and maximum-answer
  help now state their exact scope rules. Frontend-only; no API, schema, or migration
  change. Record:
  [2026-12-07-deck-options-accuracy](slices/2026-12-07-deck-options-accuracy.md).

- **2026-12-07 — Display Order drives the queue.** The five deck-preset Display Order
  values now order a single-deck review queue: new-card gather order selects the new
  allowance, new sort order orders the block, new/review and interday/review order place
  blocks before, after, or mixed into reviews, and review sort order covers due, deck,
  interval, difficulty, retrievability, random, and added order. Importance stays primary;
  the preset key orders within importance bands. A started session stores the resolved
  values in `settings_json` (settings schema 3). Multi-deck, filtered, and weighted sets
  keep the legacy order. No database migration. Record:
  [2026-12-07-display-order-queue](slices/2026-12-07-display-order-queue.md).

- **2026-12-07 — Review history shows desired retention.** A new **DR** column before
  **Grade** shows the desired retention stored with each review, so an interval jump caused
  by changing the setting is visible; the **Next** row shows the card's current effective
  retention. Dates use the fixed-width `yyyy.mm.dd` form so the times align; the date stays
  primary, the time is muted, and a `Future` placeholder keeps the accent, with a gap instead
  of a separator. The **Date Time** header mirrors the two-part cell; fixed columns keep the
  table at 59rem and a narrow window scrolls it sideways. Browse's **RI** heading becomes
  **DR**, and **Ret** stays retrievability. The
  history contract gains `effective_desired_retention` and `retention_source`; the OpenAPI
  snapshot and generated client are regenerated. No database or migration change. Record:
  [2026-12-07-review-history-desired-retention](slices/2026-12-07-review-history-desired-retention.md).

- **2026-12-07 — Common time zones in Settings.** The study calendar's
  free-text IANA field becomes a grouped select of common zones; a new profile
  adopts the device time zone at boot (UTC remains the seed and fallback), and
  an unfamiliar saved zone stays selectable so a profile keeps its choice. No
  schema, API, or scheduler change. Record:
  [2026-12-07-timezone-selector](slices/2026-12-07-timezone-selector.md).

- **2026-12-07 — Review history uses each log's preset decay.** Historical **Ret** now
  resolves the FSRS weights from the preset version recorded on the review, so an
  optimization no longer rewrites older rows with the new decay. The stale UWorld handoff
  test path is fixed, and the **Next** `Int` wording no longer calls the fuzzed interval
  "ideal". Record:
  [2026-12-07-review-history-preset-decay](slices/2026-12-07-review-history-preset-decay.md).

- **2026-12-06 — Review history shows the interval behind each repetition.** Reviewed
  rows now show the interval the previous review scheduled (sub-day steps in minutes or
  hours), while **Next** keeps the interval the card is waiting on; the Review panel's
  compact history lists use the same value. The history contract gains
  `previous_scheduled_interval_seconds`; the OpenAPI snapshot and generated client are
  regenerated. No database or migration change. Record:
  [2026-12-06-review-history-previous-interval](slices/2026-12-06-review-history-previous-interval.md).

- **2026-12-05 — Note-field presentation.** Fields named like a user note or AI
  note render as labelled, role-tinted blocks on cards and previews, with matching
  accents in the note editor and Browser; blank fields render nothing. Template
  segments gain `user_note`/`ai_note`, and data-only migration 0067 removes the
  old UWorld Qbank headings from shared built-ins (schema stays 64). Record:
  [2026-12-05-note-field-presentation](slices/2026-12-05-note-field-presentation.md).

- **2026-12-05 — Shared staged progress and simulator cancel (ADR 0238).** The Revision
  Simulator and import/export share a segmented overall bar plus a detailed stage bar,
  built from structured `stage`/`overall` progress fields, with ETA, stall text, a
  completion summary, and one throttled live region. Simulator segments count strategies
  and are sized from planned work when computable; import overall counts records, never
  media or sections. The Simulator gains an idempotent **Cancel simulation** endpoint.
  Split-set commit and `.fszc` export now poll progress ids. Contract snapshot and
  generated client regenerated; no database or migration change. Record:
  [2026-12-05-shared-staged-progress](slices/2026-12-05-shared-staged-progress.md).

- **2026-12-04 — Revision Simulator follow-up scoring depth (ADR 0237).** Adaptive
  scoring gains a 0–2 **Follow-up scoring depth** option, passed to the revision-planner
  library's `Options.follow_up_depth`. Depth 0 keeps the deterministic Good follow-up;
  depths 1 and 2 branch over the grade distribution, which is more accurate but slower
  (depth 2 branches two levels and is materially slower). It applies to the two optimized
  Forward strategies and every Backward run. Old saved defaults and requests normalize to
  0, with no database, OpenAPI, generated-client, or sibling change. Record:
  [2026-12-04-revision-simulator-follow-up-depth](slices/2026-12-04-revision-simulator-follow-up-depth.md).

- **2026-12-03 — Pronunciation custom words (ADR 0236).** Settings → Study →
  Pronunciation gains a **Custom words** list: a word or phrase plus the IPA to speak for
  it, saved in one shared `custom-words.txt` beside the voice. Unspaced IPA is
  automatically spaced before stressed syllables (`ˈθaɪəˌzaɪd` → `ˈθaɪə zˌaɪd`,
  `ˌhaɪpɒkˈsiːmiə` → `ˌhaɪpɒk ˈsiːmiə`), and whole-word matches are wrapped in Piper's
  `[[...]]` block before synthesis and caching. New API routes read and write only that
  file; there is no database, pack, migration, or settings contract change.
  Record: [2026-12-03-pronunciation-custom-words](slices/2026-12-03-pronunciation-custom-words.md).

- **2026-12-03 — FSRS Stats Steps report (ADR 0235).** New read-only **FSRS Stats** window
  under the Statistics activity, plus `GET /v1/stats/steps`. It reproduces
  fsrs4anki-helper's report: the Today table (true retention, supermature rate, passed and
  flunked reviews, learned and relearned cards), the true-retention table, the FSRS Stats
  summary, and Steps Stats' first-rating delay/retention quartiles, fitted stability,
  editable desired retention, and recommended learning/relearning steps. Scope is one
  preset (`cards.preset_id`) or the whole collection, which pools every card and uses the
  default preset's parameters and desired retention as its basis. Range is last
  month/year/all for Steps only; the report is gated by Settings → Scheduling tools →
  Steps stats. No schema change. Record:
  [2026-12-03-fsrs-stats](slices/2026-12-03-fsrs-stats.md).

- **2026-12-03 — Copy the whole Review card.** **Alt+C** (or **Ctrl/Cmd+Alt+C**)
  copies the whole card as plain text — question, then answer without a repeated front
  — and emits **Card copied**. Alt+C is the working chord because Windows/WebView2
  consumes Ctrl+Alt+C; the resolver accepts physical `KeyC`, ignores AltGraph, and text
  inputs/dialogs/menus keep the key. Multiple-choice cards include lettered options and
  correct choices. Past history cards copy the same way; no schema change. Traceability:
  `panels/review/{reviewShortcuts,reviewCopy}.ts`, `panels/settings/keyboardShortcuts.ts`,
  `tests/{reviewCopy,reviewShortcuts,keyboardShortcuts}.test.ts`, `docs/help/{review,keyboard-shortcuts}.md`.
  Record: [2026-12-03-review-copy-card](slices/2026-12-03-review-copy-card.md).

- **2026-12-02 — Local pronunciation helper in Review (ADR 0234).** Review can speak a
  word on **Ctrl/Cmd + double-click** or a selection via **Pronounce** in the context
  menu. Settings → Study → Pronunciation enables it per profile and stores language,
  voice, 0.5–2.0× speed, and a pre-playback pause in profile-local storage. `GET /v1/pronunciation/status` and
  `POST /v1/pronunciation` serve a pinned English LibriTTS-R Piper voice through the
  existing ONNX Runtime; the speech runtime, model, and normalization live in new
  `pronunciation` modules, and generated WAVs use a disposable per-profile cache. The
  voice is installed by a checksum-verified script; there is no runtime network request,
  no database change, and no card or review write. Traceability:
  `apps/api/src/fsrs_cards_api/{modules,infrastructure}/pronunciation/`,
  `apps/api/tests/{unit,integration}/pronunciation/`,
  `apps/workbench/src/{shell/pronunciation*.ts,panels/review/usePronounce.ts,panels/review/pronunciationSelection.ts,panels/settings/PronunciationSettingsSection.tsx}`,
  `apps/workbench/tests/pronunciation*.test.ts`,
  `scripts/download_pronunciation_voice.py`, `docs/help/{pronunciation,review,settings}.md`,
  `docs/architecture/workbench.md`; ADR 0234.

- **2026-12-02 — Shared study-before-revision option (ADR 0233).** The
  **Study before revision starts** choice returns in **Planner and new cards** and now
  governs Forward and Backward. **Regular FSRS at scenario daily cap** is the default;
  **No study** holds the collection until the revision window. The canonical request key
  is top-level `pre_revision`; profile projection is used only for Regular FSRS, synthetic
  Forward has no gap, and Backward catch-up remains a fixed regular-FSRS replay. Legacy
  `reverse.pre_revision` values fold into the top-level key, the Backward-only control is
  removed, and results report a `pre_revision_assumption` in both directions. No schema,
  migration, or OpenAPI change. Traceability:
  `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`,
  `apps/api/tests/{unit/exam_optimizer,integration/revision_simulator}/`,
  `apps/workbench/src/panels/revisionSimulator/`,
  `apps/workbench/tests/revisionSimulatorModel.test.ts`,
  `apps/workbench/e2e/revision-simulator.spec.ts`; docs `help/revision-simulator.md`.

- **2026-12-02 — Forward Planning assumes regular study (ADR 0232).** In profile mode,
  Forward Planning now replays regular FSRS from today to the revision start at the
  **Attempts per day** cap and regular new-card rate before planning the revision window.
  Forward and Backward therefore share a starting state at the same cap. The result and
  pane state the assumption and label the no-revision projection. Synthetic mode is
  unchanged because its snapshot is built at the revision start. The reported 1,257-card
  run at cap 20 now passes **Fully Optimized** (previously joint success 0); Regular FSRS
  still misses that cap. No schema, migration, or OpenAPI change. Traceability:
  `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/runner.py`,
  `apps/api/tests/integration/revision_simulator/test_api.py`,
  `apps/workbench/src/panels/revisionSimulator/`, `docs/help/revision-simulator.md`;
  ADR 0232.

- **2026-12-02 — Find Duplicates in the Browser (ADR 0229).** The Browser's Notes menu
  item is live. It opens an in-panel modal that scans the active notes of one note type by
  one chosen field (NFC, whitespace collapsed, casefold), groups them, and shows each
  member's creation date, review count, and last six grades with the last grade's study
  day. One keeper radio per group selects the version to keep; the default is the
  most-reviewed copy (ties go to the oldest), and every non-keeper goes to the existing
  Recycle Bin confirmation. Backend: `GET /v1/browser/duplicates` with group/member caps
  and true totals, enriched from `BrowserRepository.note_study_summaries` (a read over
  `review_logs` joined to active card bindings); no schema or migration, but OpenAPI and
  the generated client change. Traceability: ADR 0229;
  `apps/api/src/fsrs_cards_api/modules/content/{duplicates,service,api,schemas}.py`,
  `apps/api/tests/{unit,integration}/content/test_duplicate*.py`,
  `apps/workbench/src/panels/browse/{browseMenuModel,BrowsePanel,FindDuplicatesDialog,findDuplicatesModel}`,
  `apps/workbench/tests/{browseMenuModel,findDuplicatesModel}.test.ts`,
  `packages/api-client/src/client.ts`; docs `help/browse.md`,
  `architecture/workbench.md`.

- **2026-12-02 — Revision Simulator automatic Tier C protection.** The **Protect Tier C
  in both modes** checkbox is gone. Tier C is protected automatically in **Protect A** and
  **Protect A + B · maximize C** when it has cards already in study and a recall target;
  **Protect A + B · least work** ignores the target entirely (the planner receives no Tier C
  floor). Profile mode derives eligibility from live profile counts before the scenario is
  built, and old saved defaults, drafts, and imported settings that still contain
  `protect_c` are ignored. Existing saved profiles with a filled C target will now protect
  it, so their numbers can change. ADR 0227 records why the rule stays in the adapter and
  the library API path for moving it into the planner later. No schema, migration, or
  OpenAPI change. Traceability:
  `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`,
  `apps/api/tests/{unit/exam_optimizer,integration/revision_simulator}/`,
  `apps/workbench/src/panels/revisionSimulator/`,
  `apps/workbench/tests/revisionSimulatorModel.test.ts`; docs `help/revision-simulator.md`.

- **2026-12-01 — Revision Simulator planner 0.1.3 alignment.** The adapter forwards
  `protect_c`, opts intake searches into `maximize_new_starts`, passes configured date caps
  to reverse searches as `date_overrides`, and maps an empty recall target to `None` so
  only a populated protected tier needs a target. The pane gains **Protect Tier C in both
  modes**, relabels the Tier C target, shows `joint_success_with_c_target` for Backward
  pass/fail, and warns that day-one and no-floor plans can examine different candidate
  counts. No schema, migration, or OpenAPI change. Requires the sibling `revision-planner`
  working tree. Traceability:
  `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`,
  `apps/api/tests/{unit/exam_optimizer,integration/revision_simulator}/`,
  `apps/workbench/src/panels/revisionSimulator/`,
  `apps/workbench/tests/revisionSimulatorModel.test.ts`; docs
  `help/revision-simulator.md`. Open items: the Revision Scheduler contract.

- **2026-12-01 — Revision Simulator Tier C reassessment.** The adapter forwards the
  sibling library's `reassess_testable_relearning` / `testable_relearning_after` options,
  the shipped defaults and request contract carry a third threshold, and the pane exposes
  **Testable attempts before reassessment**. The library owns the protection-mode gate
  (Testable is ignored in Protect A + B · least work) and now applies High-Yield
  reassessment in Protect A; the hybrid baseline disables all three flags. No schema,
  migration, or OpenAPI change; normalization gives old saved rows a 0 threshold.
  Requires the sibling `revision-planner` working tree (uncommitted at the time of the
  slice). Traceability:
  `apps/api/src/fsrs_cards_api/infrastructure/exam_optimizer/`,
  `apps/api/tests/{unit/exam_optimizer,integration/revision_simulator}/`,
  `apps/workbench/src/panels/revisionSimulator/`,
  `apps/workbench/tests/revisionSimulatorModel.test.ts`; docs
  `help/revision-simulator.md`. Open items: an immediate control and the Revision
  Scheduler contract.

- **2026-12-01 — Revision Simulator saved defaults (ADR 0226).** The pane gains **Save as
  default** and **Clear saved default**. The backend stores one normalized scenario per
  user and data source in `revision_simulator_defaults` (schema 64) and folds it into
  `GET /defaults`: a profile saved default supplies only editable values while collection
  counts, tier statistics, collection size, and the study-day boundary stay live, and a
  synthetic saved default replaces the shipped scenario. Reset returns to the saved
  default; unsupported or stale rows are ignored with a notice. Browser drafts remain the
  fallback when nothing is saved. No card, due date, review log, preset, session, or plan
  is written. Traceability: ADR 0226;
  `apps/api/src/fsrs_cards_api/{infrastructure/exam_optimizer,infrastructure/content,modules/revision_simulator}/`,
  `apps/api/migrations/versions/0066_revision_simulator_defaults.py`,
  `apps/workbench/src/panels/revisionSimulator/`,
  `packages/api-client/src/client.ts`,
  `apps/api/tests/{unit/exam_optimizer,integration/revision_simulator}/`,
  `apps/workbench/tests/revisionSimulatorModel.test.ts`,
  `e2e/revision-simulator.spec.ts`; docs `architecture/{database,overview}.md`,
  `help/revision-simulator.md`. Open items: Revision Scheduler contract, deck-subtree
  picker, and the settings editor for the shipped defaults JSON.

- **2026-11-30 — Revision Simulator rebuilt on Revision Planner 0.1.0 (ADR 0225).**
  `fsrs-exam-optimizer` ships distribution `revision-planner` / package
  `revision_planner`; the app's dependency, lockfile, PyInstaller spec, deploy staging,
  and import-boundary test are renamed. A read-only adapter builds either a synthetic
  collection from the shipped FSRS2000 defaults JSON or a snapshot of the profile's own
  cards, decks, presets, and retention chain. The job API (`/v1/revision-simulations`
  defaults/create/poll) runs each request in a child process. The pane has a global
  profile/synthetic switch, Forward Planning, all five Backward goals, Card Comparison
  with a timeline chart, progress, import/export, and provenance. Profile-mode backward
  starts are future-only and catch-up means planned future misses. No card, due date,
  review log, or preset is written. Traceability: ADR 0225;
  `apps/api/src/fsrs_cards_api/{infrastructure/exam_optimizer,modules/revision_simulator}/`,
  `apps/workbench/src/{panels/revisionSimulator,charts/charts.tsx}`,
  `packages/api-client/src/client.ts`, `apps/api/tests/{unit,integration}/exam_optimizer`,
  `apps/workbench/tests/revisionSimulatorModel.test.ts`,
  `e2e/revision-simulator.spec.ts`; docs `architecture/{workbench,overview}.md`,
  `help/revision-simulator.md`, `testing.md`. Open items: Revision Scheduler contract,
  deck-subtree picker, and a UI for editing the shipped defaults JSON.

- **2026-11-30 — Assistant reads the on-screen review card on demand (ADR 0222).** The
  built-in assistant gains a consent-gated `get_current_card` read tool. Review publishes
  the visible card subject to `shell/reviewCardScope.ts`; the tool reads the rendered
  question, answer, choices, reveal state, and a bounded note snapshot when the learner
  asks, receipts the lookup, and stores nothing on the turn. No backend, schema, or bridge
  change. Traceability: ADR 0222;
  `apps/workbench/src/shell/{reviewCardScope.ts,assistant.ts,AssistantChat.tsx}`,
  `panels/review/ReviewPanel.tsx`,
  `tests/{assistant.test.ts,reviewCardScope.test.ts}`, `e2e/assistant-chat.spec.ts`; docs
  `architecture/assistant.md`, `help/assistant.md`, `testing.md`.

- **2026-11-30 — Assistant reads the note open in the Notes editor (ADR 0224).** The Notes
  panel publishes the saved note it is editing to `shell/editingNoteScope.ts`; the
  consent-gated `get_editing_note` tool returns the note type, real field names, saved
  fields, and a save-first dirty flag. The assistant's `propose_updates` draft is confined
  to the open note and waits in the AI Inbox. Embedded Browser editors do not publish.
  Traceability: ADR 0224;
  `apps/workbench/src/{shell/editingNoteScope.ts,shell/assistant.ts,shell/AssistantChat.tsx,noteEditor/NoteEditor.tsx,panels/notes/NotesPanel.tsx}`,
  `tests/{assistant.test.ts,editingNoteScope.test.ts}`, `e2e/assistant-chat.spec.ts`; docs
  `architecture/assistant.md`, `help/assistant.md`, `testing.md`.

- **2026-11-30 — Optimizer reset and Exam activity shell (ADR 0223).**
  `fsrs-exam-optimizer` is reset to a blank scaffold; 0.3.0 is archived at
  `archive/pre-reset-0.3.0`. The app retires the live revision-simulation backend (module,
  adapter, desktop job dispatch, routes, client types) and replaces the `revisionSimulator`
  rail activity with `exam`, whose sidebar lists the Revision Simulator and Revision
  Scheduler windows. Both panels are shell-only placeholders; layout v11 → v12 renames the
  activity. Traceability: ADR 0223;
  `apps/workbench/src/{shell/activities.ts,shell/ActivityBar.tsx,shell/ContextualSidebar.tsx,shell/layout/{schema,migrate}.ts,panels/revisionScheduler/}`,
  `e2e/exam.spec.ts`, `docs/help/revision-simulator.md`.
  Open items: design the Scheduler contract; rebuild the library API and rewire both windows;
  update the app's optimizer pin and add back contract tests. (The Simulator rebuild, repin to
  Revision Planner 0.1.0, and contract tests landed in ADR 0225; the Scheduler contract is
  still open.)

- **2026-11-29 — Revision Simulator replaces the Exam planner (ADR 0215, schema 63).**
  `fsrs-exam-optimizer` 0.3.0 is synthetic-only, so the real-library planner, `Exam
  optimized` sessions, live replan, rollover, the optimizer settings, and the stored
  `exam_plans`/`exam_grade_models` tables are removed. A new read-only Revision
  Simulator posts a `revision_simulation_request`, runs it in a dedicated child process
  (1/4/8 workers), and renders forward strategies, card traces, and backward searches.
  Migration `0065_retire_exam_planner` deletes optimizer sessions/items, drops both tables,
  and bumps the schema to 63; review logs remain. The page starts from the profile preset,
  timezone, and day-start hour and supports per-profile settings/result export and import.
  Traceability: ADR 0215; `modules/revision_simulator/`,
  `infrastructure/{exam_optimizer,revision_simulator}/`,
  `apps/workbench/src/panels/revisionSimulator/`, `docs/help/revision-simulator.md`.
  Open items: pin the committed 0.3.0 SHA, strengthen the upstream nested JSON schemas, and
  verify nested spawn in the frozen desktop build.


- **2026-11-26 — Whole-repository audit follow-up (ADRs 0209–0210, schema 60).**
  Documentation drift, confirmed correctness/security findings, scale limits, review
  transition flicker, statistics projections, next-card review delta, desktop export
  streaming, collision-proof dev tooling, and the hosted two-account review were delivered
  from the [audit ledger](2026-11-26-whole-repo-audit-ledger.md). Schema 59 added
  `statistics_review_buckets` (ADR 0209); schema 60 adds
  `users.statistics_rule_version`, makes stale projections read the exact raw log, and adds
  `scripts/recompute_statistics.py` (ADR 0210). Hosted sign-out seals account-scoped
  browser data with a per-account key (ADR 0211). D-22 (PostgreSQL) stays a future job
  that needs revision before the first hosted release.
  Records: [decided-work plan](2026-11-26-audit-decided-work-plan.md),
  [performance plan](2026-11-26-post-audit-performance-plan.md),
  [follow-up plan](2026-11-26-post-audit-followup-plan.md), and
  [hosted deployment review](2026-11-26-hosted-deployment-review.md).

- **2026-11-26 — Ad-hoc Standard, Forced, and Cram review (ADR 0204).** Browser
  selection and its row menu, Quick Search Review, and query/tag Study Now no longer start
  a filtered session. They open the read-only `POST /v1/review/queue`: Standard is the due
  stream; Forced adds all new cards and all learning not reviewed today and lifts the daily
  limits; Cram includes every active card in scope regardless of due or today's reviews.
  `POST /v1/reviews/cram` schedules only the first grade of a card per stored study day;
  later same-day grades are practice-only (no log, card update, claim, statistics, optimizer,
  or planner input) and return the FSRS preview. Review holds the queue temporarily and
  leaves a running session active; `bypass_limits` on review submit is limited to
  sessionless Forced. Traceability: ADR 0204 →
  `modules/sessions/{api,service,schemas}.py`,
  `modules/reviews/{api,service,schemas,models,errors}.py`,
  `infrastructure/fsrs_adapter/repositories.py`,
  `apps/workbench/src/shell/{adHocReview.ts,events.ts,Workbench.tsx}`,
  `panels/{browse/BrowsePanel.tsx,browse/{browseMenuModel,rowMenuModel}.ts,quickSearch/QuickSearchPanel.tsx,overview/OverviewPanel.tsx,review/{ReviewPanel.tsx,reviewSummary.ts}}`,
  `tests/{adHocReview.test.ts,browseInteraction.test.ts,reviewSummary.test.ts}`,
  `e2e/ad-hoc-review.spec.ts`; docs `decisions/0204-*`,
  `architecture/{scheduling,workbench}.md`, `testing.md`,
  `help/{browse,review,decks}.md`. Record:
  [2026-11-26-ad-hoc-review](slices/2026-11-26-ad-hoc-review.md). Evidence (2026-11-26):
  the scoped backend gate passes (ruff, mypy, sessions/reviews/architecture/OpenAPI
  suites); `pnpm ci:frontend` passes (client 59 tests, workbench 1274 tests, both
  typechecks, Vite build); the four affected Playwright specs pass 44/44. The full
  `ci:backend` suite passes (1,444 passed, 7 skipped).

- **2026-11-26 — Escape after a grade returns to the summary (ADR 0207).** During the
  graded pause, Escape applies the held queue exactly as **Next card** does and opens
  the summary; the grade stays written, and the last card now ends on the summary
  instead of an inert Escape. The summary's Next card opens the following front, and
  Focus/Theater still back out one step per Escape. Record:
  [2026-11-26-escape-after-grade-summary](slices/2026-11-26-escape-after-grade-summary.md).

- **2026-11-26 — Review grading-button styles.** Settings → Appearance → **Grading
  buttons** offers **Tinted fill**, **Soft wash** (default), and **Tinted outline**. The
  choice is one profile-local value, independent of the color theme; fixed Again/Hard/
  Good/Easy hues mix with the active theme surfaces, labels and intervals are centered,
  the single Next card / Show answer action follows the same style at its existing size,
  and the settings section previews each style with four chips and the single action. Record:
  [2026-11-26-review-grading-styles](slices/2026-11-26-review-grading-styles.md).

- **2026-11-25 — Review action bar and card-copy shortcut.** One fixed Review action slot
  holds **Next card** on the summary and graded pause, **Show answer** on the front, or the
  four ratings on the answer side. The rating row is centered and capped at four 120px
  buttons; the single button matches the row's width and 45px height, and the flag/menu
  controls sit beside it. Summary **Space/Enter** starts the queue, leaving Focus/Theater
  restores Escape, and **Ctrl+Alt+C** selects and copies the clicked card side. Record:
  [2026-11-25-review-action-bar](slices/2026-11-25-review-action-bar.md).

- **2026-11-24 — Importance tiers replacing card priority (ADR 0205, schema 55; deck
  default removed by ADR 0206, schema 57).** Card
  priority 1–5 is replaced by three global, editable importance tiers — **a** Vital (9.0),
  **b** High-Yield (5.0), **c** Testable (2.0) — resolved as explicit card tier > explicit
  note tier > c. The deck/subtree default tier introduced by the original slice was removed;
  there is no `deck` importance source. `decks.priority_weight` is renamed
  `branch_importance_tenths` (1–99, default 50), composing with the card value as
  `value × branch / 50` only in single-deck scopes. Note defaults and card overrides remain,
  and the Browser bulk menu offers **Set note importance** (all sibling cards inherit) and
  **Set card importance** (selected cards override, the direct/default action).
  Ordering/allocation only: due,
  stability, difficulty, retention, intervals, daily limits, review logs, and FSRS
  parameters are untouched. The API exchanges tier letters while storage uses 1–3;
  migration `0057_importance_tiers` resets old card priorities to c and maps branch
  importance 0→1/100→99; migration `0059_remove_deck_default_importance` drops
  `decks.default_importance_tier`. Formats stay v3 (`.fsz`/`.fszd`, library JSON, `.fszc`)
  with v1/v2 read-reset and a reported count; export omits the retired deck field and
  import ignores it. The app-facing exam-plan action field becomes
  `plan_order`; the read-only optimizer keeps `priority`/`user_priority` and receives the
  resolved tier as scope metadata. No sibling repository change. Record:
  [2026-11-24-importance-tiers](slices/2026-11-24-importance-tiers.md). Sibling handoffs:
  [fsrs-full](../archive/2026-11-24-importance-tiers-fsrs-full.md) and
  [fsrs-exam-optimizer](../archive/2026-11-24-importance-tiers-fsrs-exam-optimizer.md)
  (both closed 2026-12-06).

- **2026-11-24 — Review Focus and Theater modes (ADR 0200).** Review gains two
  session-only presentation modes. **Focus** makes the mounted Review panel a fixed
  full-window surface while keeping its own header. **Theater** renders the same Review
  surface inside a borderless in-app floating window over a dark scrim: centered at the
  configured maximum width (60% of the screen by default) and 80% height, movable by its
  grip, resizable from its corner, with backdrop transparency (default 30%) and maximum
  width (default 60%) stored profile-locally
  in Settings → Appearance → Review theater. F/T toggle them, the Review header and command
  palette expose them, and Escape backs out one step (answer → question → summary → leave
  the mode). The mode never writes the Dockview layout, card, queue, or session, so exiting
  restores the same card, answer side, typed text, timer, and session. Record:
  [2026-11-24-review-presentation-modes](slices/2026-11-24-review-presentation-modes.md).

- **2026-11-24 — Per-deck daily limits (ADR 0196).** Deck Options activates **This deck** and
  **Today only** in Daily Limits. Limits resolve per immediate deck with today-only →
  persistent deck override → the deck's preset precedence; the deck's preset (`decks.preset_id`)
  is the fallback, not the card's preset. Normal, stream, and weighted planning cap each
  deck's pool, session overrides are one total, and filtered/ahead keep the ADR 0018 bypass.
  Claims carry the card's deck scope and raise the effective limit. The panel splits **Save
  preset**, **Save deck settings**, and **Save today's limits**. Migration `0055`, schema 53,
  library schema 10. Record: [2026-11-24-deck-daily-limits](slices/2026-11-24-deck-daily-limits.md).

- **2026-11-24 — Live optimizer queue refresh (ADR 0195).** An opt-in Settings → Study
  preference refreshes an active **Exam optimized** queue in place every N attempts (default
  10) or after the queue plan ages out (20 minutes). `POST /v1/sessions/{id}/optimizer-replan`
  builds a plan from the session's immutable budget anchor, follows the chain tip with a
  compare-and-set, and reconciles pending items under a session row lock. Reviewed items stay
  reviewed, skipped items are never resurrected, the first planned card is protected, and the
  attempt cap and cumulative used count never reset. Expected failures are typed `unchanged`
  outcomes. The workbench adds `session.queueReplanned`, a live-replan controller, and the
  Settings section. This completes app-side optimizer SLICE-11 live mode; the optimizer
  library remains read-only. No migration or API version change. Record:
  [2026-11-24-live-optimizer-replan](slices/2026-11-24-live-optimizer-replan.md).

- **2026-11-24 — Greedy v2, last_rating, and optimizer re-pin (ADR 0193).** Both optimizer
  engines now receive the selected grade model; the old greedy-ignores-personalization
  warning is removed. The snapshot supplies each LEARNING/RELEARNING card's latest submitted
  rating as `last_rating` (canonical review-log order, included in the fingerprint). Greedy
  plans now use `greedy_v2`, report `estimate_kind="expected_gain_proxy"`, and change
  predicted recall, priorities, and run ids; historical `greedy_v1` results are not
  reproducible. `FSRS_EXAM_OPTIMIZER_REF` moves to `cd52c05`. Record:
  [2026-11-24-greedy-v2-last-rating-repin](slices/2026-11-24-greedy-v2-last-rating-repin.md).
- **2026-11-24 — Exam planner revision calendar (ADR 0192).** The pane defines its window
  with a revision start date and the exam date and paints off days on a whole-window
  heatmap (click, drag, shift-range, weekday rows, presets, undo), with a green first-day
  marker and a red exam day. Daily, weekday, and per-day attempt caps expand into the
  complete per-date map automatically; the allowed/blackout and per-date text fields are
  gone. The adapter rejects a window longer than 366 days, which covers create, from-policy,
  and comparison requests. No schema, migration, or API shape change. Record:
  [2026-11-24-exam-planner-calendar](slices/2026-11-24-exam-planner-calendar.md).
- **2026-11-24 — Calibration export loading and stored grade models (ADR 0191).** The local
  planner can load an `exam_calibration_observations/1` export, fit the personalized model,
  and store only aggregate probabilities/counts, disclosure, and content-free export
  metadata in the new `exam_grade_models` table (migration `0054_exam_grade_models`, schema
  52). Plans and comparisons select a stored model with `grade_model_artifact_id` and reuse
  it without refitting; the endpoint is local-mode only, and the export's review rows are
  never persisted. Record:
  [2026-11-24-calibration-export-model-store](slices/2026-11-24-calibration-export-model-store.md).

## Delivered history

Delivered slices and earlier program records moved to the
[slice roadmap archive](../archive/slice-roadmap-archive.md). Read it only when tracing an earlier
decision; the current state is above.

## How to resume a workstream

Read, in this order:

1. `CLAUDE.md` — identity, routing table, boundaries, commands.
2. `docs/SDLC-GOVERNANCE.md` — process authority and quality gates.
3. [Workstream ownership](ownership.md) — active workstreams, owned paths, the integrator,
   and the scoped verification matrix.
4. This file — the current work, then `delivered-log.md` for new delivery records.
5. `docs/README.md` — the documentation index; then only the routed architecture documents
   and ADRs that the owned paths touch.
6. `git log --oneline` — what was actually delivered.

Do not re-read the entire ADR set or run the whole baseline at session start. The
initialization report is point-in-time; read it only when auditing the baseline.

Run the scoped verification row for your owned paths from
[ownership.md §Scoped verification matrix](ownership.md#scoped-verification-matrix). For
documentation changes, also run `pnpm docs:check`. If the workstream is integrating, closing a
milestone, or preparing a release, run the full baseline below instead.

## Full baseline (CI, nightly, release)

The following sequence is the integration and release gate, not per-session work:

```powershell
cd apps/api
uv sync
uv run alembic upgrade head
# Use a temporary DATABASE_URL for the downgrade if the dev library matters.
uv run alembic downgrade base
uv run alembic upgrade head
uv run pytest
uv run ruff check .
uv run mypy src
cd ../..
pnpm install
pnpm docs:check
pnpm client:typecheck
pnpm client:test
pnpm workbench:typecheck
pnpm workbench:test
pnpm workbench:build
pnpm workbench:e2e
pnpm workbench:e2e:auth
cd apps/desktop/src-tauri; cargo test; cd ../../..
pnpm desktop:check
pnpm desktop:backend:build
pnpm desktop:smoke
```

Do not prompt only "build using PROJECT_BRIEF.md". The brief states requirements; it does
not describe what exists or which decisions are settled.

## Documentation maintenance (every slice)

- [ ] A new, moved, or deleted document under `docs/` has front matter and is picked up by
      `pnpm docs:generate`; `docs/README.md` must still link every document.
- [ ] A new or removed ADR has front matter; `pnpm docs:generate` updates
      `docs/decisions/README.md` and its count.
- [ ] A delivered slice adds a record under `docs/tasks/slices/YYYY-MM-DD-<slug>.md`; never
      edit a delivered record.
- [ ] A new or renamed Help topic updates `docs/help/<topic>.md` and the `HelpTopic` union
      in `apps/workbench/src/shell/help.ts` together.
- [ ] A contract or invariant change updates the owning `docs/architecture/*.md` and
      refreshes its `Status`/`Date` line.
- [ ] The active workstream record in [ownership.md](ownership.md) is updated or closed.
- [ ] `CLAUDE.md` stays at or below 200 lines; task detail goes to the owning document plus
      a routing-table row.
- [ ] `pnpm docs:check` passes, then
      `cd apps/api && uv run pytest tests/architecture/test_documentation.py`.
- [ ] A finished point-in-time record (plan, audit, handoff, or program report) is marked
      `Archived`, moved to `docs/archive/`, and picked up by `pnpm docs:generate`.
- [ ] No living document exceeds the 1,000-line budget; split it or move history into an ADR.

Generated files: `docs/decisions/README.md`, the region between the `docs-index` markers in
`docs/README.md`, `docs/archive/README.md`, and `docs/tasks/delivered-log.md`. Never
hand-edit those regions; run `pnpm docs:generate` instead.

CI is defined at `.github/workflows/ci.yml` (PR gate) and `.github/workflows/e2e.yml`
(nightly/manual Playwright). It requires the two GitHub repositories, the `FSRS_FULL_*`
repository variables, and `SIBLING_REPOS_TOKEN`; see
`docs/SDLC-GOVERNANCE.md` §9.2. Until the variables and secret are configured and the first
CI run is green, `pnpm ci:backend`, `pnpm ci:frontend`, and `pnpm ci:postgres` are the local
gate.

## Planned slices 20–21 — Mercy capacity rebalancing (ADR 0095)

- **Status:** Planned, not started. The owner approved the design on 2026-11-06. Implement
  one bounded slice at a time; the next free migration, schema 40, ADR 0095.
- **Requirement IDs:** proposed `REQ-SESS-020` (capacity profile and session ceiling),
  `REQ-SESS-021` (mercy preview/apply/undo), `REQ-SESS-022` (automatic mercy). Add them to
  the product brief when the first slice starts.

### Slice 20 — Mercy core

- Objective: deliver on-demand mercy — a per-user capacity profile, the weighted cost
  model, the horizon optimizer, preview/apply/undo, the shared Mercy window, and capacity
  enforcement in sessions.
- Requirement IDs / ADRs: REQ-SESS-020, REQ-SESS-021; ADR 0095 (primary), 0012, 0013,
  0018, 0019, 0045, 0091, 0093.
- Dependencies: unified Reschedule (ADR 0093) merged or its `card_schedule_changes` shape
  stable; migration `0037` head; `fsrs_core` retrievability through the app adapter; the
  OpenAPI/client regeneration order.
- Affected modules/interfaces: new `modules/mercy/{service,optimizer,schemas,api,ports}.py`;
  `modules/content/{schemas,service,api}.py` settings;
  `infrastructure/content/{models,repositories,unit_of_work,browser_index}.py`;
  `infrastructure/fsrs_adapter/repositories.py` (batched retrievability and the user-level
  capacity claim); `modules/sessions/{service,queue}.py` effective allowance;
  `infrastructure/database/schema.py`; `apps/workbench/src/shell/mercy/*`,
  `panels/settings/MercySettingsSection.tsx`,
  `panels/browse/{BrowseRowMenu.tsx,rowMenuModel.ts}`,
  `panels/quickSearch/QuickSearchPanel.tsx`, Browse/Review menu entry points;
  `packages/api-client`.
- In scope: the three capacity layers and the nested settings object; effective review
  allowance `min(preset, remaining capacity)`; learning first, then reviews, then new; the
  cost model (`λ = 0.2`, priority weight); postpone, advance, and hybrid spillover passes;
  residual overdue reporting; preview/apply/undo; `run_id` on `card_schedule_changes` and
  `mercy_runs`; Pos only for NULL `run_id` and the projection rebuild; the Mercy window
  with the capacity editor; the right-click entry points in Browse and Quick Search with
  Selected cards / Whole collection scope (Quick Search note IDs resolve server-side);
  the help topic.
- Out of scope: automatic mode (slice 21); per-deck capacity; sibling dispersion;
  long-run workload modeling; exam-plan integration (mercy stays blocked while a plan is
  active).
- Acceptance criteria: capacity is enforced by sessions and reflected in the preview;
  every day in the planning window is at or below capacity or is reported as residual; only
  `cards.due` changes; no FSRS state or review log changes; manual Reschedule still
  increments Pos and mercy does not; undo restores eligible cards and reports partials; an
  active exam plan returns a conflict for preview/apply; right-clicking in Browse or Quick
  Search opens the window scoped to the selection, the Whole collection toggle recomputes,
  and non-selected cards remain fixed demand; ordering and tie-breaks are deterministic;
  every row and query is user-scoped; the migration round-trips.
- Tests: unit — cost, priority weighting, advance bound, spillover, residual, determinism;
  integration — settings and capacity resolution, preview/apply/undo, concurrency skip,
  Pos/projection, plan conflict, migration `0040`; workbench — pure math, dialog, settings
  section, row/Quick Search menu items, scope switch; e2e — right-click in Browse and Quick
  Search, configure capacity, preview, apply, undo; docs gate and the gated PostgreSQL
  suite.
- Verification commands: `pnpm ci:backend`, `pnpm ci:frontend`; `pnpm ci:postgres` when
  `TEST_POSTGRES_URL` is set; focused Playwright; migration round-trip; documentation
  test.
- Documentation/migration updates: ADR 0095; `docs/architecture/{scheduling,database,
  workbench}.md`; new `docs/help/mercy.md` and the `HelpTopic` union; `docs/README.md`;
  `docs/decisions/README.md`; this roadmap; OpenAPI snapshot and generated client.
- Evidence: none yet.
- Status: Planned.

### Slice 21 — Mercy automatic mode

- Objective: add opt-in automatic mercy — settings toggles and thresholds, an idempotent
  auto endpoint, the first-open trigger, the banner/history/undo surface, cooldown, and the
  structural-deficit guard.
- Requirement IDs / ADRs: REQ-SESS-022; ADR 0095, 0019, 0045.
- Dependencies: slice 20.
- Affected modules/interfaces: `modules/mercy/{api,service}.py`; the workbench app
  startup/status path and `shell/mercy/*`; `panels/settings/MercySettingsSection.tsx`;
  `packages/api-client`.
- In scope: auto off by default; the threshold formula (10 cards, 5% of demand, 5%
  improvement, one run per study day, 3-day cooldown with 1.25× growth, three consecutive
  runs then a capacity warning); the no-op/hint response; the visible banner with undo; run
  history; exam-plan and active-session behavior.
- Out of scope: a background worker or scheduler; OS notifications; automatic capacity
  changes.
- Acceptance criteria: auto never runs with an active plan; it is idempotent per study
  day; it applies only when eligible; the banner and history make every run visible and
  undoable; a no-op is silent except for an optional hint; the structural guard stops
  repeated daily moves.
- Tests: integration — eligibility, cooldown, idempotency, plan block, undo; workbench —
  startup call and banner; e2e — enable auto, next-day trigger, no-op.
- Verification commands: as slice 20; add the focused auto e2e flow.
- Documentation/migration updates: `docs/architecture/{scheduling,workbench}.md`;
  `docs/help/mercy.md`; `docs/testing.md`; this roadmap. No further migration.
- Evidence: none yet.
- Status: Planned.

## Planned slices 22–24 — Review-log storage compaction (ADR 0142)

- **Status:** Slices 22–24 delivered 2026-11-13. The owner approved the program on
  2026-11-13 with an explicit approval gate after each slice. Final migration
  `0046_review_log_id_blob`, schema 44; ADRs 0142 and 0144.
- **Requirement IDs:** proposed `REQ-STORAGE-001` (lossless compaction), `REQ-STORAGE-002`
  (size target), `REQ-STORAGE-003` (no query regression), `REQ-STORAGE-004`
  (backup/rollback and exact downgrade).

### Slice 22 — Review-log benchmark harness (delivered 2026-11-13)

- Objective: make the review-log size and query gates reproducible before any schema change.
- Requirement IDs / ADRs: REQ-STORAGE-001, REQ-STORAGE-003; ADR 0142 (program).
- Dependencies: schema 42, Alembic head `0044_long_note_tags`.
- Affected modules/interfaces: new `apps/api/scripts/benchmark_review_logs.py`; new
  `apps/api/tests/integration/test_review_log_benchmark.py`; roadmap and ownership.
- In scope: deterministic 146,000-log fixture at an explicit Alembic revision; `dbstat`
  per-table/index measurement with a logical fallback; query plans and p50/p95 for daily
  counts, retention grouping, card history, a 30-day user window, and the 500-card browser
  aggregate; `compare` and `uuid-closure` reports. Read-only measurement.
- Out of scope: production code, schema, API, or migration changes.
- Acceptance criteria: three builds reproduce the baseline within 1%; the measured baseline
  is ~848 B/log and ~123.8 MB/year; query plans and p95 are captured; `measure` leaves the
  database byte-identical; the UUID closure is reported.
- Tests: integration — deterministic build, read-only measure, query plans, compare gates,
  UUID closure.
- Verification commands: `cd apps/api && uv run ruff check . && uv run mypy src`; `uv run
  pytest tests/integration/test_review_log_benchmark.py -q`; `pnpm docs:check`.
- Documentation/migration updates: this roadmap, ownership, and a delivered slice record.
  No ADR or migration.
- Evidence: `848.12 B/log`, `123.83 MB/year`, three identical 146k builds (0.0% spread);
  query and UUID-closure evidence in
  [the slice record](slices/2026-11-13-review-log-benchmark.md).
- Status: Delivered 2026-11-13.

### Slice 23 — Lossless local encodings and merged index (delivered 2026-11-13)

- Objective: reduce `review_logs` to ~672 B/log (~98 MB/year) without changing a logical
  value or external response.
- Requirement IDs / ADRs: REQ-STORAGE-001, REQ-STORAGE-002, REQ-STORAGE-003,
  REQ-STORAGE-004; ADR 0142.
- Dependencies: slice 22; measured baseline and approved size/query gates.
- Affected modules/interfaces: `infrastructure/fsrs_adapter/{types,models,mappers}.py`;
  `infrastructure/content/browser_index.py`; `infrastructure/database/schema.py`; migration
  `0045_review_log_compact`; store, migration, desktop, maintenance, transfer, and PostgreSQL
  tests; `docs/architecture/database.md`; `docs/testing.md`.
- In scope: `UtcDateTimeMicros`, `StudyDayInt`, and `RetentionSourceCode`; epoch-microsecond
  timestamps and integer study days; integer retention source; merged
  `(user, preset, study_day, state_before, rating)` index; SQLite copy-swap migration with
  exact row equality; PostgreSQL in-place retention-type/index changes; historical-migration
  compatibility; schema 43.
- Out of scope: UUID storage changes; dropping the history index; float32 or retention
  quantization; `VACUUM`.
- Acceptance criteria: every logical value identical before/after and after downgrade;
  `foreign_key_check` empty; size ≤679 B/log, table ≤285 B/log, annual ≤99 MB, ≥20% below
  baseline; query p95 within the approved ceilings and ≤1.2× baseline; migration ≤30 s on
  146k rows; OpenAPI snapshot unchanged; pre-migration backup and restore drill pass.
- Tests: migration `0045` row-for-row equality and downgrade; SQLite store edge cases;
  PostgreSQL store; current-reader compatibility against schema-42 storage; schema-version
  updates.
- Verification commands: `pnpm ci:backend`, `pnpm ci:frontend`, `pnpm docs:check`,
  `pnpm openapi:export` with an empty generated diff, `pnpm ci:postgres` when configured;
  focused migration and store pytest commands from the program plan.
- Documentation/migration updates: ADR 0142; `docs/architecture/database.md`;
  `docs/testing.md`; schema 43; delivered slice record.
- Evidence: 146k fixture measured 676.06 B/log and 98.71 MB/year (20.3% below the 848.12
  B/log schema-42 baseline); all approved query gates pass; pre-migration backup and restore
  drill preserved 178/178 logs. Details in
  [the slice record](slices/2026-11-13-review-log-compact.md).
- Status: Delivered 2026-11-13.

### Slice 24 — `log_id` as a 16-byte BLOB (delivered 2026-11-13)

- Objective: recover the remaining ~7% by storing log identity as raw bytes on SQLite
  across the three tables that carry it.
- Requirement IDs / ADRs: REQ-STORAGE-001, REQ-STORAGE-002, REQ-STORAGE-003,
  REQ-STORAGE-004; ADR 0142.
- Dependencies: slice 23.
- Affected modules/interfaces: `review_logs.log_id`, `review_session_items.log_id`,
  `card_presentations.review_log_id`; new `UuidBlob` type; migration
  `0046_review_log_id_blob`; schema 44; session/presentation and PostgreSQL tests.
- In scope: `LargeBinary(16)` on SQLite and native UUID on PostgreSQL; three-table copy-swap
  migration; canonical-hex audit; NULL preservation; ordering proof; schema 44.
- Out of scope: `user_id`, `card_id`, `preset_id` or other UUID columns; library-wide UUID
  conversion; index drops.
- Acceptance criteria: ≤630 B/log and ≥6% additional reduction vs slice 23; annual ≤92 MB;
  ≥25% cumulative; exact downgrade; both child FKs enforced; cursor order identical; all
  slice 23 gates still pass.
- Tests: migration `0046` equality and downgrade; 10k-UUID ordering property; session and
  presentation link round trips; PostgreSQL suite.
- Verification commands: the slice 23 matrix plus focused session/presentation tests.
- Documentation/migration updates: ADR 0144; `docs/architecture/database.md`; schema 44;
  delivered slice record.
- Evidence: 146k fixture measured 619.79 B/log and 90.49 MB/year (26.9% below the 848.12
  B/log schema-42 baseline, 8.3% below Slice 1); all query gates pass; the pre-migration
  drill preserved 178/178 logs. Details in
  [the slice record](slices/2026-11-13-review-log-id-blob.md).
- Status: Delivered 2026-11-13.

## Deferred to later slices

- Master/student synchronization and a record-scoped access token for external editing (design:
  `docs/architecture/synchronization.md`; scoped user-requested export is delivered in slice 19).
- Hosted webapp static serving (nginx/compose web service) and a strict hosted CSP.
- Hosted PostgreSQL backup automation, backup encryption, and automatic offsite copies.
  Manual external copies now have a reminder (Slice 30, ADR 0119); the app still never
  writes to an external location by itself.
- CSV duplicate handling and JSON import into non-empty libraries are now delivered by
  Slice 16 (ADR 0052); the legacy `option_columns` API remains for pre-0046 custom MC types.
- A fuzzy typed-answer policy.
- OAuth, email verification and email-based reset, refresh-token rotation, and
  account-deactivation UI.
- Per-user browser layout scoping (accounts on one browser currently share the layout key).
- Opening an arbitrary library file and restoring from the browser/hosted client.
- **Fast Add follow-ups (proposed, unscheduled; ADR 0073/0075/0082).** Deliberately outside
  the delivered slice:
  - An OS-level global hotkey through Tauri, so a capture can start while the window is
    unfocused. The delivered `Ctrl/Cmd+Alt+N` is application-scoped.
  - More entry points that pass their context deck: the Overview **Add note** action,
    Browse and Review toolbar actions, and a deck-row **Add note here** context-menu item.
  - A one-step undo after a save, using the existing soft-delete note path and a transient
    inline or status-bar action.
  - A full note-type picker inside Fast Add beyond the marked quick types, and authoring
    Multiple Choice there.
  - A duplicate hint before saving. `ContentService.preview_note` already computes
    `duplicate_note_id`, but no HTTP route exposes it.
  - Tag autocomplete in the Tags field from `GET /v1/tags` (the dialog currently accepts
    free-form comma-separated tags only).
  - A searchable deck combobox for very large deck trees; the native selector is fine for
    normal libraries.
  - Index refresh after save, or background indexing, so suggestions learn from recent
    notes. Today suggestions use only explicitly indexed notes.
- **Workbench bundle weight (measured 2026-11-18).** The Vite reporter's ">500 kB" warning
  names only the entry chunk (965 kB minified / 258 kB gzip): `react-dom`, `dockview-core`,
  the workbench shell, and `zod`, all required to paint the first frame. It is expected
  output, and on desktop Tauri serves it from local disk over `tauri://localhost`, so it
  needs no fix. Do not raise `chunkSizeWarningLimit`; the warning is the tripwire for a
  panel losing its lazy import. The one avoidable cost is the assistant surface: the
  secondary sidebar starts closed but statically imports `AssistantChat`, which preloads
  the markdown stack (`lib`, 180 kB / 54 kB gzip) on every launch. Move it behind the
  existing lazy-panel pattern when hosted-webapp cold load starts to matter. This reduces
  first paint by roughly 60 kB gzip but does not silence the warning.
- **Deck options pending work** — the ordered slice map for every disabled, placeholder,
  or partially implemented control on the deck Options page is the
  [Deck Options Pending Slice Map](deck-options-slice-map.md). Future queue: **DO-6 audio
  foundation → DO-7 audio toggles → DO-8 Easy Days**; blockers and appendix items live there.
- Other product-driven items remain in Open decisions, including the study-only, unscheduled [Image Occlusion Automation Study](image-occlusion-automation-study.md) (automatic OCR and AI-assisted masks; proposed architecture, default-off gating plan, and open decisions).
- **Caret inline editing follow-ups (proposed, unscheduled; ADRs 0272–0274).** Caret insertion, character/word deletion, typing (including Space), Escape, and in-memory undo/redo for inline edits are delivered; remaining follow-ups are editing over a text selection/replacing a word, draft/Save-Cancel, and Level 3 IME composition, paste, and extended multiline source-faithful inline typing with review shortcut isolation.

## Open decisions

- **FTS browser escalation** — the SQL/card projections from ADRs 0076–0077 are delivered;
  the remaining proposal is SQLite FTS5 trigram plus PostgreSQL `pg_trgm` behind one port,
  triggered by >250k cards or Browse p95 above 250 ms. See the search entry above.
- **Priority-weighted random curve** — pin the final curve shape; ADR 0025 settles the
  effective-weight model and ADR 0017's off/within-band/exploration modes remain.
- **Deck options** — the pending controls are tracked as DO-1…DO-10 in the
  [Deck Options Pending Slice Map](deck-options-slice-map.md). Easy Days waits for
  `fsrs_core` weekday-load support; manual burying is implemented by ADR 0028;
  automatic sibling burying is delivered as DO-1/DO-2, and the new-cards/review-limit
  coupling is delivered as DO-3.
- **Preset reassignment flow** — removal stays blocked while a preset is in use; a guided
  "reassign decks, then remove" flow is future work.
- **Postpone-driven priority** — the per-card `postponed_count` is now recorded
  transactionally (ADR 0091/0093). Automatically adjusting priority from repeated
  postponements as a neglect signal is pending validation and is not implemented.
- **Mercy** — capacity-aware horizon rebalancing is designed in ADR 0095 and planned as
  slices 20–21 below. It supersedes the per-card relative-delay note originally deferred
  under unified Reschedule (ADR 0093). Mercy is unavailable while an exam plan is active.
- Percentile tie handling and the reference-scope selector.
- Session history UI and optional session names.
- How multiple library files keep distinct library IDs (the local profile is created lazily).
- Presentation-row retention for multiple choice.
- ~~PyInstaller sidecar vs bundled Python~~ — resolved by ADR 0022 (PyInstaller one-dir
  shipped as a Tauri bundle resource).
- CSV duplicate handling/idempotency and whether JSON import should ignore soft-deleted rows.
- Backup encryption, offsite copies, scheduled snapshots while the app runs, and hosted
  PostgreSQL automation (backup folder and daily retention are delivered by ADR 0115).
- Menu bar and full keyboard map once File/Edit/View actions exist.

## Guardrails

- Never modify `fsrs-full` or `learning-app`; add `fsrs-exam-optimizer` when it becomes a
  dependency.
- Never reimplement FSRS math or planning logic.
- Never fabricate reviews or plan writes into card state.
- Desired retention is the only retention field; card-level always wins.
- Priority and session ordering never mutate FSRS state or due dates.
- Do not use `QueueService` for session counts; use the app’s `SessionQueueService`.
- Ahead/filtered logs are real logs, excluded from daily allowances at the claim level,
  and tagged via `review_session_items`.
- Randomization changes order only; it never changes the selected set or plan coverage.
- Every row is user-scoped; no cross-user queries.
- Portable SQLAlchemy types and UTC storage only.
- Every `docs/` document is indexed; the documentation test is part of the backend gate.
- One bounded slice at a time, tests with code, docs updated when contracts change.
