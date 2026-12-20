---
title: "Image Occlusion Automation Study"
summary: "Future guide for automatic OCR and AI-assisted image occlusion: verified repo findings, proposed architecture, default-off gating plan, and open decisions."
status: "Active"
date: "2026-12-20"
---

# Image Occlusion Automation Study

**Not started.** This is a future-development guide recorded on 2026-12-20 from a read-only
study of the repository. Nothing described here is implemented; no ADR has been accepted.
Use it as the starting point if automatic or AI-assisted image occlusion is taken up.

## Intended scope

Three modes inside the existing Image Occlusion editor:

- **Manual** — unchanged.
- **Automatic** — local OCR detects labels and builds masks without an LLM or network
  access after setup.
- **AI-Assisted** — OCR detections plus a provider model chose useful learning concepts,
  group/merge labels, and apply educational presets (for example USMLE Step 1) or custom
  instructions.

AI selects stable detection/label IDs only; OCR owns geometry. Generated masks stay
editable in the same editor, occlusion document, and card-generation path.

## Verified findings (2026-12-20)

- **Occlusion document.** Note type `image_occlusion`, one template, fields `occlusion`
  (JSON), `image`, `header`, `back_extra`, `comments`, `source`. `occlusion` is versioned
  JSON v1: normalized 0–1 coordinates, `mode` (`hide_all_guess_one`,
  `hide_one_guess_one`, `hide_all_reveal_all`), `mask_color`, `mask_opacity`, and shapes
  (`rect`, `ellipse`, `polygon`, `freehand`, `text`, `arrow`) with optional `group`,
  `angle`, `fill`, and `font_size`. One card per group; caps are 300 shapes and 500 points
  per shape. Backend code: `modules/content/occlusion.py`, `rendering.py`
  (`CardContent.occlusion` is exposed in the OpenAPI snapshot), `validation.py`,
  `note_types.py`.
- **Editor.** `apps/workbench/src/noteEditor/ImageOcclusionEditor.tsx` is a React SVG/DOM
  editor. Every edit flows through `commit(next)` to
  `onChange("occlusion", serializeOcclusion(next))`; undo/redo is JSON snapshots (about
  99) in component state. Appending generated shapes through that path reuses editing,
  undo, grouping, and save. `OcclusionCard.tsx` and `occlusion.ts` render the same masks in
  Review, previews, hover, and quick search, so new shapes work in every study mode with no
  renderer work.
- **Media.** Blobs live in the companion database and notes store `media:<uuid>`. PNG,
  JPEG, WebP, and SVG are accepted; clipboard paste and drop already work. SVG active
  content is rejected on upload and SVGs are served through `<img>` under a
  script-blocking CSP. The probe parses headers in pure Python (no image library) and
  ignores JPEG EXIF orientation while browsers rotate photos on display — a latent
  coordinate mismatch to respect or fix. The backend can read image bytes from a media ID.
- **OCR and jobs.** No OCR, no image decode dependency, and no generic background job
  queue exist. The backend already bundles ONNX Runtime (`onnxruntime`,
  `onnxruntime-windowsml`), numpy, tokenizers, and piper-tts; downloaded models live under
  `<library-dir>/models` using SHA-256-pinned scripts (see
  `apps/api/scripts/download_embedding_model.py`) and status endpoints. The desktop backend
  is a PyInstaller build.
- **AI providers.** Only the browser-side Assistant (`apps/workbench/src/shell/assistant.ts`)
  has providers: Anthropic, OpenAI, and DeepSeek with hard-coded model lists. Keys live in
  browser-profile storage and never reach the backend; requests go directly from the
  webview (the Tauri CSP allows those three hosts); per-provider consent and AI Inbox
  proposals exist. Chat is text-only — there is no image/vision input plumbing — and it is
  coupled to the assistant prompt and read-only tool loop. The backend has no runtime HTTP
  client (httpx is dev-only).
- **Importance tiers.** A/B/C tiers exist as card-level `card_importance` overrides and a
  note-level default. Assistant proposals already accept a tier. A mask in an unsaved
  editor draft has no card yet.
