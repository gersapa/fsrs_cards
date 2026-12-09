---
title: "0247 — App default card stylesheet"
summary: "Every card surface injects an app-level default stylesheet before the template's scoped CSS; the Styling tab shows it read-only with Customize and Reset, and Image Occlusion adds an occlusion layer."
status: "Accepted"
date: "2026-12-09"
---

# 0247 — App default card stylesheet

- **Status:** Accepted
- **Date:** 2026-12-09
- **Amends:** ADR 0040 (per-template CSS remains the storage unit; no backend change).
- **Related:** ADR 0208 (user-owned copies are never rewritten), ADR 0032
  (copy-on-write built-ins), ADR 0033 (template presentation recipe).

## Context

ADR 0040 makes the template the unit of card styling: each card type stores its CSS in
`render.css`, and an empty value falls back to the CSS modules' structural styles. The
workbench theme tokens style the shell but not card content, so a new or minimal template
renders functional but plain content: no spacing rhythm, note-field treatment, or choice
presentation.

Anki-style authoring starts from a default stylesheet that a learner can inspect and
copy. Without an app-level default, every template author must rediscover the baseline,
and the same presentation is duplicated across templates.

## Decision

- **One shared default layer.** `CONTENT_DEFAULT_CSS` is the app-level baseline for every
  card kind. `OCCLUSION_DEFAULT_CSS` adds image-occlusion presentation and is injected
  only for templates whose render kind is `image_occlusion`. Both are frontend constants;
  they are not stored per template, seeded by the backend, or embedded in exports.
- **Layer order.** Every card surface composes the scoped stylesheet as the app default
  first, then the template's own `render.css`. The template's CSS wins every
  equal-specificity tie because it comes later in source order.
- **Low-specificity default.** Default selectors use the stable `fsrs-*` hooks inside
  `:where(...)`, so a default rule carries only the scope class's specificity. A bare
  element selector in a template stylesheet (`ul`, `label`, `.card`) overrides it without
  needing `!important` or extra specificity.
- **`scopedCss` constraints.** The default is authored as one selector per rule with no
  at-rules other than `@media`, because `scopedCss` prefixes only the first selector of a
  top-level comma list and drops other at-rules. Tests enforce both constraints.
- **Read-only default in the Styling tab.** The Styling tab displays the effective default
  for the selected card type (including the occlusion layer) as read-only text.
  **Customize** copies that text into the editable per-template `render.css`; from then on
  it is ordinary template CSS and travels with the template through clone, rename,
  reposition, and export. **Reset CSS** clears `render.css`, returning the template to the
  app default.
- **CSS modules stay the structural fallback.** Layout, measurement, and interaction
  containers remain in the CSS modules. The default stylesheet is presentation only; a
  template cannot break structure by overriding it, and surfaces remain usable if the
  stylesheet cannot be applied.
- **All card kinds.** The default applies to basic, typed-answer, Multiple Choice, and
  other content cards. Image Occlusion receives the content default plus the occlusion
  default.
- **Uworld Qbank CSS is untouched.** The built-in Uworld Qbank templates keep their own
  CSS behavior; the default layer changes nothing they already override.
- **No backend, schema, migration, API, OpenAPI, generated-client, `.fsznt`, or `.fszc`
  change.** The default is app-level and not exported; a Customize copy is what travels.
- **User copies are never rewritten.** The default does not modify user-owned templates,
  matching ADR 0208 and ADR 0032: only Customize writes `render.css`, and only on explicit
  request.

## Consequences

- Deleting a template's CSS returns it to the app's styled default rather than an
  unstyled card. A learner who wants truly bare content must override the default rules.
- The default values mirror the CSS modules, so changing one without the other drifts the
  baseline; unit tests compare the hooks and guard the `scopedCss` constraints.
- Customizing copies the current default into the template. Later app-default changes do
  not propagate into that copy, which is the intended stable editing model.
- Exported packages and profiles without a Customize copy do not carry the default, so a
  consumer must supply the app-level stylesheet; this is not an interchange contract
  change.