- **Tests.** Backend pytest unit/integration/architecture tests under `apps/api/tests`;
  vitest under `apps/workbench/tests` (including `occlusion.test.ts`); Playwright
  `e2e/image-occlusion.spec.ts`.

## Proposed architecture

- **Backend OCR module.** Add a self-contained module behind a provider port (for example
  `modules/ocr`). Prefer PaddleOCR-family detection/recognition models converted to ONNX
  and run on the bundled ONNX Runtime; avoid the heavy `paddlepaddle` package (PyInstaller
  risk). Tesseract (external binary) stays a later optional provider. Add Pillow as the
  decode dependency, in an optional dependency group and lazily imported.
- **OCR endpoint.** Accepts a media ID and returns detections (text, quad, confidence,
  orientation), grouped labels, and ready normalized mask shapes (rectangle with padding
  clipped to 0–1; existing `angle` or a polygon for rotated text). Grouping heuristics live
  in the backend and are unit-tested. Handle the 300-shape cap with a visible message.
- **AI stays in the workbench.** Extract a small provider-transport module from the
  assistant; add an explicit per-model vision flag (Anthropic image block, OpenAI Responses
  `input_image`, DeepSeek Flash vision unverified — do not assume). AI returns
  label/detection IDs only. Validate responses locally against a schema; failures or bad
  IDs must leave existing masks untouched. Keep text-only and multimodal paths explicit in
  code and UI. Do not move keys to the backend.
- **Provenance.** Optional additive fields in the occlusion JSON (`source`, OCR text and
  confidence, detection references, AI importance and reason, group). No database
  migration. The parser accepts unknown keys, but the workbench
  `parseOcclusion`/`normalizeShape` currently drops them and must be extended. Keep these
  fields out of `CardContent` at first to avoid an OpenAPI contract change.
- **Regeneration.** Keep existing masks (default), replace only automatic masks, or
  replace all with confirmation; use the existing undo path.
- **UI.** Automatic and AI-Assisted controls in the existing editor. Run OCR as one
  request with client cancellation (`AbortController`) and a session cache keyed by media
  ID and configuration, reused when switching from Automatic to AI-Assisted. No job queue.
- **SVG optimization.** Optionally extract `<text>` directly from SVG (handling viewBox
  and transforms, with safe XML parsing) only when reliable; otherwise rasterize for OCR.
- **Tier suggestions.** Defer. Per-card A/B/C assignment needs a post-save card path or
  stays note-level.

Estimated size if pursued: roughly 5–7 slices (OCR infrastructure and models; endpoint
and grouping; Automatic mode in the editor; provider extraction and AI mode; provenance
and regeneration; tiers; documentation and release).

## Keeping it out of the main app until reviewed

- Build on a feature branch (`feature/occlusion-automation`) with one slice per commit,
  and/or dark-merge slices behind a default-off gate.
- **Gate.** One small typed local-profile preference (same pattern as assistant consents
  and tag-suggestion preferences), default off. Load new UI with a dynamic `import()` so
  it is absent from the normal path. The existing editor gets one conditional mount point.
- **Backend.** Own route prefix; no migration; optional dependency group with lazy import
  so existing tests run without OCR dependencies. Missing models make the endpoint report
  unavailable.
- **AI gate.** Requires an existing provider key plus a dedicated consent for sending
  recognized text or an image to the provider.
- **Guardrail tests.** Assert default-off behavior; leave existing occlusion tests and E2E
  unchanged; add tests only for the new module and the enabled flow; verify the desktop
  build with and without the OCR extra.
- **Release slice (only after review and user confirmation).** Help docs,
  `pnpm docs:generate`, remove the dev gate or promote it to a setting, then the full
  `ci:backend`, `ci:frontend`, and desktop smoke checks.

## Pending decisions

1. OCR runtime: ONNX PaddleOCR-family models (recommended), Tesseract, or PaddleOCR
   Python package.
2. AI call location: workbench using existing browser-stored keys (recommended), or a
   backend proxy.
3. Additive provenance metadata in the occlusion JSON: yes or no.
4. Tier A/B/C suggestions: now (needs a card-level path) or deferred.
